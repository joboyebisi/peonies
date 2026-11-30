package com.peonies.core

import java.util.concurrent.CopyOnWriteArrayList

data class AudioChunkRecord(
    val sequence: Int,
    val source: CaptureSource,
    val timestampMs: Long,
    val byteCount: Int,
    val bookmarkLabel: String? = null
)

data class FailoverTransition(
    val from: CaptureSource,
    val to: CaptureSource,
    val atSequence: Int,
    val reason: String
)

/**
 * Zero-drop local consultation audio journal with sub-second Wear OS -> Phone mic failover tracking.
 */
class ChunkedAudioJournal {
    private val chunks = CopyOnWriteArrayList<AudioChunkRecord>()
    private val failovers = CopyOnWriteArrayList<FailoverTransition>()
    private var activeSource: CaptureSource = CaptureSource.WEAR_OS

    fun appendChunk(byteCount: Int, source: CaptureSource = activeSource, bookmarkLabel: String? = null): AudioChunkRecord {
        val record = AudioChunkRecord(
            sequence = chunks.size + 1,
            source = source,
            timestampMs = System.currentTimeMillis(),
            byteCount = byteCount,
            bookmarkLabel = bookmarkLabel
        )
        chunks.add(record)
        return record
    }

    fun triggerFailover(to: CaptureSource, reason: String) {
        if (to == activeSource) return
        failovers.add(FailoverTransition(from = activeSource, to = to, atSequence = chunks.size, reason = reason))
        activeSource = to
    }

    fun currentSource(): CaptureSource = activeSource
    fun totalChunks(): Int = chunks.size
    fun failoverCount(): Int = failovers.size
    fun bookmarks(): List<AudioChunkRecord> = chunks.filter { it.bookmarkLabel != null }
    fun purge() {
        chunks.clear()
        failovers.clear()
    }
}
