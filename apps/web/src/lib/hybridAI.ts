"use client";

import {
  applyOnDeviceSemanticRedactions,
  assessNonDiagnosticBoundary,
  assessRedFlags,
  assessVitalsAnomalies,
  buildDynamicClinicalExtraction,
  detectPotentialPiiLeaks,
  extractClinicalGlossary,
  extractMedicationsFromTranscript,
  getClinicalGuidelineCitations,
  scrubPiiDeterministic,
  SUPPORTED_LANGUAGES,
  type CarePackage,
  type ClinicalBookmark,
  type ClinicalTermExplanation,
  type InferenceSource,
  type MedicationInstruction,
  type PiiScrubResult,
  type RedFlagAssessment,
  type SoapDraft,
  type SourceCitation,
  type SupportedLanguageCode,
  type VitalsSnapshot,
} from "@peonies/contracts";
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
  ResponseModality,
  Schema,
} from "firebase/ai";
import { getFirebaseServices } from "./firebase";

const CLOUD_CLINICAL_MODEL =
  process.env.NEXT_PUBLIC_FIREBASE_CLOUD_MODEL || "gemini-3.8-flash";
const CLOUD_FALLBACK_MODEL =
  process.env.NEXT_PUBLIC_FIREBASE_FALLBACK_MODEL || "gemini-3.5-flash-lite";
const CLOUD_TTS_MODEL =
  process.env.NEXT_PUBLIC_FIREBASE_TTS_MODEL || "gemini-3.8-flash-tts";

export interface HybridExecutionMeta {
  inferenceSource: InferenceSource;
  modelLabel: string;
  latencyMs: number;
}

export interface ClinicalSynthesisOutput {
  title: string;
  soapDraft: SoapDraft;
  patientSummaryDraft: string;
  followUpLetterDraft: string;
  medicationsDraft: MedicationInstruction[];
  vitalsPromptsDraft: string[];
  redFlagsDraft: string[];
  preVisitQuestions: string[];
  meta: HybridExecutionMeta;
}

export interface SimplifiedLetterOutput {
  plainSummary: string;
  keyTakeaways: string[];
  translatedSummary: string;
  preVisitQuestions: string[];
  clinicalTerms: ClinicalTermExplanation[];
  citations: SourceCitation[];
  meta: HybridExecutionMeta;
}

export interface VoiceQaTurn {
  question: string;
  answer: string;
}

export interface VoiceQaOutput {
  redFlag: RedFlagAssessment;
  answer: string;
  citations: SourceCitation[];
  nonDiagnosticBoundaryTriggered?: boolean;
  meta: HybridExecutionMeta;
}

export interface AudioTranscriptionOutput {
  transcript: string;
  meta: HybridExecutionMeta;
  error?: string;
}

interface ChromePromptApiSession {
  prompt(input: string): Promise<string>;
  destroy?: () => void;
}

interface ChromeLanguageModelGlobal {
  availability?: () => Promise<string>;
  create?: (opts?: { systemPrompt?: string }) => Promise<ChromePromptApiSession>;
}

function getChromeLanguageModel(): ChromeLanguageModelGlobal | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    LanguageModel?: ChromeLanguageModelGlobal;
    ai?: { languageModel?: ChromeLanguageModelGlobal };
  };
  return win.LanguageModel ?? win.ai?.languageModel ?? null;
}

function getAiInstance() {
  const services = getFirebaseServices();
  if (!services) return null;
  const appCheckConfigured = Boolean(process.env.NEXT_PUBLIC_RECAPTCHA_ENTERPRISE_KEY);
  return getAI(services.app, {
    backend: new GoogleAIBackend(),
    ...(appCheckConfigured ? { useLimitedUseAppCheckTokens: true } : {}),
  });
}

// ── Structured Output Schemas (Firebase AI Logic Schema.object) ──────────────

const piiRedactionSchema = Schema.object({
  properties: {
    items: Schema.array({ items: Schema.string() }),
  },
});

const clinicalDraftSchema = Schema.object({
  properties: {
    title: Schema.string(),
    subjective: Schema.string(),
    objective: Schema.string(),
    assessment: Schema.string(),
    plan: Schema.string(),
    patientSummary: Schema.string(),
    followUpLetter: Schema.string(),
    vitalsPrompts: Schema.array({ items: Schema.string() }),
    redFlags: Schema.array({ items: Schema.string() }),
    preVisitQuestions: Schema.array({ items: Schema.string() }),
    medications: Schema.array({
      items: Schema.object({
        properties: {
          genericName: Schema.string(),
          brandNames: Schema.array({ items: Schema.string() }),
          strengthMg: Schema.number(),
          strengthUnit: Schema.string(),
          form: Schema.string(),
          dosageInstructions: Schema.string(),
          scheduleTimes: Schema.array({ items: Schema.string() }),
          isHighRisk: Schema.boolean(),
          warnings: Schema.array({ items: Schema.string() }),
        },
      }),
    }),
    evidenceLinks: Schema.array({
      items: Schema.object({
        properties: {
          id: Schema.string(),
          section: Schema.string(),
          claim: Schema.string(),
          evidenceQuote: Schema.string(),
          requiresVerification: Schema.boolean(),
        },
      }),
    }),
  },
});

const simplifiedLetterSchema = Schema.object({
  properties: {
    plainSummary: Schema.string(),
    keyTakeaways: Schema.array({ items: Schema.string() }),
    translatedSummary: Schema.string(),
    preVisitQuestions: Schema.array({ items: Schema.string() }),
    clinicalTerms: Schema.array({
      items: Schema.object({
        properties: {
          clinicalTerm: Schema.string(),
          plainMeaning: Schema.string(),
        },
      }),
    }),
  },
});

export async function probeOnDeviceNanoStatus(): Promise<{
  available: boolean;
  label: string;
}> {
  if (typeof window === "undefined") return { available: false, label: "Checking" };
  const lm = getChromeLanguageModel();
  if (!lm?.availability) return { available: false, label: "Hybrid ready" };
  try {
    const status = await lm.availability();
    if (status === "available" || status === "readily") {
      return { available: true, label: "Gemini Nano ready" };
    }
    return { available: false, label: `Nano ${status}` };
  } catch {
    return { available: false, label: "Hybrid ready" };
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("Failed to read audio file"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Transcribes a real uploaded or recorded consultation audio file (.mp3, .wav, .m4a, .webm)
 * using Firebase AI Logic Multimodal Gemini (`inlineData` audio part).
 */
export async function transcribeAudioFile(file: Blob, mimeType?: string): Promise<AudioTranscriptionOutput> {
  const started = performance.now();
  const resolvedMime = mimeType || file.type || "audio/webm";

  const ai = getAiInstance();
  if (!ai) {
    return {
      transcript: "",
      error: "Firebase AI Logic is not configured in this environment.",
      meta: {
        inferenceSource: "LOCAL_RULES",
        modelLabel: "Audio unavailable",
        latencyMs: Math.round(performance.now() - started),
      },
    };
  }

  try {
    const base64Audio = await blobToBase64(file);
    const model = getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: { model: CLOUD_CLINICAL_MODEL },
    });

    const result = await model.generateContent([
      "Transcribe this medical consultation audio verbatim with speaker labels (Clinician: / Patient:). Preserve all spoken numbers, drug names, dosages, and dates accurately so the local PII firewall can inspect and redact them.",
      {
        inlineData: {
          mimeType: resolvedMime,
          data: base64Audio,
        },
      },
    ]);

    return {
      transcript: result.response.text().trim(),
      meta: {
        inferenceSource: "IN_CLOUD",
        modelLabel: `${CLOUD_CLINICAL_MODEL} audio`,
        latencyMs: Math.round(performance.now() - started),
      },
    };
  } catch (err) {
    return {
      transcript: "",
      error:
        err instanceof Error
          ? `Audio transcription needs Firebase AI Logic enabled (${err.message})`
          : "Audio transcription failed",
      meta: {
        inferenceSource: "LOCAL_RULES",
        modelLabel: "Audio error",
        latencyMs: Math.round(performance.now() - started),
      },
    };
  }
}

/**
 * Two-Stage Local PII Firewall.
 * Stage 1: Deterministic UK Mod-11 + Regex scrubber.
 * Stage 2: Strictly ONLY_ON_DEVICE Gemini Nano (never routes raw PII to cloud).
 */
export async function scrubPiiHybrid(
  rawText: string,
  patientNames: string[] = []
): Promise<{ result: PiiScrubResult; meta: HybridExecutionMeta }> {
  const started = performance.now();
  const stage1 = scrubPiiDeterministic(rawText, { patientNames });

  try {
    const ai = getAiInstance();
    if (ai) {
      const nanoModel = getGenerativeModel(ai, {
        mode: InferenceMode.ONLY_ON_DEVICE,
        onDeviceParams: {
          promptOptions: {
            responseConstraint: piiRedactionSchema as unknown as Record<string, unknown>,
          },
        },
      });
      const prompt = `Return JSON {"items": [...]} listing any remaining personal names, relatives, or street addresses in this text. Empty array if none.\n\n${stage1.scrubbedText}`;
      const response = await nanoModel.generateContent(prompt);
      const parsed = JSON.parse(response.response.text()) as { items?: string[] };
      const merged = applyOnDeviceSemanticRedactions(
        stage1,
        (parsed.items ?? []).map((text) => ({ text, category: "CONTEXTUAL_PII" }))
      );
      return {
        result: merged,
        meta: {
          inferenceSource: "ON_DEVICE",
          modelLabel: "On-device Nano",
          latencyMs: Math.round(performance.now() - started),
        },
      };
    }

    const lm = getChromeLanguageModel();
    if (lm?.availability && lm.create) {
      const avail = await lm.availability();
      if (avail === "available" || avail === "readily") {
        const session = await lm.create({
          systemPrompt: 'Return ONLY JSON {"items": [...]} of remaining personal names or addresses.',
        });
        const raw = await session.prompt(stage1.scrubbedText);
        session.destroy?.();
        const jsonMatch = raw.match(/\{[\s\S]*\}/);
        const parsed = jsonMatch ? (JSON.parse(jsonMatch[0]) as { items?: string[] }) : {};
        const merged = applyOnDeviceSemanticRedactions(
          stage1,
          (parsed.items ?? []).map((text) => ({ text, category: "CONTEXTUAL_PII" }))
        );
        return {
          result: merged,
          meta: {
            inferenceSource: "ON_DEVICE",
            modelLabel: "Chrome Nano",
            latencyMs: Math.round(performance.now() - started),
          },
        };
      }
    }
  } catch {
    // Fail-closed: never fall back to cloud with raw PII
  }

  return {
    result: stage1,
    meta: {
      inferenceSource: "LOCAL_RULES",
      modelLabel: "Local UK firewall",
      latencyMs: Math.round(performance.now() - started),
    },
  };
}

/**
 * Dynamically generates evidence-linked SOAP notes, Medications, Care Card & NHS Letter
 * strictly from the ACTUAL PII-scrubbed consultation transcript (zero hardcoded stubs).
 */
export async function synthesizeClinicalDraft(params: {
  scrubbedTranscript: string;
  bookmarks: ClinicalBookmark[];
  vitals?: VitalsSnapshot;
  clinicianName?: string;
}): Promise<ClinicalSynthesisOutput> {
  const started = performance.now();

  const leaks = detectPotentialPiiLeaks(params.scrubbedTranscript);
  if (leaks.length > 0) {
    throw new Error(`PII firewall blocked upload: ${leaks.join(", ")}`);
  }

  const ai = getAiInstance();
  if (ai && typeof navigator !== "undefined" && navigator.onLine) {
    try {
      const cloudModel = getGenerativeModel(ai, {
        mode: InferenceMode.ONLY_IN_CLOUD,
        inCloudParams: {
          model: CLOUD_CLINICAL_MODEL,
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: clinicalDraftSchema,
          },
        },
      });

      const prompt = `UK NHS clinical documentation assistant. Use ONLY the PII-scrubbed consultation transcript, wrist bookmarks, and opt-in vitals below. Keep all [PLACEHOLDER] tokens intact. Never invent diagnoses or medications not in the transcript.

Bookmarks: ${JSON.stringify(params.bookmarks)}
Vitals: ${JSON.stringify(params.vitals?.metrics ?? {})}
Transcript:
${params.scrubbedTranscript}`;

      const res = await cloudModel.generateContent(prompt);
      const parsed = JSON.parse(res.response.text());

      const cloudMeds: MedicationInstruction[] = Array.isArray(parsed.medications)
        ? parsed.medications.map((m: Record<string, unknown>, idx: number) => ({
            id: `med-${String(m.genericName ?? idx).toLowerCase().replace(/\s+/g, "-")}-${idx}`,
            genericName: String(m.genericName ?? "Medication"),
            brandNames: Array.isArray(m.brandNames) ? m.brandNames.map(String) : [],
            strengthMg: Number(m.strengthMg ?? 0),
            strengthUnit: (["mg", "mcg", "ml", "units"].includes(String(m.strengthUnit))
              ? String(m.strengthUnit)
              : "mg") as MedicationInstruction["strengthUnit"],
            form: (["tablet", "capsule", "modified-release", "inhaler", "liquid", "injection"].includes(
              String(m.form)
            )
              ? String(m.form)
              : "tablet") as MedicationInstruction["form"],
            dosageInstructions: String(m.dosageInstructions ?? ""),
            scheduleTimes:
              Array.isArray(m.scheduleTimes) && m.scheduleTimes.length > 0
                ? m.scheduleTimes.map(String)
                : ["08:00"],
            cooldownMinutes: 360,
            packQuantity: 28,
            remainingQuantity: 28,
            refillAlertThreshold: 7,
            isHighRisk: Boolean(m.isHighRisk),
            approvedByPatient: true,
            active: true,
            warnings: Array.isArray(m.warnings) ? m.warnings.map(String) : [],
          }))
        : extractMedicationsFromTranscript(params.scrubbedTranscript);

      return {
        title: String(parsed.title || "Consultation Summary"),
        soapDraft: {
          subjective: String(parsed.subjective ?? ""),
          objective: String(parsed.objective ?? ""),
          assessment: String(parsed.assessment ?? ""),
          plan: String(parsed.plan ?? ""),
          evidenceLinks: (parsed.evidenceLinks ?? []).map(
            (e: Record<string, unknown>, i: number) => ({
              id: String(e.id ?? `ev-${i + 1}`),
              section: (e.section as SoapDraft["evidenceLinks"][number]["section"]) ?? "plan",
              claim: String(e.claim ?? ""),
              evidenceQuote: String(e.evidenceQuote ?? ""),
              requiresVerification: Boolean(e.requiresVerification ?? true),
              verifiedByClinician: false,
            })
          ),
        },
        patientSummaryDraft: String(parsed.patientSummary ?? ""),
        followUpLetterDraft: String(parsed.followUpLetter ?? ""),
        medicationsDraft: cloudMeds,
        vitalsPromptsDraft: Array.isArray(parsed.vitalsPrompts) ? parsed.vitalsPrompts : [],
        redFlagsDraft: Array.isArray(parsed.redFlags) ? parsed.redFlags : [],
        preVisitQuestions: Array.isArray(parsed.preVisitQuestions) ? parsed.preVisitQuestions : [],
        meta: {
          inferenceSource: "IN_CLOUD",
          modelLabel: CLOUD_CLINICAL_MODEL,
          latencyMs: Math.round(performance.now() - started),
        },
      };
    } catch {
      // Dynamic local parser runs strictly on the actual recorded transcript (zero stub drugs)
    }
  }

  const dynamic = buildDynamicClinicalExtraction({
    scrubbedTranscript: params.scrubbedTranscript,
    bookmarks: params.bookmarks,
    vitals: params.vitals,
    clinicianName: params.clinicianName,
  });

  return {
    ...dynamic,
    meta: {
      inferenceSource: "LOCAL_RULES",
      modelLabel: "Local clinical parser",
      latencyMs: Math.round(performance.now() - started),
    },
  };
}

/**
 * Extracts readable text from an uploaded clinic letter, discharge summary, or lab report
 * (.txt / .md / .csv locally; .pdf or image files via Firebase AI Logic multimodal Gemini).
 */
export async function extractClinicalDocumentText(file: File): Promise<{
  text: string;
  meta: HybridExecutionMeta;
  error?: string;
}> {
  const started = performance.now();
  const isPlainText =
    file.type.startsWith("text/") || /\.(txt|md|csv|json)$/i.test(file.name);

  if (isPlainText) {
    const text = (await file.text()).trim();
    return {
      text,
      meta: {
        inferenceSource: "ON_DEVICE",
        modelLabel: "Local document read",
        latencyMs: Math.round(performance.now() - started),
      },
    };
  }

  const ai = getAiInstance();
  if (ai && typeof navigator !== "undefined" && navigator.onLine) {
    try {
      const base64Data = await blobToBase64(file);
      const model = getGenerativeModel(ai, {
        mode: InferenceMode.ONLY_IN_CLOUD,
        inCloudParams: { model: CLOUD_CLINICAL_MODEL },
      });
      const res = await model.generateContent([
        "Extract the clinical text, lab values, diagnoses, and medication plan verbatim from this NHS letter or medical report so Peonies can scrub personal identifiers locally and simplify it. Return plain text only.",
        {
          inlineData: {
            mimeType: file.type || "application/pdf",
            data: base64Data,
          },
        },
      ]);
      return {
        text: res.response.text().trim(),
        meta: {
          inferenceSource: "IN_CLOUD",
          modelLabel: `${CLOUD_CLINICAL_MODEL} document`,
          latencyMs: Math.round(performance.now() - started),
        },
      };
    } catch (err) {
      return {
        text: "",
        error:
          err instanceof Error
            ? `Document extraction needs Firebase AI Logic enabled (${err.message})`
            : "Could not read PDF/image file",
        meta: {
          inferenceSource: "LOCAL_RULES",
          modelLabel: "Document error",
          latencyMs: Math.round(performance.now() - started),
        },
      };
    }
  }

  return {
    text: "",
    error: "Upload a .txt file offline, or connect online to extract PDF/image reports.",
    meta: {
      inferenceSource: "LOCAL_RULES",
      modelLabel: "Offline",
      latencyMs: Math.round(performance.now() - started),
    },
  };
}

/**
 * Hybrid NHS Letter Simplifier, Translator, Clinical Term Explainer & 3 Vitals-Aware Questions Coach.
 * Operates strictly on the provided letter text (zero hardcoded stub replies).
 */
export async function simplifyAndTranslateLetter(params: {
  letterText: string;
  targetLanguage: SupportedLanguageCode;
  strictOfflineOnly: boolean;
  vitals?: VitalsSnapshot;
}): Promise<SimplifiedLetterOutput> {
  const started = performance.now();
  const scrubbed = scrubPiiDeterministic(params.letterText);
  const langMeta =
    SUPPORTED_LANGUAGES.find((l) => l.code === params.targetLanguage) ?? SUPPORTED_LANGUAGES[0];

  const deterministicTerms = extractClinicalGlossary(scrubbed.scrubbedText);
  const guidelineCitations = getClinicalGuidelineCitations(scrubbed.scrubbedText);
  const vitalsReport = params.vitals ? assessVitalsAnomalies(params.vitals.metrics) : null;

  const baseCitations: SourceCitation[] = [
    { label: "Uploaded / pasted clinic letter", type: "clinic_letter" },
    ...(params.vitals ? [{ label: "Wearable vitals snapshot", type: "vitals" as const }] : []),
    ...guidelineCitations,
  ];

  const mode = params.strictOfflineOnly
    ? InferenceMode.ONLY_ON_DEVICE
    : InferenceMode.PREFER_ON_DEVICE;

  try {
    const ai = getAiInstance();
    if (ai) {
      const model = getGenerativeModel(ai, {
        mode,
        onDeviceParams: {
          promptOptions: {
            responseConstraint: simplifiedLetterSchema as unknown as Record<string, unknown>,
          },
        },
        inCloudParams: {
          model: CLOUD_FALLBACK_MODEL,
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: simplifiedLetterSchema,
          },
        },
      });

      const prompt = `Simplify this UK NHS letter or lab report into plain everyday English, translate the summary into ${langMeta.label}, pair original clinical terms with plain meanings in clinicalTerms, and write 3 concise prioritized questions for the doctor using recent vitals (${JSON.stringify(params.vitals?.metrics ?? {})}${vitalsReport && vitalsReport.alerts.length > 0 ? `, flagged trends: ${vitalsReport.alerts.join("; ")}` : ""}). Strictly explain only what is in the document; never invent new diagnoses or unprescribed treatments.

Letter:
${scrubbed.scrubbedText}`;

      const result = await model.generateContent(prompt);
      const parsed = JSON.parse(result.response.text());
      const src =
        (result.response as unknown as { inferenceSource?: string }).inferenceSource === "ON_DEVICE"
          ? "ON_DEVICE"
          : "IN_CLOUD";

      const modelTerms: ClinicalTermExplanation[] = Array.isArray(parsed.clinicalTerms)
        ? parsed.clinicalTerms
            .filter(
              (t: Record<string, unknown>) =>
                typeof t?.clinicalTerm === "string" && typeof t?.plainMeaning === "string"
            )
            .map((t: Record<string, unknown>) => ({
              clinicalTerm: String(t.clinicalTerm),
              plainMeaning: String(t.plainMeaning),
              source: "Clinic letter",
            }))
        : [];

      const mergedTerms = [...modelTerms];
      for (const dt of deterministicTerms) {
        if (
          !mergedTerms.some(
            (m) => m.clinicalTerm.toLowerCase() === dt.clinicalTerm.toLowerCase()
          )
        ) {
          mergedTerms.push(dt);
        }
      }

      return {
        plainSummary: String(parsed.plainSummary ?? ""),
        keyTakeaways: Array.isArray(parsed.keyTakeaways) ? parsed.keyTakeaways : [],
        translatedSummary: String(parsed.translatedSummary ?? ""),
        preVisitQuestions: Array.isArray(parsed.preVisitQuestions)
          ? parsed.preVisitQuestions.slice(0, 3)
          : [],
        clinicalTerms: mergedTerms.slice(0, 8),
        citations: baseCitations,
        meta: {
          inferenceSource: src,
          modelLabel: src === "ON_DEVICE" ? "On-device Nano" : CLOUD_FALLBACK_MODEL,
          latencyMs: Math.round(performance.now() - started),
        },
      };
    }
  } catch {
    // Dynamic offline extraction below
  }

  const extracted = buildDynamicClinicalExtraction({
    scrubbedTranscript: scrubbed.scrubbedText,
    bookmarks: [],
    vitals: params.vitals,
  });

  const questions = [...extracted.preVisitQuestions];
  if (vitalsReport && vitalsReport.alerts.length > 0) {
    questions[0] = `My wearable flagged "${vitalsReport.alerts[0]}" — does my current plan need adjusting?`;
  }

  const plainSummary = extracted.patientSummaryDraft || scrubbed.scrubbedText.slice(0, 280);
  return {
    plainSummary,
    keyTakeaways: extracted.soapDraft.evidenceLinks.map((e) => e.claim),
    translatedSummary:
      params.targetLanguage === "en"
        ? plainSummary
        : `[${langMeta.nativeLabel} — enable Gemini Nano or Firebase AI Logic for full translation] ${plainSummary}`,
    preVisitQuestions: questions.slice(0, 3),
    clinicalTerms: deterministicTerms,
    citations: baseCitations,
    meta: {
      inferenceSource: "ON_DEVICE",
      modelLabel: params.strictOfflineOnly ? "On-device local" : "Local parser",
      latencyMs: Math.round(performance.now() - started),
    },
  };
}

/**
 * Grounded Multi-Turn Voice Q&A strictly over the patient's REAL Care Package, Clinic Letter & Vitals.
 * Runs deterministic 999/111 emergency triage AND non-diagnostic boundary checks FIRST,
 * and attaches explicit source citations to every answer.
 */
export async function answerPatientVoiceQuestion(params: {
  question: string;
  carePackage: CarePackage;
  targetLanguage: SupportedLanguageCode;
  strictOfflineOnly: boolean;
  letterText?: string;
  vitals?: VitalsSnapshot | null;
  history?: VoiceQaTurn[];
}): Promise<VoiceQaOutput> {
  const started = performance.now();

  const redFlag = assessRedFlags(params.question);
  if (redFlag.level !== "NONE") {
    return {
      redFlag,
      answer: `${redFlag.headline}. ${redFlag.actionGuidance}`,
      citations: [{ label: "NHS 999 / 111 deterministic triage", type: "guideline" }],
      meta: {
        inferenceSource: "LOCAL_RULES",
        modelLabel: "NHS 999/111 guard",
        latencyMs: Math.round(performance.now() - started),
      },
    };
  }

  const boundary = assessNonDiagnosticBoundary(params.question);
  if (boundary.blocked && boundary.safeBoundaryResponse) {
    return {
      redFlag,
      answer: boundary.safeBoundaryResponse,
      nonDiagnosticBoundaryTriggered: true,
      citations: [{ label: "Peonies non-diagnostic safety boundary", type: "guideline" }],
      meta: {
        inferenceSource: "LOCAL_RULES",
        modelLabel: "Non-diagnostic guard",
        latencyMs: Math.round(performance.now() - started),
      },
    };
  }

  const vitalsReport = params.vitals ? assessVitalsAnomalies(params.vitals.metrics) : null;
  const combinedText = `${params.carePackage.summaryPlain} ${params.letterText ?? ""} ${params.question}`;
  const citations: SourceCitation[] = [
    {
      label: `Visit summary (${params.carePackage.visitDate})`,
      type: "visit_summary",
    },
  ];
  if (params.carePackage.medications.length > 0) {
    citations.push({ label: "Confirmed medication list", type: "medication_list" });
  }
  if (params.letterText?.trim()) {
    citations.push({ label: "Clinic letter / lab report", type: "clinic_letter" });
  }
  if (params.vitals) {
    citations.push({ label: "Wearable vitals", type: "vitals" });
  }
  citations.push(...getClinicalGuidelineCitations(combinedText).slice(0, 2));

  const mode = params.strictOfflineOnly
    ? InferenceMode.ONLY_ON_DEVICE
    : InferenceMode.PREFER_ON_DEVICE;
  const langMeta =
    SUPPORTED_LANGUAGES.find((l) => l.code === params.targetLanguage) ?? SUPPORTED_LANGUAGES[0];

  try {
    const ai = getAiInstance();
    if (ai) {
      const model = getGenerativeModel(ai, {
        mode,
        inCloudParams: { model: CLOUD_FALLBACK_MODEL },
      });

      const recentHistory = (params.history ?? []).slice(-4);
      const scrubbedLetter = params.letterText?.trim()
        ? scrubPiiDeterministic(params.letterText).scrubbedText.slice(0, 1400)
        : "";

      const prompt = `Peonies NHS care assistant. STRICT CLINICAL BOUNDARY: Only explain diagnoses, results, and treatments already documented in the patient's records below. NEVER diagnose new conditions or recommend unprescribed medicines or dose changes. Reply in ${langMeta.label} in 2–3 clear sentences and mention which record (visit summary, medication list, clinic letter, or vitals) supports your answer. If the answer is not in the records, say so and advise asking their GP or pharmacist.

Care Card:
${JSON.stringify({
  title: params.carePackage.title,
  summary: params.carePackage.summaryPlain,
  takeaways: params.carePackage.keyTakeaways,
  medications: params.carePackage.medications.map((m) => ({
    name: `${m.genericName} ${m.strengthMg}${m.strengthUnit}`,
    directions: m.dosageInstructions,
    times: m.scheduleTimes,
    warnings: m.warnings,
  })),
})}
${scrubbedLetter ? `\nClinic Letter / Labs:\n${scrubbedLetter}` : ""}
${params.vitals ? `\nRecent Wearable Vitals: ${JSON.stringify(params.vitals.metrics)} (${vitalsReport?.summary ?? ""})` : ""}
${recentHistory.length > 0 ? `\nPrevious Q&A:\n${recentHistory.map((h) => `Q: ${h.question}\nA: ${h.answer}`).join("\n")}` : ""}

Question: ${params.question}`;

      const result = await model.generateContent(prompt);
      const src =
        (result.response as unknown as { inferenceSource?: string }).inferenceSource === "ON_DEVICE"
          ? "ON_DEVICE"
          : "IN_CLOUD";

      return {
        redFlag,
        answer: result.response.text().trim(),
        citations,
        meta: {
          inferenceSource: src,
          modelLabel: src === "ON_DEVICE" ? "On-device Nano" : CLOUD_FALLBACK_MODEL,
          latencyMs: Math.round(performance.now() - started),
        },
      };
    }
  } catch {
    // Dynamic grounded fallback strictly over params.carePackage + vitals + glossary
  }

  const q = params.question.toLowerCase();
  const matchedMed = params.carePackage.medications.find(
    (m) =>
      q.includes(m.genericName.toLowerCase()) ||
      m.brandNames.some((b) => q.includes(b.toLowerCase()))
  );
  const glossaryHits = extractClinicalGlossary(`${params.question} ${params.letterText ?? ""}`);
  const matchedGlossary = glossaryHits.find(
    (g) =>
      q.includes(g.clinicalTerm.toLowerCase().split(" ")[0]) ||
      (q.includes("mean") && g.clinicalTerm.length > 0)
  );

  let answer = params.carePackage.summaryPlain;
  if (matchedMed) {
    answer = `From your confirmed medication list — ${matchedMed.genericName} ${matchedMed.strengthMg}${matchedMed.strengthUnit}: ${matchedMed.dosageInstructions} Scheduled at ${matchedMed.scheduleTimes.join(", ")}.`;
  } else if (
    params.vitals &&
    /\b(blood pressure|bp|heart rate|pulse|oxygen|spo2|vitals|watch|trend)\b/i.test(q)
  ) {
    answer = `From your wearable vitals: BP ${params.vitals.metrics.avgSystolicMmHg ?? "--"}/${params.vitals.metrics.avgDiastolicMmHg ?? "--"} mmHg, resting HR ${params.vitals.metrics.restingHeartRateBpm ?? "--"} bpm, SpO2 ${params.vitals.metrics.minSpo2Pct ?? "--"}%. ${vitalsReport?.summary ?? ""}`;
  } else if (matchedGlossary) {
    answer = `${matchedGlossary.clinicalTerm} means: ${matchedGlossary.plainMeaning} (${matchedGlossary.source ?? "NHS guidance"}).`;
  } else if (
    (q.includes("tablet") || q.includes("medicine") || q.includes("dose")) &&
    params.carePackage.medications.length > 0
  ) {
    answer = params.carePackage.medications
      .map(
        (m) =>
          `${m.genericName} ${m.strengthMg}${m.strengthUnit} (${m.scheduleTimes.join(", ")}): ${m.dosageInstructions}`
      )
      .join(" ");
  }

  return {
    redFlag,
    answer,
    citations,
    meta: {
      inferenceSource: "ON_DEVICE",
      modelLabel: "Grounded care card",
      latencyMs: Math.round(performance.now() - started),
    },
  };
}

/**
 * Client-side Speech Synthesis via Firebase AI Logic Gemini TTS (`gemini-3.8-flash-tts`)
 * with 24 kHz PCM Web Audio streaming playback, falling back to browser TTS offline.
 */
export async function speakTextHybrid(params: {
  text: string;
  language: SupportedLanguageCode;
  strictOfflineOnly?: boolean;
}): Promise<"GEMINI_TTS" | "BROWSER_TTS"> {
  const langMeta =
    SUPPORTED_LANGUAGES.find((l) => l.code === params.language) ?? SUPPORTED_LANGUAGES[0];

  if (!params.strictOfflineOnly && typeof navigator !== "undefined" && navigator.onLine) {
    const ai = getAiInstance();
    if (ai) {
      try {
        const ttsModel = getGenerativeModel(ai, {
          model: CLOUD_TTS_MODEL,
          generationConfig: {
            responseModalities: [ResponseModality.AUDIO],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } },
              languageCode: langMeta.speechLocale,
            },
          },
        });

        const prompt = `[Audio Profile: Calm, clear NHS nurse]\n${params.text}`;
        const streamResult = await ttsModel.generateContentStream(prompt);
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx({ sampleRate: 24000 });
        if (ctx.state === "suspended") await ctx.resume();

        let nextStartTime = ctx.currentTime;
        let playedAny = false;

        for await (const chunk of streamResult.stream) {
          for (const candidate of chunk.candidates ?? []) {
            for (const part of candidate.content?.parts ?? []) {
              if ("inlineData" in part && part.inlineData?.data) {
                const binary = window.atob(part.inlineData.data);
                const bytes = new Uint8Array(binary.length);
                for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
                const pcm16 = new Int16Array(bytes.buffer);
                const float32 = new Float32Array(pcm16.length);
                for (let i = 0; i < pcm16.length; i++) float32[i] = pcm16[i] / 32768.0;

                const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
                audioBuffer.copyToChannel(float32, 0);
                const src = ctx.createBufferSource();
                src.buffer = audioBuffer;
                src.connect(ctx.destination);
                const startAt = Math.max(nextStartTime, ctx.currentTime);
                src.start(startAt);
                nextStartTime = startAt + audioBuffer.duration;
                playedAny = true;
              }
            }
          }
        }
        if (playedAny) return "GEMINI_TTS";
      } catch {
        // Fall through cleanly to offline browser speechSynthesis
      }
    }
  }

  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(params.text);
    utter.lang = langMeta.speechLocale;
    window.speechSynthesis.speak(utter);
  }
  return "BROWSER_TTS";
}
