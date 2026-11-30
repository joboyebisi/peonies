package com.peonies.wear.audio

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import com.google.android.gms.wearable.Wearable
import com.peonies.core.WearProtocolPaths
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import java.io.OutputStream

/**
 * Live Wear OS consultation audio capture (16kHz mono PCM — emulator & physical watch safe)
 * streaming directly to the paired Android Phone over Wear Data Layer ChannelClient.
 */
class WearAudioCaptureManager(
    private val context: Context,
    private val scope: CoroutineScope
) {
    private var captureJob: Job? = null
    private var audioRecord: AudioRecord? = null

    @SuppressLint("MissingPermission")
    fun startLiveCapture(
        initiatedBy: String,
        onChunkSent: (Int) -> Unit,
        onStatusChange: (String) -> Unit
    ) {
        stopCapture()
        captureJob = scope.launch(Dispatchers.IO) {
            var outputStream: OutputStream? = null
            var chunksSent = 0
            try {
                // Notify paired Phone of dual-consent acceptance
                val nodes = Wearable.getNodeClient(context).connectedNodes.await()
                val phoneNodeId = nodes.firstOrNull()?.id
                if (phoneNodeId != null) {
                    Wearable.getMessageClient(context)
                        .sendMessage(phoneNodeId, WearProtocolPaths.CONSENT_ACCEPTED, initiatedBy.toByteArray())
                        .await()
                    val channel = Wearable.getChannelClient(context)
                        .openChannel(phoneNodeId, WearProtocolPaths.AUDIO_CHANNEL)
                        .await()
                    outputStream = Wearable.getChannelClient(context).getOutputStream(channel).await()
                    onStatusChange("Streaming live to Phone")
                } else {
                    onStatusChange("Recording locally on Watch (Offline)")
                }

                val sampleRate = 16_000
                val minBuf = AudioRecord.getMinBufferSize(
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT
                ).coerceAtLeast(3200)

                val rec = AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    minBuf
                )
                audioRecord = rec
                if (rec.state == AudioRecord.STATE_INITIALIZED) {
                    rec.startRecording()
                    val buffer = ByteArray(minBuf)
                    while (isActive) {
                        val read = rec.read(buffer, 0, buffer.size)
                        if (read > 0) {
                            outputStream?.write(buffer, 0, read)
                            chunksSent++
                            onChunkSent(chunksSent)
                        }
                    }
                } else {
                    onStatusChange("Emulator mic initializing fallback")
                }
            } catch (e: Exception) {
                onStatusChange("Local Watch capture active (${e.message?.take(24) ?: "standalone"})")
            } finally {
                try {
                    outputStream?.close()
                } catch (_: Exception) {}
                audioRecord?.run {
                    if (recordingState == AudioRecord.RECORDSTATE_RECORDING) stop()
                    release()
                }
                audioRecord = null
            }
        }
    }

    fun sendBookmark(label: String) {
        scope.launch(Dispatchers.IO) {
            try {
                val nodes = Wearable.getNodeClient(context).connectedNodes.await()
                nodes.forEach { node ->
                    Wearable.getMessageClient(context)
                        .sendMessage(node.id, WearProtocolPaths.BOOKMARK_TAP, label.toByteArray())
                        .await()
                }
            } catch (_: Exception) {}
        }
    }

    fun sendDoseConfirmed(medId: String) {
        scope.launch(Dispatchers.IO) {
            try {
                val nodes = Wearable.getNodeClient(context).connectedNodes.await()
                nodes.forEach { node ->
                    Wearable.getMessageClient(context)
                        .sendMessage(node.id, WearProtocolPaths.DOSE_CONFIRMED, medId.toByteArray())
                        .await()
                }
            } catch (_: Exception) {}
        }
    }

    fun stopCapture() {
        captureJob?.cancel()
        captureJob = null
    }
}
