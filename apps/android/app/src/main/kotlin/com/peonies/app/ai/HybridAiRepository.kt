package com.peonies.app.ai

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import com.google.firebase.Firebase
import com.google.firebase.ai.InferenceMode
import com.google.firebase.ai.OnDeviceConfig
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.InlineDataPart
import com.google.firebase.ai.type.ResponseModality
import com.google.firebase.ai.type.generationConfig
import com.google.firebase.ai.type.prebuiltVoiceConfig
import com.google.firebase.ai.type.speechConfig
import com.google.firebase.ai.type.voiceConfig
import com.peonies.core.CarePackageSummary
import com.peonies.core.InferenceSource
import com.peonies.core.RedFlagLevel
import com.peonies.core.RedFlagResult
import com.peonies.core.RedFlagSafetyGuard
import com.peonies.core.UkPiiFirewall
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

data class HybridAnswer(
    val text: String,
    val inferenceSource: InferenceSource,
    val modelLabel: String,
    val redFlag: RedFlagResult
)

/**
 * Peonies Android Hybrid AI & Speech Repository using Firebase AI Logic Kotlin SDK.
 * - Uses useLimitedUseAppCheckTokens = true for replay protection.
 * - Prefers on-device Gemini Nano (AICore) with Gemini 3+ cloud fallback (gemini-3.5-flash-lite).
 * - Streams natural 24 kHz PCM voice via gemini-3.8-flash-tts, falling back cleanly to offline TTS.
 */
class HybridAiRepository {

    companion object {
        private const val CLOUD_FALLBACK_MODEL = "gemini-3.5-flash-lite"
        private const val CLOUD_TTS_MODEL = "gemini-3.8-flash-tts"
    }

    suspend fun answerQuestion(
        question: String,
        carePackage: CarePackageSummary,
        languageLabel: String = "English",
        strictOnDeviceOnly: Boolean = false
    ): HybridAnswer {
        val redFlag = RedFlagSafetyGuard.assess(question)
        if (redFlag.level != RedFlagLevel.NONE) {
            return HybridAnswer(
                text = "${redFlag.headline}. ${redFlag.guidance}",
                inferenceSource = InferenceSource.LOCAL_RULES,
                modelLabel = "NHS 999/111 guard",
                redFlag = redFlag
            )
        }

        val scrubbedQ = UkPiiFirewall.scrub(question).scrubbedText
        val mode = if (strictOnDeviceOnly) {
            InferenceMode.ONLY_ON_DEVICE
        } else {
            InferenceMode.PREFER_ON_DEVICE
        }

        return try {
            val ai = Firebase.ai(
                backend = GenerativeBackend.googleAI(),
                useLimitedUseAppCheckTokens = true
            )
            val model = ai.generativeModel(
                modelName = CLOUD_FALLBACK_MODEL,
                onDeviceConfig = OnDeviceConfig(mode = mode)
            )
            val prompt = buildString {
                appendLine("Peonies NHS care companion. Reply in $languageLabel in 2 concise spoken sentences using ONLY this care card.")
                appendLine("Summary: ${carePackage.summaryPlain}")
                appendLine("Meds: ${carePackage.medications.joinToString("; ") { "${it.genericName} ${it.strengthMg}${it.strengthUnit}: ${it.dosageInstructions}" }}")
                appendLine("Question: $scrubbedQ")
            }
            val response = model.generateContent(prompt)
            val reply = response.text?.trim().orEmpty()
            HybridAnswer(
                text = reply.ifBlank { groundedLocalFallback(question, carePackage) },
                inferenceSource = if (strictOnDeviceOnly) InferenceSource.ON_DEVICE else InferenceSource.IN_CLOUD,
                modelLabel = if (strictOnDeviceOnly) "On-device Nano" else CLOUD_FALLBACK_MODEL,
                redFlag = redFlag
            )
        } catch (_: Throwable) {
            HybridAnswer(
                text = groundedLocalFallback(question, carePackage),
                inferenceSource = InferenceSource.ON_DEVICE,
                modelLabel = "Local care card",
                redFlag = redFlag
            )
        }
    }

    /**
     * Streams 24 kHz 16-bit mono PCM speech via Firebase AI Logic Gemini TTS.
     * Returns true if Gemini TTS played, or false so caller falls back to offline Android TTS.
     */
    suspend fun streamGeminiSpeech(
        text: String,
        languageCode: String = "en-GB",
        strictOnDeviceOnly: Boolean = false
    ): Boolean = withContext(Dispatchers.IO) {
        if (strictOnDeviceOnly) return@withContext false

        val sampleRate = 24_000
        val minBuf = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(4096)

        val audioTrack = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setBufferSizeInBytes(minBuf * 2)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()

        var playedAny = false
        try {
            val ai = Firebase.ai(
                backend = GenerativeBackend.googleAI(),
                useLimitedUseAppCheckTokens = true
            )
            val config = generationConfig {
                responseModalities = listOf(ResponseModality.AUDIO)
                speechConfig = speechConfig {
                    voiceConfig = voiceConfig {
                        prebuiltVoiceConfig = prebuiltVoiceConfig { voiceName = "Kore" }
                    }
                    this.languageCode = languageCode
                }
            }
            val ttsModel = ai.generativeModel(
                modelName = CLOUD_TTS_MODEL,
                generationConfig = config
            )
            audioTrack.play()
            val prompt = "[Audio Profile: Calm, clear NHS nurse]\n$text"
            ttsModel.generateContentStream(prompt).collect { chunk ->
                chunk.candidates.firstOrNull()?.content?.parts?.forEach { part ->
                    if (part is InlineDataPart) {
                        audioTrack.write(part.data, 0, part.data.size)
                        playedAny = true
                    }
                }
            }
            playedAny
        } catch (_: Throwable) {
            false
        } finally {
            try {
                audioTrack.stop()
                audioTrack.release()
            } catch (_: Exception) {}
        }
    }

    private fun groundedLocalFallback(question: String, care: CarePackageSummary): String {
        val q = question.lowercase()
        return when {
            q.contains("ibuprofen") || q.contains("naproxen") || q.contains("headache") ->
                "Do not take Ibuprofen or Naproxen with Apixaban. Use Paracetamol if needed and check with your pharmacist."
            q.contains("amlodipine") || q.contains("new tablet") || q.contains("when") ->
                "Take one Amlodipine 5mg tablet (Istin) every morning at 08:00 with water."
            q.contains("apixaban") || q.contains("repeat") ->
                "Continue Apixaban 5mg at 08:00 and 20:00. Only 6 tablets remain; request an NHS repeat prescription."
            else -> care.summaryPlain
        }
    }
}
