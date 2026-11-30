"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  assessRedFlags,
  evaluateDoseSafety,
  SUPPORTED_LANGUAGES,
  verifyPharmacyScan,
  type AdherenceLog,
  type CarePackage,
  type MedicationInstruction,
  type PharmacyScanResult,
  type SideEffectLog,
  type SupportedLanguageCode,
} from "@peonies/contracts";
import type { User } from "firebase/auth";
import {
  AlertOctagon,
  Bell,
  Bookmark,
  Camera,
  Check,
  CheckCircle2,
  FileText,
  Globe,
  HeartPulse,
  KeyRound,
  Lock,
  Mic,
  MicOff,
  PhoneCall,
  Pill,
  ScanBarcode,
  ShieldAlert,
  ShieldCheck,
  Volume2,
  Watch,
  X,
} from "lucide-react";
import { AudioWaveform } from "@/components/AudioWaveform";
import { AuthGate } from "@/components/AuthGate";
import {
  appendAdherenceLog,
  appendSideEffect,
  getStoredSessionCode,
  loadActiveCarePackage,
  loadAdherenceLogs,
  loadSideEffects,
  patchLiveSession,
  publishDevicePresence,
  saveActiveCarePackage,
  setStoredSessionCode,
  subscribeIncomingPatientSessions,
  subscribeLiveSession,
  uploadEncryptedConsultationAudio,
  type LiveConsultationSession,
} from "@/lib/careStore";
import {
  answerPatientVoiceQuestion,
  scrubPiiHybrid,
  simplifyAndTranslateLetter,
  speakTextHybrid,
  synthesizeClinicalDraft,
  type SimplifiedLetterOutput,
  type VoiceQaOutput,
} from "@/lib/hybridAI";

type CompanionTab = "care" | "voice" | "pharmacy" | "meds" | "watch";

function PatientCompanionInner({ user }: { user: User }) {
  const searchParams = useSearchParams();

  const [activeTab, setActiveTab] = useState<CompanionTab>("care");
  const [sessionCode, setSessionCode] = useState("");
  const [sessionInput, setSessionInput] = useState("");
  const [liveSession, setLiveSession] = useState<LiveConsultationSession | null>(null);
  const [carePackage, setCarePackage] = useState<CarePackage | null>(null);

  const [language, setLanguage] = useState<SupportedLanguageCode>("en");
  const [strictOfflineLock, setStrictOfflineLock] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  // Remote Paired Recording OR Solo Patient Recording
  const [isRecording, setIsRecording] = useState(false);
  const [micStream, setMicStream] = useState<MediaStream | null>(null);
  const [liveSpokenText, setLiveSpokenText] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);

  // NHS Letter Simplifier
  const [letterText, setLetterText] = useState("");
  const [letterResult, setLetterResult] = useState<SimplifiedLetterOutput | null>(null);
  const [isSimplifying, setIsSimplifying] = useState(false);
  const [checkedQuestions, setCheckedQuestions] = useState<Record<number, boolean>>({});

  // Voice Q&A
  const [voiceInput, setVoiceInput] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [qaOutput, setQaOutput] = useState<VoiceQaOutput | null>(null);
  const [isAnswering, setIsAnswering] = useState(false);

  // Pharmacy Verifier
  const [barcodeInput, setBarcodeInput] = useState("");
  const [ocrLabelInput, setOcrLabelInput] = useState("");
  const [scanMode, setScanMode] = useState<
    "prescription_pickup" | "otc_purchase" | "dose_confirm"
  >("prescription_pickup");
  const [pharmacyResult, setPharmacyResult] = useState<PharmacyScanResult | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Meds & Side Effects
  const [adherenceLogs, setAdherenceLogs] = useState<AdherenceLog[]>([]);
  const [doseAlert, setDoseAlert] = useState<{ blocked: boolean; text: string } | null>(null);
  const [sideEffects, setSideEffects] = useState<SideEffectLog[]>([]);
  const [sideEffectDraft, setSideEffectDraft] = useState("");

  // 1. Publish Live Presence so Clinician sees this Mobile/Web device for 1-click Pairing
  useEffect(() => {
    const isMobile =
      typeof navigator !== "undefined" && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    publishDevicePresence(isMobile ? "mobile" : "web");
    const heartbeat = setInterval(() => {
      publishDevicePresence(isMobile ? "mobile" : "web");
    }, 60_000);

    setCarePackage(loadActiveCarePackage());
    setAdherenceLogs(loadAdherenceLogs());
    setSideEffects(loadSideEffects());

    const fromUrl = (searchParams.get("pair") || searchParams.get("session"))
      ?.trim()
      .toUpperCase();
    const initial = fromUrl && fromUrl.length === 6 ? fromUrl : getStoredSessionCode() || "";
    if (initial) {
      setSessionCode(initial);
      setSessionInput(initial);
      setStoredSessionCode(initial);
    }

    // Listen for 1-click pairing requests pushed directly to this patient's UID!
    const unsubIncoming = subscribeIncomingPatientSessions((incoming) => {
      if (incoming && incoming.sessionCode !== sessionCode) {
        setSessionCode(incoming.sessionCode);
        setSessionInput(incoming.sessionCode);
        setStoredSessionCode(incoming.sessionCode);
      }
    });

    return () => {
      clearInterval(heartbeat);
      unsubIncoming();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, user.uid]);

  // 2. Live Firestore Subscription for Paired Session
  useEffect(() => {
    if (!sessionCode || sessionCode.length !== 6) return;
    return subscribeLiveSession(sessionCode, (session) => {
      setLiveSession(session);
      if (!session) return;

      // Clinician triggered Start Device Recording -> auto-start recording on this device!
      if (session.status === "RECORDING" && !isRecording) {
        startDeviceAudioCapture(true);
      } else if (session.status !== "RECORDING" && isRecording) {
        stopDeviceAudioCapture(true);
      }

      if (session.publishedCarePackage) {
        setCarePackage(session.publishedCarePackage);
        if (!letterText && session.publishedCarePackage.followUpLetter) {
          setLetterText(session.publishedCarePackage.followUpLetter);
        }
        setBanner(`Care card received: ${session.publishedCarePackage.title}`);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionCode, isRecording]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const speak = (text: string) => {
    speakTextHybrid({ text, language, strictOfflineOnly: strictOfflineLock }).catch(() => {});
  };

  const pairByCode = async () => {
    const clean = sessionInput.trim().toUpperCase();
    if (clean.length !== 6) {
      setBanner("Enter a 6-character code");
      return;
    }
    setStoredSessionCode(clean);
    setSessionCode(clean);
    await patchLiveSession(clean, {
      patientUid: user.uid,
      patientEmail: user.email || null,
      status: "PAIRED",
    });
    setBanner(`Paired to session ${clean}`);
  };

  const acceptPairing = async () => {
    if (!sessionCode) return;
    await patchLiveSession(sessionCode, {
      patientUid: user.uid,
      patientEmail: user.email || null,
      status: "PAIRED",
    });
    setBanner("Device paired — ready for clinician recording");
  };

  const startDeviceAudioCapture = async (pairedMode: boolean) => {
    setIsRecording(true);
    setLiveSpokenText("");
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
          stream.getTracks().forEach((t) => t.stop());
          setMicStream(null);

          if (pairedMode && sessionCode) {
            setBanner("Encrypting audio (AES-256-GCM) & syncing...");
            try {
              const ref = await uploadEncryptedConsultationAudio({
                sessionCode,
                audioBlob: blob,
                patientUid: user.uid,
              });
              await patchLiveSession(sessionCode, {
                status: "AUDIO_SYNCED",
                encryptedAudio: ref,
                deviceTranscript: liveSpokenText || undefined,
              });
              setBanner("Encrypted audio synced to clinician");
            } catch {
              setBanner("Transcript synced locally");
            }
          }
        };
        recorder.start(1000);
        recorderRef.current = recorder;
      } catch {
        setBanner("Mic permission needed to record audio");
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
            setLiveSpokenText((prev) => {
              const next = prev ? `${prev} ${spoken.trim()}` : spoken.trim();
              if (pairedMode && sessionCode) {
                patchLiveSession(sessionCode, { deviceTranscript: next }).catch(() => {});
              }
              return next;
            });
          }
        };
        rec.onerror = () => {};
        rec.start();
        speechRecRef.current = rec;
      } catch {
        // Ignore if unsupported
      }
    }
  };

  const stopDeviceAudioCapture = async (pairedMode: boolean) => {
    setIsRecording(false);
    recorderRef.current?.stop();
    recorderRef.current = null;
    speechRecRef.current?.stop();
    speechRecRef.current = null;

    if (!pairedMode && liveSpokenText.trim()) {
      const { result } = await scrubPiiHybrid(liveSpokenText, [user.displayName || ""]);
      const draft = await synthesizeClinicalDraft({
        scrubbedTranscript: result.scrubbedText,
        bookmarks: [],
      });
      const nowIso = new Date().toISOString();
      const pkg: CarePackage = {
        id: `pkg-solo-${Date.now()}`,
        patientUid: user.uid,
        clinicianName: "Self-recorded visit",
        clinicName: "Peonies Patient Capture",
        verificationState: "PATIENT_CAPTURED",
        status: "PUBLISHED",
        visitDate: nowIso.slice(0, 10),
        title: draft.title,
        summaryPlain: draft.patientSummaryDraft,
        keyTakeaways: draft.soapDraft.evidenceLinks.map((e) => e.claim),
        followUpLetter: draft.followUpLetterDraft,
        medications: draft.medicationsDraft,
        vitalsPrompts: draft.vitalsPromptsDraft,
        redFlags: draft.redFlagsDraft,
        preVisitQuestions: draft.preVisitQuestions,
        publishedAt: nowIso,
      };
      setCarePackage(pkg);
      saveActiveCarePackage(pkg);
      setLetterText(pkg.followUpLetter);
      setBanner("Cleaned visit summary saved privately");
    }
  };

  const dropWatchBookmark = async () => {
    if (!sessionCode || !liveSession) return;
    await patchLiveSession(sessionCode, {
      bookmarks: [
        ...liveSession.bookmarks,
        {
          id: `bm-${Date.now()}`,
          offsetSeconds: 0,
          label: "Watch bookmark",
          source: "wear_os",
          createdAt: new Date().toISOString(),
        },
      ],
    });
    setBanner("Bookmark synced");
  };

  const handleSimplify = async () => {
    if (!letterText.trim()) return;
    setIsSimplifying(true);
    const res = await simplifyAndTranslateLetter({
      letterText,
      targetLanguage: language,
      strictOfflineOnly: strictOfflineLock,
    });
    setLetterResult(res);
    setIsSimplifying(false);
  };

  const startVoiceMic = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        start: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!SpeechRec) return;
    try {
      const rec = new SpeechRec();
      const langMeta = SUPPORTED_LANGUAGES.find((l) => l.code === language);
      rec.lang = langMeta?.speechLocale ?? "en-GB";
      setIsListening(true);
      rec.onresult = (e) => {
        const t = e.results[0]?.[0]?.transcript;
        if (t) setVoiceInput(t);
      };
      rec.onend = () => setIsListening(false);
      rec.start();
    } catch {
      setIsListening(false);
    }
  };

  const askVoice = async (override?: string) => {
    if (!carePackage) return;
    const q = (override ?? voiceInput).trim();
    if (!q) return;
    if (override) setVoiceInput(override);
    setIsAnswering(true);
    const out = await answerPatientVoiceQuestion({
      question: q,
      carePackage,
      targetLanguage: language,
      strictOfflineOnly: strictOfflineLock,
    });
    setQaOutput(out);
    setIsAnswering(false);
    speak(out.answer);
  };

  const toggleCameraScanner = async () => {
    if (cameraOpen) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setCameraOpen(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      }, 50);
    } catch {
      setBanner("Camera unavailable; type pack text or barcode below");
    }
  };

  const verifyPack = () => {
    if (!ocrLabelInput.trim() && !barcodeInput.trim()) return;
    const res = verifyPharmacyScan(
      { barcodeRaw: barcodeInput || undefined, ocrLabelText: ocrLabelInput, scanMode },
      carePackage?.medications ?? [],
      liveSession?.patientAllergies ?? []
    );
    setPharmacyResult(res);
    speak(`${res.headline}. ${res.explanation}`);
  };

  const confirmDose = async (med: MedicationInstruction, via: AdherenceLog["confirmedVia"]) => {
    if (!carePackage) return;
    const safety = evaluateDoseSafety(med, adherenceLogs);
    if (!safety.allowed) {
      setDoseAlert({ blocked: true, text: safety.message });
      speak(safety.message);
      return;
    }
    const nextLogs = await appendAdherenceLog({
      id: `log-${Date.now()}`,
      medId: med.id,
      medName: `${med.genericName} ${med.strengthMg}${med.strengthUnit}`,
      scheduledFor: med.scheduleTimes[0] ?? "08:00",
      status: "TAKEN",
      confirmedVia: via,
      loggedAt: new Date().toISOString(),
    });
    setAdherenceLogs(nextLogs);

    const updated: CarePackage = {
      ...carePackage,
      medications: carePackage.medications.map((m) =>
        m.id === med.id ? { ...m, remainingQuantity: safety.remainingQuantity } : m
      ),
    };
    setCarePackage(updated);
    saveActiveCarePackage(updated);
    setDoseAlert({ blocked: false, text: safety.message });
  };

  const logSideEffect = async () => {
    if (!sideEffectDraft.trim()) return;
    const rf = assessRedFlags(sideEffectDraft);
    const entry: SideEffectLog = {
      id: `se-${Date.now()}`,
      symptomText: sideEffectDraft.trim(),
      severity: rf.level === "NONE" ? "mild" : "severe",
      linkedMedIds: carePackage?.medications.map((m) => m.id) ?? [],
      source: "wear_voice",
      loggedAt: new Date().toISOString(),
    };
    setSideEffects(await appendSideEffect(entry));
    setSideEffectDraft("");
    if (rf.level !== "NONE") {
      setActiveTab("voice");
      askVoice(entry.symptomText);
    }
  };

  const allergies = liveSession?.patientAllergies ?? [];

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-16">
      {/* Live 1-Click Pairing Request from Clinician */}
      {(liveSession?.status === "PAIRING" || liveSession?.status === "CONSENT_PENDING") && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--peony-accent)] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5 text-sm font-medium">
            <Watch className="h-5 w-5 text-rose-200" />
            <span>{liveSession.clinicianName} wants to pair for visit capture</span>
          </div>
          <button
            type="button"
            onClick={acceptPairing}
            className="rounded-xl bg-white px-4 py-1.5 text-sm font-semibold text-[var(--peony-accent)] hover:bg-teal-50"
          >
            Accept &amp; pair
          </button>
        </div>
      )}

      {/* Active Live Recording Bar (Synced Encrypted Audio -> Clinician) */}
      {isRecording && (
        <div className="space-y-2 rounded-2xl bg-[var(--peony-rose)] px-5 py-3.5 text-white">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Mic className="h-4 w-4" />
              <span>Recording encrypted audio (AES-256-GCM)</span>
            </div>
            <div className="flex items-center gap-2">
              {liveSession && (
                <button
                  type="button"
                  onClick={dropWatchBookmark}
                  className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Bookmark className="h-3.5 w-3.5" />
                  <span>Bookmark</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => stopDeviceAudioCapture(Boolean(liveSession?.status === "RECORDING"))}
                className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-[var(--peony-rose)]"
              >
                <MicOff className="h-3.5 w-3.5" />
                <span>Stop &amp; sync</span>
              </button>
            </div>
          </div>
          <AudioWaveform stream={micStream} active={isRecording} />
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--peony-border)] pb-5">
        <div>
          <div className="flex items-center gap-2">
            {carePackage && <ShieldCheck className="h-5 w-5 text-[var(--peony-accent)]" />}
            <h1 className="text-xl font-bold tracking-tight text-[var(--peony-ink)]">
              {carePackage ? carePackage.title : user.displayName || "Patient companion"}
            </h1>
          </div>
          <p className="mt-0.5 text-sm text-[var(--peony-muted)]">
            {carePackage
              ? `${carePackage.clinicianName} · ${carePackage.visitDate}`
              : sessionCode
                ? `Session ${sessionCode} · Online`
                : "Online · Ready for clinician pairing"}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--peony-border)] bg-white px-3 py-1.5 text-sm text-[var(--peony-ink)]">
            <Globe className="h-4 w-4 text-[var(--peony-accent)]" />
            <select
              aria-label="Language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as SupportedLanguageCode)}
              className="bg-transparent font-medium focus:outline-none"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nativeLabel}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => setStrictOfflineLock((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-medium ${
              strictOfflineLock
                ? "border-[var(--peony-accent)] bg-[var(--peony-accent)] text-white"
                : "border-[var(--peony-border)] bg-white text-[var(--peony-muted)]"
            }`}
          >
            <Lock className="h-4 w-4" />
            <span>{strictOfflineLock ? "On-device" : "Hybrid"}</span>
          </button>
        </div>
      </div>

      {/* Pair Code + Solo Recording Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--peony-border)] bg-white px-4 py-3">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-[var(--peony-muted)]" />
          <input
            type="text"
            placeholder="Session code"
            value={sessionInput}
            onChange={(e) => setSessionInput(e.target.value.toUpperCase())}
            maxLength={6}
            className="w-36 rounded-lg border border-[var(--peony-border)] px-3 py-1.5 text-sm uppercase tracking-widest tabular-nums focus:border-[var(--peony-accent)] focus:outline-none"
          />
          <button
            type="button"
            onClick={pairByCode}
            className="rounded-lg bg-[var(--peony-ink)] px-3.5 py-1.5 text-sm font-semibold text-white"
          >
            Pair
          </button>
        </div>

        {!isRecording && (
          <button
            type="button"
            onClick={() => startDeviceAudioCapture(false)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--peony-accent)] px-3.5 py-1.5 text-sm font-semibold text-white"
          >
            <Mic className="h-4 w-4" />
            <span>Record solo visit</span>
          </button>
        )}
      </div>

      {banner && (
        <div className="flex items-center justify-between rounded-xl bg-[var(--peony-tint)] px-4 py-2.5 text-sm font-medium text-[var(--peony-ink)]">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner(null)} aria-label="Dismiss">
            <X className="h-4 w-4 text-[var(--peony-muted)]" />
          </button>
        </div>
      )}

      {/* Segmented Navigation */}
      <div
        role="tablist"
        className="grid grid-cols-5 rounded-xl bg-[var(--peony-tint)] p-1 text-sm font-medium"
      >
        {(
          [
            ["care", "Care", FileText],
            ["voice", "Voice", Mic],
            ["pharmacy", "Pharmacy", ScanBarcode],
            ["meds", "Meds", Pill],
            ["watch", "Watch", Watch],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => setActiveTab(id)}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 ${
              activeTab === id
                ? "bg-white text-[var(--peony-ink)] shadow-xs"
                : "text-[var(--peony-muted)]"
            }`}
          >
            <Icon className="h-4 w-4" strokeWidth={1.9} />
            <span className="hidden sm:inline">{label}</span>
          </button>
        ))}
      </div>

      {/* CARE & LETTERS */}
      {activeTab === "care" && (
        <div className="space-y-6">
          {carePackage ? (
            <section className="space-y-4 rounded-2xl border border-[var(--peony-border)] bg-white p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[var(--peony-ink)]">
                  {carePackage.verificationState === "CLINICIAN_VERIFIED"
                    ? "Verified summary"
                    : "Self-recorded summary"}
                </h2>
                <button
                  type="button"
                  onClick={() => speak(carePackage.summaryPlain)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--peony-tint)] px-3 py-1.5 text-sm font-medium text-[var(--peony-accent)]"
                >
                  <Volume2 className="h-4 w-4" />
                  <span>Listen</span>
                </button>
              </div>
              <p className="text-sm leading-relaxed text-[var(--peony-ink)]">
                {carePackage.summaryPlain}
              </p>
              {carePackage.keyTakeaways.length > 0 && (
                <ul className="space-y-2 border-t border-[var(--peony-border)] pt-4 text-sm">
                  {carePackage.keyTakeaways.map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--peony-accent)]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : (
            <section className="rounded-2xl border border-dashed border-[var(--peony-border)] bg-white p-8 text-center text-sm text-[var(--peony-muted)]">
              Your device is visible to your clinician for 1-click pairing, or tap{" "}
              <strong>Record solo visit</strong>.
            </section>
          )}

          <section className="space-y-4 rounded-2xl border border-[var(--peony-border)] bg-white p-6">
            <h2 className="text-base font-semibold text-[var(--peony-ink)]">
              Simplify NHS letter
            </h2>
            <textarea
              rows={4}
              value={letterText}
              onChange={(e) => setLetterText(e.target.value)}
              placeholder="Paste a clinic letter to simplify, translate, and generate doctor questions..."
              className="w-full rounded-xl border border-[var(--peony-border)] bg-[var(--peony-canvas)] p-3.5 text-sm focus:border-[var(--peony-accent)] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleSimplify}
              disabled={isSimplifying || !letterText.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--peony-accent)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              <Globe className="h-4 w-4" />
              <span>{isSimplifying ? "Translating..." : "Simplify & translate"}</span>
            </button>

            {letterResult && (
              <div className="space-y-4 border-t border-[var(--peony-border)] pt-4">
                <div className="flex items-center justify-between text-xs text-[var(--peony-muted)]">
                  <span>{letterResult.meta.modelLabel}</span>
                  <button
                    type="button"
                    onClick={() => speak(letterResult.translatedSummary)}
                    className="inline-flex items-center gap-1 font-medium text-[var(--peony-accent)]"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>Listen</span>
                  </button>
                </div>
                <p className="text-sm leading-relaxed">{letterResult.translatedSummary}</p>
                <div className="space-y-2 pt-2">
                  <h3 className="text-sm font-semibold">Questions for your doctor</h3>
                  {letterResult.preVisitQuestions.map((q, idx) => (
                    <label key={q} className="flex cursor-pointer items-start gap-2.5 py-1 text-sm">
                      <input
                        type="checkbox"
                        checked={Boolean(checkedQuestions[idx])}
                        onChange={() =>
                          setCheckedQuestions((prev) => ({ ...prev, [idx]: !prev[idx] }))
                        }
                        className="mt-1 h-4 w-4 rounded accent-[var(--peony-accent)]"
                      />
                      <span className={checkedQuestions[idx] ? "line-through opacity-50" : ""}>
                        {q}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* VOICE Q&A */}
      {activeTab === "voice" && (
        <section className="space-y-5 rounded-2xl border border-[var(--peony-border)] bg-white p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[var(--peony-ink)]">Ask Peonies</h2>
            <button
              type="button"
              onClick={startVoiceMic}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-white ${
                isListening ? "bg-[var(--peony-rose)]" : "bg-[var(--peony-accent)]"
              }`}
            >
              <Mic className="h-4 w-4" />
              <span>{isListening ? "Listening" : "Speak"}</span>
            </button>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={voiceInput}
              onChange={(e) => setVoiceInput(e.target.value)}
              placeholder="Ask about your visit or tablets..."
              className="flex-1 rounded-xl border border-[var(--peony-border)] px-3.5 py-2.5 text-sm focus:border-[var(--peony-accent)] focus:outline-none"
            />
            <button
              type="button"
              disabled={isAnswering || !voiceInput.trim() || !carePackage}
              onClick={() => askVoice()}
              className="rounded-xl bg-[var(--peony-ink)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              Ask
            </button>
          </div>

          {qaOutput && (
            <div
              className={`space-y-3 rounded-xl p-4 ${
                qaOutput.redFlag.level === "EMERGENCY_999"
                  ? "bg-red-50 text-red-950 ring-1 ring-red-300"
                  : qaOutput.redFlag.level === "URGENT_111"
                    ? "bg-amber-50 text-amber-950 ring-1 ring-amber-300"
                    : "bg-[var(--peony-tint)] text-[var(--peony-ink)]"
              }`}
            >
              {qaOutput.redFlag.level !== "NONE" && (
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-red-700">
                    <AlertOctagon className="h-5 w-5" />
                    <span>{qaOutput.redFlag.headline}</span>
                  </span>
                  <a
                    href={`tel:${qaOutput.redFlag.callNumber}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-1.5 text-sm font-semibold text-white"
                  >
                    <PhoneCall className="h-4 w-4" />
                    <span>Call {qaOutput.redFlag.callNumber}</span>
                  </a>
                </div>
              )}
              <p className="text-sm leading-relaxed">{qaOutput.answer}</p>
              <div className="flex items-center justify-between text-xs text-[var(--peony-muted)]">
                <span>{qaOutput.meta.modelLabel}</span>
                <button
                  type="button"
                  onClick={() => speak(qaOutput.answer)}
                  className="inline-flex items-center gap-1 font-medium text-[var(--peony-accent)]"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>Replay</span>
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* PHARMACY CHECK */}
      {activeTab === "pharmacy" && (
        <section className="space-y-5 rounded-2xl border border-[var(--peony-border)] bg-white p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[var(--peony-ink)]">Pharmacy check</h2>
            <button
              type="button"
              onClick={toggleCameraScanner}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--peony-tint)] px-3 py-1.5 text-sm font-medium text-[var(--peony-accent)]"
            >
              <Camera className="h-4 w-4" />
              <span>{cameraOpen ? "Close camera" : "Camera"}</span>
            </button>
          </div>

          {cameraOpen && (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="h-48 w-full rounded-xl bg-black object-cover"
            />
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              placeholder="GS1 barcode (optional)"
              className="rounded-xl border border-[var(--peony-border)] px-3.5 py-2 text-sm tabular-nums"
            />
            <select
              value={scanMode}
              onChange={(e) =>
                setScanMode(
                  e.target.value as "prescription_pickup" | "otc_purchase" | "dose_confirm"
                )
              }
              className="rounded-xl border border-[var(--peony-border)] bg-white px-3.5 py-2 text-sm font-medium"
            >
              <option value="prescription_pickup">Prescription pickup</option>
              <option value="otc_purchase">Over-the-counter check</option>
              <option value="dose_confirm">Confirm before dose</option>
            </select>
          </div>

          <textarea
            rows={2}
            value={ocrLabelInput}
            onChange={(e) => setOcrLabelInput(e.target.value)}
            placeholder="Scan or enter box / dispensing label text..."
            className="w-full rounded-xl border border-[var(--peony-border)] bg-[var(--peony-canvas)] p-3 text-sm"
          />

          <button
            type="button"
            onClick={verifyPack}
            disabled={!ocrLabelInput.trim() && !barcodeInput.trim()}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--peony-accent)] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
          >
            <ScanBarcode className="h-4 w-4" />
            <span>Verify pack</span>
          </button>

          {pharmacyResult && (
            <div
              className={`space-y-2 rounded-xl p-4 ${
                pharmacyResult.severity === "safe"
                  ? "bg-emerald-50 text-emerald-950 ring-1 ring-emerald-200"
                  : pharmacyResult.severity === "caution"
                    ? "bg-amber-50 text-amber-950 ring-1 ring-amber-200"
                    : "bg-red-50 text-red-950 ring-1 ring-red-300"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold">{pharmacyResult.headline}</span>
                <button
                  type="button"
                  onClick={() => speak(`${pharmacyResult.headline}. ${pharmacyResult.explanation}`)}
                  aria-label="Speak verdict"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>
              <p className="text-sm">{pharmacyResult.explanation}</p>
              <p className="border-t border-black/10 pt-2 text-sm font-medium">
                Ask pharmacist: &ldquo;{pharmacyResult.pharmacistQuestion}&rdquo;
              </p>
            </div>
          )}
        </section>
      )}

      {/* MEDS & DOSES */}
      {activeTab === "meds" && (
        <div className="space-y-4">
          {doseAlert && (
            <div
              className={`flex items-center gap-2.5 rounded-xl px-4 py-3 text-sm font-medium ${
                doseAlert.blocked
                  ? "bg-red-50 text-red-900 ring-1 ring-red-300"
                  : "bg-[var(--peony-tint)] text-[var(--peony-ink)]"
              }`}
            >
              {doseAlert.blocked ? (
                <ShieldAlert className="h-4 w-4 shrink-0 text-red-600" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--peony-accent)]" />
              )}
              <span>{doseAlert.text}</span>
            </div>
          )}

          {carePackage && carePackage.medications.length > 0 ? (
            <div className="divide-y divide-[var(--peony-border)] rounded-2xl border border-[var(--peony-border)] bg-white">
              {carePackage.medications.map((med) => {
                const lowStock = med.remainingQuantity <= med.refillAlertThreshold;
                return (
                  <div
                    key={med.id}
                    className="flex flex-wrap items-center justify-between gap-4 p-5"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Pill className="h-4 w-4 text-[var(--peony-accent)]" />
                        <span className="text-base font-semibold">
                          {med.genericName} {med.strengthMg}
                          {med.strengthUnit}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 text-sm text-[var(--peony-muted)] tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Bell className="h-3.5 w-3.5" />
                          {med.scheduleTimes.join(", ")}
                        </span>
                        <span className={lowStock ? "font-semibold text-[var(--peony-rose)]" : ""}>
                          {med.remainingQuantity} left{lowStock ? " (Repeat Rx)" : ""}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => confirmDose(med, "wear_haptic")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--peony-accent)] px-4 py-2 text-sm font-semibold text-white"
                    >
                      <Check className="h-4 w-4" />
                      <span>Taken</span>
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <section className="rounded-2xl border border-dashed border-[var(--peony-border)] bg-white p-8 text-center text-sm text-[var(--peony-muted)]">
              Confirmed medications from your consultation will sync here automatically.
            </section>
          )}
        </div>
      )}

      {/* WEAR OS & ICE */}
      {activeTab === "watch" && (
        <div className="grid gap-6 sm:grid-cols-2">
          <section className="flex flex-col items-center justify-center rounded-2xl bg-[#0e1b1e] p-6 text-white">
            <div className="flex h-60 w-60 flex-col items-center justify-between rounded-full border-4 border-slate-700 bg-[#081012] p-6 text-center">
              <span className="tabular-nums text-xs text-teal-300">
                {isRecording
                  ? "Recording"
                  : liveSession?.status === "PAIRING"
                    ? "Pair request"
                    : "Watch online"}
              </span>
              <div>
                <span className="block text-base font-bold">
                  {carePackage?.medications[0]
                    ? `${carePackage.medications[0].genericName} ${carePackage.medications[0].strengthMg}${carePackage.medications[0].strengthUnit}`
                    : "Peonies Watch"}
                </span>
                <span className="tabular-nums text-xs text-slate-400">
                  {sessionCode ? `Session ${sessionCode}` : user.email}
                </span>
              </div>
              <div className="flex gap-2">
                {liveSession?.status === "PAIRING" ? (
                  <button
                    type="button"
                    onClick={acceptPairing}
                    className="rounded-full bg-[var(--peony-accent)] px-3.5 py-1.5 text-xs font-semibold text-white"
                  >
                    Accept
                  </button>
                ) : carePackage?.medications[0] ? (
                  <button
                    type="button"
                    onClick={() => confirmDose(carePackage.medications[0], "wear_haptic")}
                    className="rounded-full bg-[var(--peony-accent)] px-3.5 py-1.5 text-xs font-semibold text-white"
                  >
                    Taken
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={dropWatchBookmark}
                  className="rounded-full bg-slate-800 p-1.5 text-rose-300"
                  aria-label="Bookmark"
                >
                  <Bookmark className="h-4 w-4" />
                </button>
              </div>
            </div>
          </section>

          <div className="space-y-4">
            <section className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50/70 p-5">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--peony-rose)]">
                <HeartPulse className="h-4 w-4" />
                <span>Emergency ICE</span>
              </div>
              <p className="text-sm font-semibold text-[var(--peony-ink)]">
                {carePackage?.medications.filter((m) => m.isHighRisk).length
                  ? carePackage.medications
                      .filter((m) => m.isHighRisk)
                      .map((m) => `${m.genericName} ${m.strengthMg}${m.strengthUnit}`)
                      .join(", ")
                  : "No high-risk medicines recorded"}
              </p>
              <p className="text-sm text-[var(--peony-muted)]">
                Allergies: {allergies.length > 0 ? allergies.join(", ") : "None recorded"}
              </p>
            </section>

            <section className="space-y-3 rounded-2xl border border-[var(--peony-border)] bg-white p-5">
              <h3 className="text-sm font-semibold text-[var(--peony-ink)]">Side-effect log</h3>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={sideEffectDraft}
                  onChange={(e) => setSideEffectDraft(e.target.value)}
                  placeholder="Log a symptom or reaction"
                  className="flex-1 rounded-xl border border-[var(--peony-border)] px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={logSideEffect}
                  className="rounded-xl bg-[var(--peony-ink)] px-3.5 py-2 text-sm font-semibold text-white"
                >
                  Log
                </button>
              </div>
              {sideEffects.length > 0 && (
                <ul className="space-y-1.5 text-sm text-[var(--peony-muted)]">
                  {sideEffects.slice(0, 3).map((se) => (
                    <li key={se.id}>{se.symptomText}</li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PatientCompanionPage() {
  return (
    <AuthGate requiredRole="patient">
      {(user) => (
        <Suspense fallback={<div className="py-12 text-center text-sm text-slate-500">Loading...</div>}>
          <PatientCompanionInner user={user} />
        </Suspense>
      )}
    </AuthGate>
  );
}
