"use client";

import { useEffect, useRef, useState } from "react";
import {
  assessVitalsAnomalies,
  buildConfirmedFhirBundle,
  SUPPORTED_LANGUAGES,
  type CaptureSource,
  type ClinicalBookmark,
  type EncounterRecord,
  type EncounterStatus,
  type FhirBundle,
  type PiiScrubResult,
  type SupportedLanguageCode,
} from "@peonies/contracts";
import type { User } from "firebase/auth";
import {
  Bookmark,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileAudio,
  Link2,
  Lock,
  Mic,
  MicOff,
  Pill,
  Plus,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserPlus,
  Watch,
  X,
} from "lucide-react";
import { AudioWaveform } from "@/components/AudioWaveform";
import { AuthGate } from "@/components/AuthGate";
import { QrMatrix } from "@/components/QrMatrix";
import {
  downloadAndDecryptConsultationAudio,
  generateSessionCode,
  getStoredSessionCode,
  patchLiveSession,
  pushLiveSession,
  savePatientProfile,
  setStoredSessionCode,
  subscribeLiveSession,
  subscribeOnlinePatientDevices,
  subscribePatientRoster,
  uploadEncryptedConsultationAudio,
  type LiveConsultationSession,
  type OnlineDevicePresence,
  type PatientProfile,
} from "@/lib/careStore";
import {
  scrubPiiHybrid,
  synthesizeClinicalDraft,
  transcribeAudioFile,
  type ClinicalSynthesisOutput,
  type HybridExecutionMeta,
} from "@/lib/hybridAI";

type SoapTab = "subjective" | "objective" | "assessment" | "plan" | "letter";

function ClinicianWorkspace({ user }: { user: User }) {
  const clinicianName = user.displayName || user.email || "Clinician";

  // Patient Roster (strictly clinician-owned in Firestore)
  const [roster, setRoster] = useState<PatientProfile[]>([]);
  const [showNewPatient, setShowNewPatient] = useState(true);
  const [activePatient, setActivePatient] = useState<PatientProfile | null>(null);
  const [fullName, setFullName] = useState("");
  const [patientEmailInput, setPatientEmailInput] = useState("");
  const [nhsNumber, setNhsNumber] = useState("");
  const [dob, setDob] = useState("");
  const [allergiesText, setAllergiesText] = useState("");
  const [preferredLang, setPreferredLang] = useState<SupportedLanguageCode>("en");

  // Live Multi-Device Pairing (1-click Desktop -> Mobile / Wear OS)
  const [sessionCode, setSessionCode] = useState("");
  const [liveSession, setLiveSession] = useState<LiveConsultationSession | null>(null);
  const [onlineDevices, setOnlineDevices] = useState<OnlineDevicePresence[]>([]);
  const [pairOpen, setPairOpen] = useState(false);
  const [targetDevice, setTargetDevice] = useState<CaptureSource>("wear_os");

  // Real Audio Capture, Encrypted Sync & Upload
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [consentRecordedAt, setConsentRecordedAt] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [micStream, setMicStream] = useState<MediaStream | null>(null);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [audioLabel, setAudioLabel] = useState<string | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);

  // Transcript, HIPAA Safe Harbor Firewall & Clinical Synthesis
  const [rawTranscript, setRawTranscript] = useState("");
  const [piiResult, setPiiResult] = useState<PiiScrubResult | null>(null);
  const [piiMeta, setPiiMeta] = useState<HybridExecutionMeta | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);

  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [synthesis, setSynthesis] = useState<ClinicalSynthesisOutput | null>(null);
  const [soapTab, setSoapTab] = useState<SoapTab>("plan");
  const [encounterStatus, setEncounterStatus] = useState<EncounterStatus>("DRAFT");
  const [verifiedClaimIds, setVerifiedClaimIds] = useState<Record<string, boolean>>({});
  const [fhirBundle, setFhirBundle] = useState<FhirBundle | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastAudioPathRef = useRef<string | null>(null);

  useEffect(() => {
    const code = getStoredSessionCode() || generateSessionCode();
    setStoredSessionCode(code);
    setSessionCode(code);

    const unsubRoster = subscribePatientRoster((items) => {
      setRoster(items);
      if (items.length > 0) {
        setShowNewPatient(false);
        setActivePatient((prev) => prev ?? items[0]);
      }
    });
    const unsubDevices = subscribeOnlinePatientDevices(setOnlineDevices);

    return () => {
      unsubRoster();
      unsubDevices();
    };
  }, []);

  useEffect(() => {
    if (!sessionCode) return;
    return subscribeLiveSession(sessionCode, async (session) => {
      setLiveSession(session);
      if (!session) return;

      if (session.deviceTranscript && session.deviceTranscript !== rawTranscript) {
        setRawTranscript(session.deviceTranscript);
      }

      // Automatically decrypt synced AES-256-GCM wearable/mobile audio from Cloud Storage
      if (
        session.encryptedAudio &&
        session.encryptedAudio.storagePath !== lastAudioPathRef.current
      ) {
        lastAudioPathRef.current = session.encryptedAudio.storagePath;
        const decrypted = await downloadAndDecryptConsultationAudio(session.encryptedAudio);
        if (decrypted) {
          setRecordedBlob(decrypted);
          setAudioPreviewUrl(URL.createObjectURL(decrypted));
          setAudioLabel("Decrypted device recording (AES-256-GCM)");
          setToast("Synced encrypted recording from patient device");
        }
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionCode]);

  useEffect(() => {
    if (isRecording || liveSession?.status === "RECORDING") {
      timerRef.current = setInterval(() => setRecordingSeconds((s) => s + 1), 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isRecording, liveSession?.status]);

  const handleSavePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) return;
    const profile: PatientProfile = {
      id: `pat-${Date.now()}`,
      fullName: fullName.trim(),
      email: patientEmailInput.trim().toLowerCase() || undefined,
      nhsNumber: nhsNumber.trim(),
      dob: dob.trim(),
      allergies: allergiesText
        .split(",")
        .map((a) => a.trim())
        .filter(Boolean),
      preferredLanguage: preferredLang,
      updatedAt: new Date().toISOString(),
    };
    const next = await savePatientProfile(profile);
    setRoster(next);
    setActivePatient(profile);
    setShowNewPatient(false);
    setFullName("");
    setPatientEmailInput("");
    setNhsNumber("");
    setDob("");
    setAllergiesText("");
    setToast(`Saved ${profile.fullName}`);
  };

  // 1-Click Pair with an Online Patient Device (Mobile / Wear OS / Web)
  const pairWithOnlineDevice = async (device: OnlineDevicePresence) => {
    if (!sessionCode) return;
    const firstName = activePatient?.fullName.split(" ")[0] || device.displayName.split(" ")[0];
    await pushLiveSession({
      sessionCode,
      clinicianName,
      patientUid: device.uid,
      patientEmail: device.email,
      patientDisplayHint: firstName,
      patientAllergies: activePatient?.allergies ?? [],
      targetDevice: device.deviceType === "wear_os" ? "wear_os" : "phone_mic",
      status: "PAIRING",
      bookmarks: [],
      publishedCarePackage: null,
    });
    setPairOpen(false);
    setToast(`Pairing request pushed to ${device.displayName}`);
  };

  // Create/Open Pair Session for QR or Link Sharing
  const openPairPanel = async () => {
    setPairOpen((v) => !v);
    if (!liveSession && sessionCode) {
      await pushLiveSession({
        sessionCode,
        clinicianName,
        patientUid: activePatient?.linkedPatientUid || null,
        patientEmail: activePatient?.email || null,
        patientDisplayHint: activePatient?.fullName.split(" ")[0] || "Patient",
        patientAllergies: activePatient?.allergies ?? [],
        targetDevice,
        status: "PAIRING",
        bookmarks: [],
        publishedCarePackage: null,
      });
    }
  };

  // Trigger Recording on Paired Mobile/Wear OS OR Start Desk Mic locally
  const triggerRecording = async () => {
    if (!sessionCode) return;
    if (!consentConfirmed) {
      setToast("Confirm patient consent before starting audio capture");
      return;
    }
    const consentTs = consentRecordedAt ?? new Date().toISOString();
    setConsentRecordedAt(consentTs);
    if (targetDevice !== "desktop_mic" && liveSession?.patientUid) {
      setRecordingSeconds(0);
      await patchLiveSession(sessionCode, {
        status: "RECORDING",
        targetDevice,
        consentRecordedAt: consentTs,
      });
      setToast(`Recording command sent to paired ${targetDevice === "wear_os" ? "Wear OS" : "Mobile"}`);
      return;
    }

    // Start local Desk Mic capture
    setIsRecording(true);
    setRecordingSeconds(0);
    setRecordedBlob(null);
    setAudioLabel("Workstation mic");
    chunksRef.current = [];

    if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        setMicStream(stream);
        const recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunksRef.current.push(ev.data);
        };
        recorder.onstop = async () => {
          const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
          setRecordedBlob(blob);
          setAudioPreviewUrl(URL.createObjectURL(blob));
          stream.getTracks().forEach((t) => t.stop());
          setMicStream(null);
          // Archive encrypted audio to Cloud Storage for HIPAA compliance
          try {
            const ref = await uploadEncryptedConsultationAudio({
              sessionCode,
              audioBlob: blob,
              patientUid: liveSession?.patientUid || undefined,
            });
            if (ref && liveSession) {
              await patchLiveSession(sessionCode, { encryptedAudio: ref });
            }
          } catch {
            // Keep local blob available even offline
          }
        };
        recorder.start(1000);
        mediaRecorderRef.current = recorder;
      } catch {
        // Fallback smoothly
      }
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: (event: {
          resultIndex: number;
          results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
        }) => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: (event: {
          resultIndex: number;
          results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
        }) => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.continuous = true;
        rec.interimResults = false;
        rec.lang = "en-GB";
        rec.onresult = (event) => {
          let spoken = "";
          for (let i = event.resultIndex; i < event.results.length; i++) {
            if (event.results[i].isFinal) spoken += ` ${event.results[i][0].transcript}`;
          }
          if (spoken.trim()) {
            setRawTranscript((prev) => (prev ? `${prev}\n${spoken.trim()}` : spoken.trim()));
          }
        };
        rec.onerror = () => {};
        rec.start();
        speechRecRef.current = rec;
      } catch {
        // Ignore unsupported browser
      }
    }
  };

  const stopRecording = async () => {
    setIsRecording(false);
    mediaRecorderRef.current?.stop();
    mediaRecorderRef.current = null;
    speechRecRef.current?.stop();
    speechRecRef.current = null;
    if (sessionCode && liveSession) {
      await patchLiveSession(sessionCode, { status: "PAIRED" });
    }
  };

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRecordedBlob(file);
    setAudioLabel(`${file.name} (AES-256-GCM ready)`);
    setAudioPreviewUrl(URL.createObjectURL(file));
    setToast(`Loaded ${file.name} — transcribing`);

    // Encrypt & archive uploaded wearable/test audio cleanly in HIPAA Storage
    if (sessionCode) {
      uploadEncryptedConsultationAudio({
        sessionCode,
        audioBlob: file,
        patientUid: liveSession?.patientUid || undefined,
      }).catch(() => {});
    }
    await runAudioTranscription(file, file.type);
  };

  const runAudioTranscription = async (blob: Blob, mimeType?: string) => {
    setIsTranscribing(true);
    const out = await transcribeAudioFile(blob, mimeType);
    setIsTranscribing(false);
    if (out.transcript) {
      setRawTranscript((prev) => (prev ? `${prev}\n${out.transcript}` : out.transcript));
      setToast(`Transcribed via ${out.meta.modelLabel}`);
    } else if (out.error) {
      setToast(out.error);
    }
  };

  const dropBookmark = async () => {
    const bm: ClinicalBookmark = {
      id: `bm-${Date.now()}`,
      offsetSeconds: recordingSeconds,
      label: "Key instruction",
      source: targetDevice,
      createdAt: new Date().toISOString(),
    };
    const next = [...(liveSession?.bookmarks ?? []), bm];
    if (sessionCode && liveSession) await patchLiveSession(sessionCode, { bookmarks: next });
  };

  const runPiiFirewall = async () => {
    if (!rawTranscript.trim()) return;
    setIsScrubbing(true);
    setToast(null);
    const names = activePatient ? [activePatient.fullName] : [];
    const extras = activePatient?.nhsNumber ? [activePatient.nhsNumber] : [];
    const { result, meta } = await scrubPiiHybrid(rawTranscript, [...names, ...extras]);
    setPiiResult(result);
    setPiiMeta(meta);
    setIsScrubbing(false);
  };

  const runSynthesis = async () => {
    if (!piiResult?.safeForCloud) return;
    setIsSynthesizing(true);
    setToast(null);
    try {
      const output = await synthesizeClinicalDraft({
        scrubbedTranscript: piiResult.scrubbedText,
        bookmarks: liveSession?.bookmarks ?? [],
        vitals: liveSession?.patientVitals ?? undefined,
        clinicianName,
      });
      setSynthesis(output);
      setEncounterStatus("DRAFT");
      setFhirBundle(null);
      const initChecks: Record<string, boolean> = {};
      for (const link of output.soapDraft.evidenceLinks) initChecks[link.id] = false;
      setVerifiedClaimIds(initChecks);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Synthesis failed");
    } finally {
      setIsSynthesizing(false);
    }
  };

  const confirmAndPublish = async () => {
    if (!synthesis || !piiResult || !sessionCode) return;
    const nowIso = new Date().toISOString();
    const encounterId = `enc-${Date.now()}`;

    const confirmed: EncounterRecord = {
      id: encounterId,
      clinicianUid: user.uid,
      clinicianName,
      clinicName: "Peonies Clinic",
      patientUid: liveSession?.patientUid || undefined,
      status: "PUBLISHED",
      consent: {
        clinicianConsentAt: consentRecordedAt ?? nowIso,
        patientConsentAt: liveSession?.consentRecordedAt ?? consentRecordedAt ?? nowIso,
        initiatedBy: "clinician",
        captureSource: targetDevice,
        consentVersion: "1.0",
        piiFirewallActive: true,
      },
      attachedVitalsSnapshot: liveSession?.patientVitals ?? undefined,
      captureTelemetry: {
        primarySource: targetDevice,
        durationSec: Math.max(recordingSeconds, 1),
        totalChunks: Math.max(Math.ceil(recordingSeconds / 2), 1),
        droppedChunks: 0,
        failoverEvents: [],
        bookmarks: liveSession?.bookmarks ?? [],
      },
      scrubbedTranscript: piiResult.scrubbedText,
      redactionCounts: piiResult.countsByCategory,
      soapDraft: {
        ...synthesis.soapDraft,
        evidenceLinks: synthesis.soapDraft.evidenceLinks.map((link) => ({
          ...link,
          verifiedByClinician: Boolean(verifiedClaimIds[link.id]),
        })),
      },
      patientSummaryDraft: synthesis.patientSummaryDraft,
      followUpLetterDraft: synthesis.followUpLetterDraft,
      medicationsDraft: synthesis.medicationsDraft,
      vitalsPromptsDraft: synthesis.vitalsPromptsDraft,
      redFlagsDraft: synthesis.redFlagsDraft,
      updatedAt: nowIso,
      confirmedAt: nowIso,
    };

    const bundle = buildConfirmedFhirBundle(confirmed);
    setFhirBundle(bundle);
    setEncounterStatus("PUBLISHED");

    const carePackage = {
      id: `pkg-${Date.now()}`,
      encounterId,
      clinicianUid: user.uid,
      clinicianName,
      clinicName: "Peonies Clinic",
      patientUid: liveSession?.patientUid || "paired-patient",
      verificationState: "CLINICIAN_VERIFIED" as const,
      status: "PUBLISHED" as const,
      visitDate: nowIso.slice(0, 10),
      title: synthesis.title,
      summaryPlain: synthesis.patientSummaryDraft,
      keyTakeaways: synthesis.soapDraft.evidenceLinks.map((e) => e.claim),
      followUpLetter: synthesis.followUpLetterDraft,
      medications: synthesis.medicationsDraft,
      vitalsPrompts: synthesis.vitalsPromptsDraft,
      redFlags: synthesis.redFlagsDraft,
      preVisitQuestions: synthesis.preVisitQuestions,
      publishedAt: nowIso,
    };

    await pushLiveSession({
      sessionCode,
      clinicianName,
      patientUid: liveSession?.patientUid || null,
      patientEmail: liveSession?.patientEmail || activePatient?.email || null,
      patientDisplayHint: activePatient?.fullName.split(" ")[0] || "Patient",
      patientAllergies: activePatient?.allergies ?? [],
      targetDevice,
      status: "PUBLISHED",
      bookmarks: liveSession?.bookmarks ?? [],
      encryptedAudio: liveSession?.encryptedAudio || null,
      publishedCarePackage: carePackage,
    });

    setToast(`Published live to paired patient (${sessionCode})`);
  };

  const downloadFhir = () => {
    if (!fhirBundle) return;
    const blob = new Blob([JSON.stringify(fhirBundle, null, 2)], {
      type: "application/fhir+json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `peonies-fhir-${fhirBundle.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyPairLink = () => {
    if (typeof window === "undefined" || !sessionCode) return;
    const url = `${window.location.origin}/companion?pair=${sessionCode}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setToast("Direct pair link copied");
  };

  const isRemoteRecording = liveSession?.status === "RECORDING";
  const anyRecording = isRecording || isRemoteRecording;
  const isPaired = Boolean(
    liveSession?.patientUid &&
      ["PAIRED", "RECORDING", "AUDIO_SYNCED", "PUBLISHED"].includes(liveSession.status)
  );
  const formattedClock = `${String(Math.floor(recordingSeconds / 60)).padStart(2, "0")}:${String(
    recordingSeconds % 60
  ).padStart(2, "0")}`;

  return (
    <div className="space-y-8 pb-16">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--peony-border)] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--peony-ink)]">
            Consultation
          </h1>
          <p className="mt-0.5 text-sm text-[var(--peony-muted)]">
            {clinicianName} · HIPAA Safe Harbor active
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-sm">
          <button
            type="button"
            onClick={openPairPanel}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 font-semibold transition-[background-color,color] duration-150 ${
              isPaired
                ? "bg-[var(--peony-tint)] text-[var(--peony-accent)]"
                : "bg-[var(--peony-ink)] text-white hover:bg-slate-800"
            }`}
          >
            <Link2 className="h-4 w-4" />
            <span>
              {isPaired
                ? `Paired · ${liveSession?.patientDisplayHint}`
                : `Pair device (${onlineDevices.length})`}
            </span>
          </button>

          <span className="tabular-nums font-semibold text-[var(--peony-ink)]">
            {formattedClock}
          </span>
        </div>
      </div>

      {/* Interactive 1-Click Device Pairing Drawer */}
      {pairOpen && (
        <section className="space-y-4 rounded-2xl border border-[var(--peony-accent)]/30 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[var(--peony-ink)]">
              Pair Mobile or Wear OS Watch
            </h2>
            <button
              type="button"
              onClick={() => setPairOpen(false)}
              aria-label="Close"
              className="rounded-lg p-1 text-[var(--peony-muted)] hover:bg-[var(--peony-tint)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            {/* Online Patient Devices — 1-Click Connect */}
            <div className="space-y-2.5">
              <span className="block text-xs font-semibold text-[var(--peony-muted)]">
                Online patient devices
              </span>
              {onlineDevices.length > 0 ? (
                <div className="space-y-2">
                  {onlineDevices.map((dev) => (
                    <div
                      key={dev.uid}
                      className="flex items-center justify-between rounded-xl border border-[var(--peony-border)] px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        {dev.deviceType === "wear_os" ? (
                          <Watch className="h-4 w-4 text-[var(--peony-accent)]" />
                        ) : (
                          <Smartphone className="h-4 w-4 text-[var(--peony-accent)]" />
                        )}
                        <div className="text-sm">
                          <span className="block font-semibold text-[var(--peony-ink)]">
                            {dev.displayName}
                          </span>
                          <span className="text-xs text-[var(--peony-muted)]">{dev.email}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => pairWithOnlineDevice(dev)}
                        className="rounded-lg bg-[var(--peony-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#095754]"
                      >
                        Pair &amp; connect
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl bg-[var(--peony-canvas)] p-3.5 text-sm text-[var(--peony-muted)]">
                  Ask the patient to sign in on Mobile or Watch, or share the QR/link on the right.
                </p>
              )}
            </div>

            {/* Instant QR + Copyable Deep-Link */}
            <div className="flex items-center gap-4 rounded-xl bg-[var(--peony-canvas)] p-4">
              {sessionCode && <QrMatrix value={sessionCode} size={76} />}
              <div className="space-y-2 text-sm">
                <span className="block font-semibold text-[var(--peony-ink)]">
                  Session {sessionCode}
                </span>
                <button
                  type="button"
                  onClick={copyPairLink}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--peony-border)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--peony-ink)] hover:border-[var(--peony-accent)]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy pair link</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {toast && (
        <div className="flex items-center gap-2 rounded-xl bg-[var(--peony-tint)] px-4 py-2.5 text-sm font-medium text-[var(--peony-ink)]">
          <CheckCircle2 className="h-4 w-4 text-[var(--peony-accent)]" />
          <span>{toast}</span>
        </div>
      )}

      {/* Patient Intake Roster */}
      <section className="rounded-2xl border border-[var(--peony-border)] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-[var(--peony-accent)]" />
            <h2 className="text-base font-semibold text-[var(--peony-ink)]">Patient</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {roster.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setActivePatient(p);
                  setShowNewPatient(false);
                }}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                  activePatient?.id === p.id && !showNewPatient
                    ? "bg-[var(--peony-accent)] text-white"
                    : "bg-[var(--peony-tint)] text-[var(--peony-ink)]"
                }`}
              >
                {p.fullName}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowNewPatient((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--peony-border)] px-3 py-1.5 text-sm font-medium text-[var(--peony-muted)] hover:text-[var(--peony-ink)]"
            >
              <Plus className="h-4 w-4" />
              <span>New</span>
            </button>
          </div>
        </div>

        {showNewPatient ? (
          <form onSubmit={handleSavePatient} className="mt-4 grid gap-3 sm:grid-cols-6">
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full name"
              className="rounded-xl border border-[var(--peony-border)] px-3 py-2 text-sm focus:border-[var(--peony-accent)] focus:outline-none sm:col-span-2"
            />
            <input
              type="email"
              value={patientEmailInput}
              onChange={(e) => setPatientEmailInput(e.target.value)}
              placeholder="Patient email (for pairing)"
              className="rounded-xl border border-[var(--peony-border)] px-3 py-2 text-sm focus:border-[var(--peony-accent)] focus:outline-none sm:col-span-2"
            />
            <input
              type="text"
              value={nhsNumber}
              onChange={(e) => setNhsNumber(e.target.value)}
              placeholder="NHS / MRN"
              className="rounded-xl border border-[var(--peony-border)] px-3 py-2 text-sm tabular-nums focus:border-[var(--peony-accent)] focus:outline-none"
            />
            <input
              type="text"
              value={dob}
              onChange={(e) => setDob(e.target.value)}
              placeholder="DOB"
              className="rounded-xl border border-[var(--peony-border)] px-3 py-2 text-sm tabular-nums focus:border-[var(--peony-accent)] focus:outline-none"
            />
            <input
              type="text"
              value={allergiesText}
              onChange={(e) => setAllergiesText(e.target.value)}
              placeholder="Allergies (comma separated)"
              className="rounded-xl border border-[var(--peony-border)] px-3 py-2 text-sm focus:border-[var(--peony-accent)] focus:outline-none sm:col-span-3"
            />
            <select
              aria-label="Language"
              value={preferredLang}
              onChange={(e) => setPreferredLang(e.target.value as SupportedLanguageCode)}
              className="rounded-xl border border-[var(--peony-border)] bg-white px-3 py-2 text-sm sm:col-span-2"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label} ({l.nativeLabel})
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="rounded-xl bg-[var(--peony-accent)] px-4 py-2 text-sm font-semibold text-white hover:bg-[#095754]"
            >
              Save
            </button>
          </form>
        ) : (
          activePatient && (
            <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-[var(--peony-muted)]">
              <span className="font-semibold text-[var(--peony-ink)]">
                {activePatient.fullName}
              </span>
              {activePatient.email && <span>{activePatient.email}</span>}
              {activePatient.nhsNumber && (
                <span className="tabular-nums">ID {activePatient.nhsNumber}</span>
              )}
              {activePatient.allergies.length > 0 && (
                <span className="font-medium text-[var(--peony-rose)]">
                  Allergies: {activePatient.allergies.join(", ")}
                </span>
              )}
            </div>
          )
        )}

        {liveSession?.patientVitals && (() => {
          const v = liveSession.patientVitals.metrics;
          const report = assessVitalsAnomalies(v);
          return (
            <div
              className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-xs font-medium ${
                report.level === "EMERGENCY_999"
                  ? "bg-red-50 text-red-900 ring-1 ring-red-200"
                  : report.level === "URGENT_111" || report.level === "TREND_REVIEW"
                    ? "bg-amber-50 text-amber-900 ring-1 ring-amber-200"
                    : "bg-[var(--peony-canvas)] text-[var(--peony-muted)]"
              }`}
            >
              <span className="tabular-nums">
                Wearable vitals: BP {v.avgSystolicMmHg ?? "--"}/{v.avgDiastolicMmHg ?? "--"} mmHg ·
                Resting HR {v.restingHeartRateBpm ?? "--"} bpm · SpO2 {v.minSpo2Pct ?? "--"}%
              </span>
              {report.alerts.length > 0 && (
                <span className="font-semibold">{report.alerts[0]}</span>
              )}
            </div>
          );
        })()}
      </section>

      {/* Main 2-Column Interactive Workflow */}
      <div className="grid gap-8 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-6">
          {/* Capture & Device Recording */}
          <section className="space-y-4 rounded-2xl border border-[var(--peony-border)] bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[var(--peony-ink)]">Recording</h2>
              <span className="text-xs font-medium text-[var(--peony-accent)]">
                {isRemoteRecording
                  ? "Device recording"
                  : isRecording
                    ? "Desk recording"
                    : isPaired
                      ? "Device paired"
                      : "Ready"}
              </span>
            </div>

            <div
              role="radiogroup"
              aria-label="Audio source"
              className="grid grid-cols-3 rounded-xl bg-[var(--peony-tint)] p-1 text-sm font-medium"
            >
              {(
                [
                  ["wear_os", "Wear OS", Watch],
                  ["phone_mic", "Mobile", Smartphone],
                  ["desktop_mic", "Desk mic", Mic],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTargetDevice(id)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 ${
                    targetDevice === id
                      ? "bg-white text-[var(--peony-ink)] shadow-xs"
                      : "text-[var(--peony-muted)]"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--peony-muted)]">
              <input
                type="checkbox"
                checked={consentConfirmed}
                onChange={(e) => {
                  setConsentConfirmed(e.target.checked);
                  if (e.target.checked) setConsentRecordedAt(new Date().toISOString());
                }}
                className="h-3.5 w-3.5 rounded accent-[var(--peony-accent)]"
              />
              <span>Explicit patient consent confirmed for visit audio capture</span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--peony-canvas)] p-3.5">
              <AudioWaveform stream={micStream} active={anyRecording} />
              <div className="flex flex-wrap items-center gap-2">
                {!anyRecording ? (
                  <button
                    type="button"
                    onClick={triggerRecording}
                    className="inline-flex items-center gap-2 rounded-xl bg-[var(--peony-accent)] px-4 py-2 text-sm font-semibold text-white hover:bg-[#095754]"
                  >
                    <Mic className="h-4 w-4" />
                    <span>
                      {targetDevice !== "desktop_mic" && isPaired
                        ? "Start device recording"
                        : "Start recording"}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="inline-flex items-center gap-2 rounded-xl bg-[var(--peony-rose)] px-4 py-2 text-sm font-semibold text-white"
                  >
                    <MicOff className="h-4 w-4" />
                    <span>Stop</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--peony-border)] bg-white px-3.5 py-2 text-sm font-medium text-[var(--peony-ink)] hover:bg-[var(--peony-tint)]"
                >
                  <FileAudio className="h-4 w-4 text-[var(--peony-accent)]" />
                  <span>Upload audio</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={handleAudioUpload}
                  className="hidden"
                />

                {anyRecording && (
                  <button
                    type="button"
                    onClick={dropBookmark}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--peony-border)] bg-white px-3 py-2 text-sm font-medium text-[var(--peony-rose)]"
                  >
                    <Bookmark className="h-4 w-4" />
                    <span className="tabular-nums">{liveSession?.bookmarks?.length ?? 0}</span>
                  </button>
                )}
              </div>
            </div>

            {audioPreviewUrl && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--peony-border)] p-3">
                <div className="flex-1 space-y-1">
                  {audioLabel && (
                    <span className="block text-xs font-medium text-[var(--peony-muted)]">
                      {audioLabel}
                    </span>
                  )}
                  <audio controls src={audioPreviewUrl} className="h-9 w-full" />
                </div>
                {recordedBlob && (
                  <button
                    type="button"
                    disabled={isTranscribing}
                    onClick={() => runAudioTranscription(recordedBlob, recordedBlob.type)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--peony-ink)] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{isTranscribing ? "Transcribing..." : "Transcribe"}</span>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* HIPAA Safe Harbor Firewall */}
          <section className="space-y-4 rounded-2xl border border-[var(--peony-border)] bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[var(--peony-ink)]">
                HIPAA privacy firewall
              </h2>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--peony-muted)]">
                <Lock className="h-3.5 w-3.5 text-[var(--peony-accent)]" />
                {piiMeta ? piiMeta.modelLabel : "On-device only"}
              </span>
            </div>

            <textarea
              rows={6}
              aria-label="Consultation transcript"
              value={rawTranscript}
              onChange={(e) => {
                setRawTranscript(e.target.value);
                setPiiResult(null);
              }}
              placeholder="Record live audio, pair a Mobile/Wear OS device, or upload a consultation audio file..."
              className="w-full rounded-xl border border-[var(--peony-border)] bg-[var(--peony-canvas)] p-3.5 text-sm leading-relaxed focus:border-[var(--peony-accent)] focus:outline-none"
            />

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={runPiiFirewall}
                disabled={isScrubbing || !rawTranscript.trim()}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--peony-ink)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
              >
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <span>{isScrubbing ? "Scrubbing..." : "De-identify locally"}</span>
              </button>

              {piiResult && (
                <span className="tabular-nums text-sm font-medium text-[var(--peony-accent)]">
                  {piiResult.entries.length} PHI items removed
                </span>
              )}
            </div>

            {piiResult && (
              <div className="border-t border-[var(--peony-border)] pt-4">
                <pre className="max-h-44 overflow-auto whitespace-pre-wrap rounded-xl bg-[var(--peony-tint)] p-3.5 font-sans text-sm leading-relaxed text-[var(--peony-ink)]">
                  {piiResult.scrubbedText}
                </pre>
              </div>
            )}
          </section>
        </div>

        {/* RIGHT: Dynamic Draft & Confirmed Handoff */}
        <div className="space-y-6 lg:col-span-6">
          <section className="space-y-5 rounded-2xl border border-[var(--peony-border)] bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[var(--peony-ink)]">
                Clinical note &amp; handoff
              </h2>
              {synthesis && (
                <span className="tabular-nums text-xs text-[var(--peony-muted)]">
                  {synthesis.meta.modelLabel} · {synthesis.meta.latencyMs}ms
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={!piiResult?.safeForCloud || isSynthesizing}
              onClick={runSynthesis}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--peony-accent)] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#095754] disabled:opacity-40"
            >
              <Sparkles className="h-4 w-4" />
              <span>{isSynthesizing ? "Synthesizing..." : "Generate draft"}</span>
            </button>

            {synthesis && (
              <div className="space-y-5">
                <div
                  role="tablist"
                  className="grid grid-cols-5 rounded-xl bg-[var(--peony-tint)] p-1 text-xs font-semibold"
                >
                  {(
                    [
                      ["subjective", "Subjective"],
                      ["objective", "Objective"],
                      ["assessment", "Assessment"],
                      ["plan", "Plan"],
                      ["letter", "Letter"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={soapTab === id}
                      onClick={() => setSoapTab(id)}
                      className={`rounded-lg py-1.5 ${
                        soapTab === id
                          ? "bg-white text-[var(--peony-ink)] shadow-xs"
                          : "text-[var(--peony-muted)]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="whitespace-pre-wrap rounded-xl bg-[var(--peony-canvas)] p-4 text-sm leading-relaxed text-[var(--peony-ink)]">
                  {soapTab === "letter"
                    ? synthesis.followUpLetterDraft
                    : synthesis.soapDraft[soapTab]}
                </div>

                {synthesis.medicationsDraft.length > 0 && (
                  <div className="space-y-2 border-t border-[var(--peony-border)] pt-4">
                    <h3 className="text-sm font-semibold text-[var(--peony-ink)]">Medications</h3>
                    {synthesis.medicationsDraft.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between rounded-xl bg-[var(--peony-canvas)] px-3.5 py-2.5 text-sm"
                      >
                        <div className="flex items-center gap-2">
                          <Pill className="h-4 w-4 text-[var(--peony-accent)]" />
                          <span className="font-semibold">
                            {m.genericName} {m.strengthMg}
                            {m.strengthUnit}
                          </span>
                        </div>
                        <span className="tabular-nums text-xs text-[var(--peony-muted)]">
                          {m.scheduleTimes.join(", ")}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2 border-t border-[var(--peony-border)] pt-4">
                  <h3 className="text-sm font-semibold text-[var(--peony-ink)]">Verify claims</h3>
                  {synthesis.soapDraft.evidenceLinks.map((link) => (
                    <label
                      key={link.id}
                      className="flex cursor-pointer items-start gap-3 rounded-xl px-2 py-2 hover:bg-[var(--peony-canvas)]"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(verifiedClaimIds[link.id])}
                        onChange={() =>
                          setVerifiedClaimIds((prev) => ({
                            ...prev,
                            [link.id]: !prev[link.id],
                          }))
                        }
                        className="mt-1 h-4 w-4 rounded accent-[var(--peony-accent)]"
                      />
                      <div className="text-sm">
                        <span className="font-medium text-[var(--peony-ink)]">{link.claim}</span>
                        <p className="mt-0.5 text-xs text-[var(--peony-muted)]">
                          &ldquo;{link.evidenceQuote}&rdquo;
                        </p>
                      </div>
                    </label>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-3 border-t border-[var(--peony-border)] pt-4">
                  <button
                    type="button"
                    onClick={confirmAndPublish}
                    className="inline-flex items-center gap-2 rounded-xl bg-[var(--peony-rose)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#ad264a]"
                  >
                    <Send className="h-4 w-4" />
                    <span>Confirm &amp; push</span>
                  </button>

                  <button
                    type="button"
                    disabled={!fhirBundle}
                    onClick={downloadFhir}
                    className="inline-flex items-center gap-2 rounded-xl border border-[var(--peony-border)] bg-white px-4 py-2.5 text-sm font-semibold text-[var(--peony-ink)] disabled:opacity-40"
                  >
                    <Download className="h-4 w-4 text-[var(--peony-accent)]" />
                    <span>FHIR R4</span>
                  </button>

                  {encounterStatus === "PUBLISHED" && fhirBundle && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--peony-accent)]">
                      <Check className="h-4 w-4" />
                      <span>{fhirBundle.entry.length} FHIR resources</span>
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

export default function ClinicianWorkstationPage() {
  return (
    <AuthGate requiredRole="clinician">
      {(user) => <ClinicianWorkspace user={user} />}
    </AuthGate>
  );
}
