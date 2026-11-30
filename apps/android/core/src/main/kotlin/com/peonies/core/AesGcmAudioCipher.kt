package com.peonies.core

import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

data class EncryptedAudioResult(
    val ciphertext: ByteArray,
    val keyBase64: String,
    val ivBase64: String
)

/**
 * HIPAA Client-Side Envelope Encryption (AES-256-GCM) for Wear OS & Android audio blobs
 * prior to Firebase Cloud Storage upload.
 */
object AesGcmAudioCipher {
    private const val TRANSFORMATION = "AES/GCM/NoPadding"

    fun encrypt(plainAudio: ByteArray): EncryptedAudioResult {
        val keyGen = KeyGenerator.getInstance("AES").apply { init(256) }
        val secretKey = keyGen.generateKey()
        val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }

        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, secretKey, GCMParameterSpec(128, iv))
        val encrypted = cipher.doFinal(plainAudio)

        return EncryptedAudioResult(
            ciphertext = encrypted,
            keyBase64 = Base64.getEncoder().encodeToString(secretKey.encoded),
            ivBase64 = Base64.getEncoder().encodeToString(iv)
        )
    }

    fun decrypt(ciphertext: ByteArray, keyBase64: String, ivBase64: String): ByteArray {
        val rawKey = Base64.getDecoder().decode(keyBase64)
        val iv = Base64.getDecoder().decode(ivBase64)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(rawKey, "AES"), GCMParameterSpec(128, iv))
        return cipher.doFinal(ciphertext)
    }
}
