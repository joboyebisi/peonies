package com.peonies.app.sync

import com.google.firebase.Firebase
import com.google.firebase.auth.auth
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.SetOptions
import com.google.firebase.firestore.firestore
import com.google.firebase.storage.storage
import com.google.firebase.storage.storageMetadata
import com.peonies.core.AesGcmAudioCipher
import kotlinx.coroutines.tasks.await

data class LivePairingSession(
    val sessionCode: String,
    val clinicianName: String,
    val status: String, // PAIRING, PAIRED, RECORDING, AUDIO_SYNCED, PUBLISHED
    val targetDevice: String
)

/**
 * Keeps Android Phone & paired Wear OS Watch synchronized with the Clinician Desktop Workstation:
 * 1. Publishes live `devicePresence/{uid}` so Clinician sees this Phone/Watch for 1-click pairing.
 * 2. Listens to incoming `liveSessions` targeting this patient UID.
 * 3. Encrypts recorded audio client-side (AES-256-GCM) before uploading to Cloud Storage.
 */
class LivePairingSyncRepository {

    suspend fun publishPresence(deviceType: String = "mobile") {
        val user = Firebase.auth.currentUser ?: return
        val data = mapOf(
            "uid" to user.uid,
            "email" to (user.email ?: ""),
            "displayName" to (user.displayName ?: user.email ?: "Patient Mobile"),
            "deviceType" to deviceType,
            "online" to true,
            "lastSeenAt" to System.currentTimeMillis()
        )
        Firebase.firestore.collection("devicePresence").document(user.uid)
            .set(data, SetOptions.merge())
            .await()
    }

    fun observeIncomingSessions(onSession: (LivePairingSession?) -> Unit): ListenerRegistration? {
        val user = Firebase.auth.currentUser ?: return null
        return Firebase.firestore.collection("liveSessions")
            .whereEqualTo("patientUid", user.uid)
            .addSnapshotListener { snap, _ ->
                val latest = snap?.documents
                    ?.maxByOrNull { it.getLong("updatedAt") ?: 0L }
                if (latest == null) {
                    onSession(null)
                    return@addSnapshotListener
                }
                onSession(
                    LivePairingSession(
                        sessionCode = latest.getString("sessionCode") ?: latest.id,
                        clinicianName = latest.getString("clinicianName") ?: "Clinician",
                        status = latest.getString("status") ?: "IDLE",
                        targetDevice = latest.getString("targetDevice") ?: "wear_os"
                    )
                )
            }
    }

    suspend fun acceptPairing(sessionCode: String) {
        val user = Firebase.auth.currentUser ?: return
        Firebase.firestore.collection("liveSessions").document(sessionCode.uppercase())
            .update(
                mapOf(
                    "patientUid" to user.uid,
                    "patientEmail" to (user.email ?: ""),
                    "status" to "PAIRED",
                    "updatedAt" to System.currentTimeMillis()
                )
            )
            .await()
    }

    suspend fun uploadEncryptedAudio(
        sessionCode: String,
        rawAudioBytes: ByteArray,
        originalMimeType: String = "audio/wav"
    ) {
        val user = Firebase.auth.currentUser ?: return
        val encrypted = AesGcmAudioCipher.encrypt(rawAudioBytes)
        val path = "encounters/${sessionCode.uppercase()}/${System.currentTimeMillis()}.enc"
        val metadata = storageMetadata {
            contentType = "application/octet-stream"
            setCustomMetadata("encrypted", "AES-256-GCM")
            setCustomMetadata("originalMimeType", originalMimeType)
            setCustomMetadata("patientUid", user.uid)
        }
        Firebase.storage.reference.child(path).putBytes(encrypted.ciphertext, metadata).await()
        Firebase.firestore.collection("liveSessions").document(sessionCode.uppercase())
            .update(
                mapOf(
                    "status" to "AUDIO_SYNCED",
                    "encryptedAudio" to mapOf(
                        "storagePath" to path,
                        "keyBase64" to encrypted.keyBase64,
                        "ivBase64" to encrypted.ivBase64,
                        "originalMimeType" to originalMimeType,
                        "byteLength" to encrypted.ciphertext.size,
                        "uploadedAt" to java.time.Instant.now().toString()
                    ),
                    "updatedAt" to System.currentTimeMillis()
                )
            )
            .await()
    }
}
