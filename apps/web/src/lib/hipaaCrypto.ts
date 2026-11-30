"use client";

/**
 * Client-Side HIPAA Envelope Encryption (Web Crypto AES-256-GCM).
 * Encrypts consultation audio blobs BEFORE uploading to Firebase Cloud Storage so
 * raw plaintext audio never rests unencrypted in cloud buckets.
 */

export interface EncryptedAudioPayload {
  encryptedBlob: Blob;
  keyBase64: string;
  ivBase64: string;
  originalMimeType: string;
  byteLength: number;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function encryptAudioBlobAesGcm(audioBlob: Blob): Promise<EncryptedAudioPayload> {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
    "decrypt",
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const plainBuffer = await audioBlob.arrayBuffer();
  const cipherBuffer = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plainBuffer);
  const rawKey = new Uint8Array(await crypto.subtle.exportKey("raw", key));

  return {
    encryptedBlob: new Blob([cipherBuffer], { type: "application/octet-stream" }),
    keyBase64: bytesToBase64(rawKey),
    ivBase64: bytesToBase64(iv),
    originalMimeType: audioBlob.type || "audio/webm",
    byteLength: cipherBuffer.byteLength,
  };
}

export async function decryptAudioBlobAesGcm(params: {
  encryptedBuffer: ArrayBuffer;
  keyBase64: string;
  ivBase64: string;
  originalMimeType: string;
}): Promise<Blob> {
  const rawKey = base64ToBytes(params.keyBase64);
  const iv = base64ToBytes(params.ivBase64);
  const key = await crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["decrypt"]);
  const plainBuffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    params.encryptedBuffer
  );
  return new Blob([plainBuffer], { type: params.originalMimeType || "audio/webm" });
}
