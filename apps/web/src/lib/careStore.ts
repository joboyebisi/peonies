"use client";

import type {
  AdherenceLog,
  CaptureSource,
  CarePackage,
  ClinicalBookmark,
  SideEffectLog,
  SupportedLanguageCode,
  VitalsSnapshot,
} from "@peonies/contracts";
import {
  collection,
  doc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { getBytes, ref, uploadBytes } from "firebase/storage";
import { getFirebaseServices, isClinicianEmail } from "./firebase";
import { decryptAudioBlobAesGcm, encryptAudioBlobAesGcm } from "./hipaaCrypto";

export interface PatientProfile {
  id: string;
  fullName: string;
  email?: string;
  linkedPatientUid?: string;
  nhsNumber: string;
  dob: string;
  allergies: string[];
  preferredLanguage: SupportedLanguageCode;
  updatedAt: string;
}

export interface OnlineDevicePresence {
  uid: string;
  email: string;
  displayName: string;
  deviceType: "mobile" | "wear_os" | "web";
  online: boolean;
  lastSeenAt: number;
}

export type LiveSessionStatus =
  | "IDLE"
  | "PAIRING"
  | "PAIRED"
  | "CONSENT_PENDING"
  | "RECORDING"
  | "AUDIO_SYNCED"
  | "PUBLISHED";

export interface EncryptedAudioRef {
  storagePath: string;
  ivBase64: string;
  keyBase64: string;
  originalMimeType: string;
  byteLength: number;
  uploadedAt: string;
}

export interface LiveConsultationSession {
  sessionCode: string;
  clinicianUid: string;
  clinicianName: string;
  clinicianEmail: string;
  patientUid?: string | null;
  patientEmail?: string | null;
  patientDisplayHint: string;
  patientAllergies: string[];
  targetDevice: CaptureSource;
  status: LiveSessionStatus;
  bookmarks: ClinicalBookmark[];
  encryptedAudio?: EncryptedAudioRef | null;
  deviceTranscript?: string;
  publishedCarePackage?: CarePackage | null;
  patientVitals?: VitalsSnapshot | null;
  consentRecordedAt?: string | null;
  updatedAt: number;
}

const KEYS = {
  patients: "peonies:patients",
  activeSessionCode: "peonies:activeSessionCode",
  carePackage: "peonies:activeCarePackage",
  adherence: "peonies:adherenceLogs",
  sideEffects: "peonies:sideEffects",
  vitals: "peonies:vitalsSnapshot",
  checkedQuestions: "peonies:checkedQuestions",
  sessionPrefix: "peonies:session:",
};

const CHANNEL = "peonies-live-sync";

function broadcast(type: string, sessionCode?: string) {
  if (typeof window === "undefined" || !("BroadcastChannel" in window)) return;
  try {
    const ch = new BroadcastChannel(CHANNEL);
    ch.postMessage({ type, sessionCode, at: Date.now() });
    ch.close();
  } catch {
    // Ignore restricted contexts
  }
}

export function generateSessionCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function getSignedInUser() {
  const services = getFirebaseServices();
  const u = services?.auth.currentUser;
  if (!services || !u || u.isAnonymous) return null;
  return { services, user: u };
}

// ── Audit Trail (HIPAA Zero-PHI Compliance Log) ─────────────────────────────

export async function logAuditEvent(action: string, targetId: string) {
  const ctx = getSignedInUser();
  if (!ctx) return;
  try {
    await setDoc(doc(ctx.services.db, "auditEvents", `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`), {
      actorUid: ctx.user.uid,
      actorRole: isClinicianEmail(ctx.user.email) ? "clinician" : "patient",
      action,
      targetId,
      timestamp: new Date().toISOString(),
    });
  } catch {
    // Non-blocking audit write
  }
}

// ── Device Presence (Enables 1-Click Desktop -> Mobile / Wear OS Pairing) ───

export async function publishDevicePresence(deviceType: OnlineDevicePresence["deviceType"]) {
  const ctx = getSignedInUser();
  if (!ctx) return;
  const presence: OnlineDevicePresence = {
    uid: ctx.user.uid,
    email: ctx.user.email || "",
    displayName: ctx.user.displayName || ctx.user.email || "Patient Device",
    deviceType,
    online: true,
    lastSeenAt: Date.now(),
  };
  try {
    await setDoc(doc(ctx.services.db, "devicePresence", ctx.user.uid), presence, { merge: true });
  } catch {
    // Ignore if offline
  }
}

export function subscribeOnlinePatientDevices(
  onUpdate: (devices: OnlineDevicePresence[]) => void
): () => void {
  const ctx = getSignedInUser();
  if (!ctx) {
    onUpdate([]);
    return () => {};
  }
  const q = query(collection(ctx.services.db, "devicePresence"));
  return onSnapshot(
    q,
    (snap) => {
      const cutoff = Date.now() - 1000 * 60 * 30; // Seen in last 30 mins
      const list = snap.docs
        .map((d) => d.data() as OnlineDevicePresence)
        .filter((d) => d.uid !== ctx.user.uid && d.lastSeenAt >= cutoff)
        .sort((a, b) => b.lastSeenAt - a.lastSeenAt);
      onUpdate(list);
    },
    () => {}
  );
}

// ── Explicit Clinician <-> Patient Link (Zero Cross-Patient Data Leakage) ───

export async function bindClinicianPatientLink(patientUid: string, patientEmail: string) {
  const ctx = getSignedInUser();
  if (!ctx) return;
  const linkId = `${ctx.user.uid}_${patientUid}`;
  try {
    await setDoc(
      doc(ctx.services.db, "clinicianPatientLinks", linkId),
      {
        clinicianUid: ctx.user.uid,
        clinicianEmail: ctx.user.email || "",
        patientUid,
        patientEmail,
        linkedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    await logAuditEvent("CLINICIAN_PATIENT_LINKED", linkId);
  } catch {
    // Ignore offline
  }
}

// ── Clinician Private Patient Roster ────────────────────────────────────────

export function loadLocalPatients(): PatientProfile[] {
  if (typeof window === "undefined") return [];
  const raw = localStorage.getItem(KEYS.patients);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as PatientProfile[];
  } catch {
    return [];
  }
}

export async function savePatientProfile(patient: PatientProfile): Promise<PatientProfile[]> {
  const existing = loadLocalPatients().filter((p) => p.id !== patient.id);
  const next = [patient, ...existing];
  if (typeof window !== "undefined") {
    localStorage.setItem(KEYS.patients, JSON.stringify(next));
  }
  const ctx = getSignedInUser();
  if (ctx) {
    try {
      await setDoc(doc(ctx.services.db, "users", ctx.user.uid, "patients", patient.id), patient);
    } catch {
      // Offline cache preserved
    }
  }
  return next;
}

export function subscribePatientRoster(onChange: (patients: PatientProfile[]) => void): () => void {
  if (typeof window === "undefined") return () => {};
  onChange(loadLocalPatients());

  const ctx = getSignedInUser();
  if (!ctx) return () => {};

  const q = query(collection(ctx.services.db, "users", ctx.user.uid, "patients"));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as PatientProfile)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      localStorage.setItem(KEYS.patients, JSON.stringify(items));
      onChange(items);
    },
    () => {}
  );
}

// ── Live Multi-Device Pairing & Recording Sessions ──────────────────────────

export function getStoredSessionCode(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(KEYS.activeSessionCode);
}

export function setStoredSessionCode(code: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEYS.activeSessionCode, code.toUpperCase());
}

function readLocalSession(code: string): LiveConsultationSession | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(KEYS.sessionPrefix + code.toUpperCase());
  if (!raw) return null;
  try {
    return JSON.parse(raw) as LiveConsultationSession;
  } catch {
    return null;
  }
}

function writeLocalSession(session: LiveConsultationSession) {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEYS.sessionPrefix + session.sessionCode, JSON.stringify(session));
  localStorage.setItem(KEYS.activeSessionCode, session.sessionCode);
  if (session.publishedCarePackage) {
    localStorage.setItem(KEYS.carePackage, JSON.stringify(session.publishedCarePackage));
  }
  broadcast("SESSION_UPDATED", session.sessionCode);
}

export async function pushLiveSession(
  session: Omit<LiveConsultationSession, "clinicianUid" | "clinicianEmail" | "updatedAt">
): Promise<{ session: LiveConsultationSession; syncedCloud: boolean }> {
  const ctx = getSignedInUser();
  const full: LiveConsultationSession = {
    ...session,
    sessionCode: session.sessionCode.toUpperCase(),
    clinicianUid: ctx?.user.uid || "",
    clinicianEmail: ctx?.user.email || "",
    updatedAt: Date.now(),
  };

  writeLocalSession(full);

  let syncedCloud = false;
  if (ctx) {
    try {
      await setDoc(doc(ctx.services.db, "liveSessions", full.sessionCode), full, { merge: true });
      syncedCloud = true;
      if (full.patientUid) {
        await bindClinicianPatientLink(full.patientUid, full.patientEmail || "");
      }
      await logAuditEvent(`SESSION_${full.status}`, full.sessionCode);
    } catch {
      // Offline fallback
    }
  }
  return { session: full, syncedCloud };
}

export async function patchLiveSession(
  sessionCode: string,
  patch: Partial<LiveConsultationSession>
): Promise<boolean> {
  const code = sessionCode.trim().toUpperCase();
  const local = readLocalSession(code);
  const updatedPatch: Partial<LiveConsultationSession> = {
    ...patch,
    updatedAt: Date.now(),
  };

  if (local) {
    writeLocalSession({ ...local, ...updatedPatch });
  } else if (patch.publishedCarePackage && typeof window !== "undefined") {
    localStorage.setItem(KEYS.carePackage, JSON.stringify(patch.publishedCarePackage));
    broadcast("SESSION_UPDATED", code);
  }

  const ctx = getSignedInUser();
  if (ctx) {
    try {
      await updateDoc(
        doc(ctx.services.db, "liveSessions", code),
        updatedPatch as Record<string, unknown>
      );
      if (patch.status) await logAuditEvent(`SESSION_${patch.status}`, code);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function subscribeLiveSession(
  sessionCode: string,
  onUpdate: (session: LiveConsultationSession | null) => void
): () => void {
  if (typeof window === "undefined" || sessionCode.trim().length !== 6) return () => {};
  const code = sessionCode.trim().toUpperCase();

  const emitLocal = () => {
    const local = readLocalSession(code);
    if (local) onUpdate(local);
  };
  emitLocal();

  window.addEventListener("storage", emitLocal);
  let channel: BroadcastChannel | null = null;
  if ("BroadcastChannel" in window) {
    channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (ev) => {
      if (!ev.data?.sessionCode || ev.data.sessionCode === code) emitLocal();
    };
  }

  const ctx = getSignedInUser();
  let unsubFs: (() => void) | null = null;
  if (ctx) {
    unsubFs = onSnapshot(
      doc(ctx.services.db, "liveSessions", code),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as LiveConsultationSession;
          localStorage.setItem(KEYS.sessionPrefix + code, JSON.stringify(data));
          if (data.publishedCarePackage) {
            localStorage.setItem(KEYS.carePackage, JSON.stringify(data.publishedCarePackage));
          }
          onUpdate(data);
        }
      },
      () => {}
    );
  }

  return () => {
    window.removeEventListener("storage", emitLocal);
    channel?.close();
    unsubFs?.();
  };
}

/**
 * Subscribes a signed-in Patient device to incoming 1-click pairing invitations
 * sent directly from their Clinician's Desktop workstation (zero code typing required!).
 */
export function subscribeIncomingPatientSessions(
  onLatest: (session: LiveConsultationSession | null) => void
): () => void {
  const ctx = getSignedInUser();
  if (!ctx) return () => {};

  const q = query(
    collection(ctx.services.db, "liveSessions"),
    where("patientUid", "==", ctx.user.uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const sorted = snap.docs
        .map((d) => d.data() as LiveConsultationSession)
        .sort((a, b) => b.updatedAt - a.updatedAt);
      onLatest(sorted[0] ?? null);
    },
    () => {}
  );
}

// ── HIPAA Client-Side AES-256-GCM Encrypted Audio Upload & Download ─────────

export async function uploadEncryptedConsultationAudio(params: {
  sessionCode: string;
  audioBlob: Blob;
  patientUid?: string;
}): Promise<EncryptedAudioRef | null> {
  const ctx = getSignedInUser();
  if (!ctx) return null;

  const encrypted = await encryptAudioBlobAesGcm(params.audioBlob);
  const path = `encounters/${params.sessionCode}/${Date.now()}.enc`;
  const storageRef = ref(ctx.services.storage, path);

  await uploadBytes(storageRef, encrypted.encryptedBlob, {
    contentType: "application/octet-stream",
    customMetadata: {
      encrypted: "AES-256-GCM",
      originalMimeType: encrypted.originalMimeType,
      patientUid: params.patientUid || ctx.user.uid,
      uploadedBy: ctx.user.uid,
    },
  });

  await logAuditEvent("ENCRYPTED_AUDIO_UPLOADED", path);

  return {
    storagePath: path,
    ivBase64: encrypted.ivBase64,
    keyBase64: encrypted.keyBase64,
    originalMimeType: encrypted.originalMimeType,
    byteLength: encrypted.byteLength,
    uploadedAt: new Date().toISOString(),
  };
}

export async function downloadAndDecryptConsultationAudio(
  refData: EncryptedAudioRef
): Promise<Blob | null> {
  const ctx = getSignedInUser();
  if (!ctx) return null;
  try {
    const storageRef = ref(ctx.services.storage, refData.storagePath);
    const encryptedBuffer = await getBytes(storageRef);
    return await decryptAudioBlobAesGcm({
      encryptedBuffer,
      keyBase64: refData.keyBase64,
      ivBase64: refData.ivBase64,
      originalMimeType: refData.originalMimeType,
    });
  } catch {
    return null;
  }
}

// ── Patient Care Package, Adherence & Side Effects ──────────────────────────

export function loadActiveCarePackage(): CarePackage | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(KEYS.carePackage);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CarePackage;
  } catch {
    return null;
  }
}

export function saveActiveCarePackage(pkg: CarePackage): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEYS.carePackage, JSON.stringify(pkg));
  broadcast("CARE_UPDATED");
}

export function loadAdherenceLogs(): AdherenceLog[] {
  if (typeof window === "undefined") return [];
  const raw = localStorage.getItem(KEYS.adherence);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as AdherenceLog[];
  } catch {
    return [];
  }
}

export async function appendAdherenceLog(log: AdherenceLog): Promise<AdherenceLog[]> {
  const next = [log, ...loadAdherenceLogs()].slice(0, 50);
  if (typeof window !== "undefined") {
    localStorage.setItem(KEYS.adherence, JSON.stringify(next));
    broadcast("ADHERENCE_LOGGED");
  }
  const ctx = getSignedInUser();
  if (ctx) {
    try {
      await setDoc(doc(ctx.services.db, "users", ctx.user.uid, "adherenceLogs", log.id), log);
      await logAuditEvent("DOSE_CONFIRMED", log.medId);
    } catch {
      // Offline cache
    }
  }
  return next;
}

export function loadSideEffects(): SideEffectLog[] {
  if (typeof window === "undefined") return [];
  const raw = localStorage.getItem(KEYS.sideEffects);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as SideEffectLog[];
  } catch {
    return [];
  }
}

export async function appendSideEffect(log: SideEffectLog): Promise<SideEffectLog[]> {
  const next = [log, ...loadSideEffects()].slice(0, 30);
  if (typeof window !== "undefined") {
    localStorage.setItem(KEYS.sideEffects, JSON.stringify(next));
    broadcast("SIDE_EFFECT_LOGGED");
  }
  const ctx = getSignedInUser();
  if (ctx) {
    try {
      await setDoc(doc(ctx.services.db, "users", ctx.user.uid, "sideEffects", log.id), log);
    } catch {
      // Offline cache
    }
  }
  return next;
}

export function loadVitalsSnapshot(): VitalsSnapshot | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(KEYS.vitals);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as VitalsSnapshot;
  } catch {
    return null;
  }
}

export async function saveVitalsSnapshot(snapshot: VitalsSnapshot): Promise<VitalsSnapshot> {
  if (typeof window !== "undefined") {
    localStorage.setItem(KEYS.vitals, JSON.stringify(snapshot));
    broadcast("VITALS_UPDATED");
  }
  const ctx = getSignedInUser();
  if (ctx) {
    try {
      await setDoc(doc(ctx.services.db, "users", ctx.user.uid, "vitalsSnapshots", snapshot.id), snapshot, {
        merge: true,
      });
    } catch {
      // Offline cache preserved
    }
  }
  return snapshot;
}

export function loadCheckedQuestions(): Record<number, boolean> {
  if (typeof window === "undefined") return {};
  const raw = localStorage.getItem(KEYS.checkedQuestions);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<number, boolean>;
  } catch {
    return {};
  }
}

export function saveCheckedQuestions(map: Record<number, boolean>): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEYS.checkedQuestions, JSON.stringify(map));
}
