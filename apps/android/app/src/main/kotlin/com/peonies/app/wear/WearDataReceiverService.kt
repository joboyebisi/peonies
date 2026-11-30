package com.peonies.app.wear

import com.google.android.gms.wearable.ChannelClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import com.peonies.core.CaptureSource
import com.peonies.core.ChunkedAudioJournal
import com.peonies.core.WearProtocolPaths
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await

sealed interface WearInboundEvent {
    data class ConsentAccepted(val initiatedBy: String) : WearInboundEvent
    data class BookmarkTapped(val label: String) : WearInboundEvent
    data class DoseConfirmed(val medId: String) : WearInboundEvent
    data class AudioChunkReceived(val totalChunks: Int, val byteCount: Int) : WearInboundEvent
    data class VoiceQuestionReceived(val question: String) : WearInboundEvent
}

object WearEventBus {
    private val _events = MutableSharedFlow<WearInboundEvent>(extraBufferCapacity = 32)
    val events: SharedFlow<WearInboundEvent> = _events
    val audioJournal = ChunkedAudioJournal()

    fun emit(event: WearInboundEvent) {
        _events.tryEmit(event)
    }
}

/**
 * Receives live Wear OS ChannelClient 16kHz PCM audio streams, wrist dual-consent accepts,
 * hardware consultation bookmarks, and 1-tap haptic medication confirmations.
 */
class WearDataReceiverService : WearableListenerService() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onMessageReceived(messageEvent: MessageEvent) {
        val payload = String(messageEvent.data, Charsets.UTF_8)
        when (messageEvent.path) {
            WearProtocolPaths.CONSENT_ACCEPTED -> WearEventBus.emit(WearInboundEvent.ConsentAccepted(payload))
            WearProtocolPaths.BOOKMARK_TAP -> {
                WearEventBus.audioJournal.appendChunk(0, CaptureSource.WEAR_OS, bookmarkLabel = payload)
                WearEventBus.emit(WearInboundEvent.BookmarkTapped(payload))
            }
            WearProtocolPaths.DOSE_CONFIRMED -> WearEventBus.emit(WearInboundEvent.DoseConfirmed(payload))
            WearProtocolPaths.VOICE_QUESTION -> WearEventBus.emit(WearInboundEvent.VoiceQuestionReceived(payload))
        }
    }

    override fun onChannelOpened(channel: ChannelClient.Channel) {
        if (channel.path != WearProtocolPaths.AUDIO_CHANNEL) return
        scope.launch {
            try {
                val inputStream = Wearable.getChannelClient(this@WearDataReceiverService)
                    .getInputStream(channel)
                    .await()
                val buffer = ByteArray(4096)
                while (true) {
                    val read = inputStream.read(buffer)
                    if (read <= 0) break
                    val chunk = WearEventBus.audioJournal.appendChunk(read, CaptureSource.WEAR_OS)
                    WearEventBus.emit(WearInboundEvent.AudioChunkReceived(chunk.sequence, read))
                }
            } catch (_: Exception) {
                // Trigger automatic hot-failover to Phone Mic if Watch Bluetooth link drops mid-visit
                WearEventBus.audioJournal.triggerFailover(
                    CaptureSource.PHONE_MIC,
                    "Wear OS ChannelClient closed unexpectedly"
                )
            }
        }
    }
}
