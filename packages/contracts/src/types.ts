export type UserRole = "clinician" | "patient" | "carer";

export type EncounterStatus = "DRAFT" | "CONFIRMED" | "PUBLISHED";

export type VerificationState = "CLINICIAN_VERIFIED" | "PATIENT_CAPTURED";

export type CaptureSource = "wear_os" | "phone_mic" | "desktop_mic";

export type InferenceSource = "ON_DEVICE" | "IN_CLOUD" | "LOCAL_RULES";

export type SupportedLanguageCode = "en" | "yo" | "ur" | "es" | "pl" | "pa" | "ar";

export interface SupportedLanguage {
  code: SupportedLanguageCode;
  label: string;
  nativeLabel: string;
  speechLocale: string;
}

export const SUPPORTED_LANGUAGES: SupportedLanguage[] = [
  { code: "en", label: "English (UK)", nativeLabel: "English", speechLocale: "en-GB" },
  { code: "yo", label: "Yoruba", nativeLabel: "Yorùbá", speechLocale: "yo-NG" },
  { code: "ur", label: "Urdu", nativeLabel: "اردو", speechLocale: "ur-PK" },
  { code: "es", label: "Spanish", nativeLabel: "Español", speechLocale: "es-ES" },
  { code: "pl", label: "Polish", nativeLabel: "Polski", speechLocale: "pl-PL" },
  { code: "pa", label: "Punjabi", nativeLabel: "ਪੰਜਾਬੀ", speechLocale: "pa-IN" },
  { code: "ar", label: "Arabic", nativeLabel: "العربية", speechLocale: "ar-SA" },
];

export interface DualConsentRecord {
  clinicianConsentAt: string;
  patientConsentAt: string;
  initiatedBy: "clinician" | "patient";
  captureSource: CaptureSource;
  consentVersion: string;
  piiFirewallActive: boolean;
}

export interface ClinicalBookmark {
  id: string;
  offsetSeconds: number;
  label: string;
  source: CaptureSource;
  createdAt: string;
}

export interface FailoverEvent {
  atOffsetSeconds: number;
  fromSource: CaptureSource;
  toSource: CaptureSource;
  reason: string;
  gapMs: number;
}

export interface CaptureTelemetry {
  primarySource: CaptureSource;
  durationSec: number;
  totalChunks: number;
  droppedChunks: number;
  watchBatteryPct?: number;
  failoverEvents: FailoverEvent[];
  bookmarks: ClinicalBookmark[];
}

export interface EvidenceLink {
  id: string;
  section: "subjective" | "objective" | "assessment" | "plan" | "medication";
  claim: string;
  evidenceQuote: string;
  bookmarkId?: string;
  requiresVerification: boolean;
  verifiedByClinician: boolean;
}

export interface SoapDraft {
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
  evidenceLinks: EvidenceLink[];
}

export interface MedicationInstruction {
  id: string;
  genericName: string;
  brandNames: string[];
  strengthMg: number;
  strengthUnit: "mg" | "mcg" | "ml" | "units";
  form: "tablet" | "capsule" | "modified-release" | "inhaler" | "liquid" | "injection";
  dosageInstructions: string;
  scheduleTimes: string[]; // HH:mm 24h strings
  cooldownMinutes: number;
  packQuantity: number;
  remainingQuantity: number;
  refillAlertThreshold: number;
  isHighRisk: boolean;
  approvedByPatient: boolean;
  active: boolean;
  warnings: string[];
}

export interface VitalsMetricSummary {
  avgHeartRateBpm?: number;
  restingHeartRateBpm?: number;
  avgSystolicMmHg?: number;
  avgDiastolicMmHg?: number;
  minSpo2Pct?: number;
  avgBloodGlucoseMmolL?: number;
  avgDailySteps?: number;
  avgSleepHours?: number;
}

export interface VitalsSnapshot {
  id: string;
  patientUid: string;
  periodStart: string;
  periodEnd: string;
  sourceDevices: string[];
  metrics: VitalsMetricSummary;
  sharedWithClinicianUid?: string;
  sharedAt?: string;
}

export interface CarePackage {
  id: string;
  encounterId?: string;
  clinicianUid?: string;
  clinicianName?: string;
  clinicName?: string;
  patientUid: string;
  verificationState: VerificationState;
  status: "PUBLISHED" | "REVOKED";
  visitDate: string;
  title: string;
  summaryPlain: string;
  keyTakeaways: string[];
  followUpLetter: string;
  medications: MedicationInstruction[];
  vitalsPrompts: string[];
  redFlags: string[];
  preVisitQuestions: string[];
  publishedAt: string;
}

export interface EncounterRecord {
  id: string;
  clinicianUid: string;
  clinicianName: string;
  clinicName: string;
  patientUid?: string;
  status: EncounterStatus;
  consent: DualConsentRecord;
  captureTelemetry: CaptureTelemetry;
  scrubbedTranscript: string;
  redactionCounts: Record<string, number>;
  attachedVitalsSnapshot?: VitalsSnapshot;
  soapDraft: SoapDraft;
  patientSummaryDraft: string;
  followUpLetterDraft: string;
  medicationsDraft: MedicationInstruction[];
  vitalsPromptsDraft: string[];
  redFlagsDraft: string[];
  fhirBundle?: FhirBundle;
  updatedAt: string;
  confirmedAt?: string;
  publishedPackageId?: string;
}

export interface AdherenceLog {
  id: string;
  medId: string;
  medName: string;
  scheduledFor: string;
  status: "TAKEN" | "SNOOZED" | "SKIPPED";
  confirmedVia: "wear_haptic" | "phone_tap" | "pack_scan" | "web";
  skipReason?: string;
  loggedAt: string;
}

export interface SideEffectLog {
  id: string;
  symptomText: string;
  severity: "mild" | "moderate" | "severe";
  linkedMedIds: string[];
  heartRateBpm?: number;
  source: "wear_voice" | "phone" | "web";
  loggedAt: string;
}

export interface Gs1ParsedData {
  raw: string;
  gtin?: string;
  expiryIso?: string;
  batchLot?: string;
  serial?: string;
  isExpired: boolean;
  daysUntilExpiry?: number;
}

export interface PharmacyScanInput {
  barcodeRaw?: string;
  ocrLabelText: string;
  scanMode: "prescription_pickup" | "otc_purchase" | "dose_confirm";
}

export type PharmacyVerdict =
  | "MATCH"
  | "STRENGTH_MISMATCH"
  | "FORM_MISMATCH"
  | "INTERACTION_WARNING"
  | "DUPLICATE_INGREDIENT"
  | "ALLERGY_ALERT"
  | "EXPIRED"
  | "UNRECOGNIZED";

export interface PharmacyScanResult {
  verdict: PharmacyVerdict;
  severity: "safe" | "caution" | "danger";
  detectedGenericName?: string;
  detectedBrandName?: string;
  detectedStrengthMg?: number;
  detectedForm?: string;
  matchedMedicationId?: string;
  gs1?: Gs1ParsedData;
  headline: string;
  explanation: string;
  pharmacistQuestion: string;
  warnings: string[];
  checkedAt: string;
}

export interface DoseSafetyEvaluation {
  allowed: boolean;
  isDoubleDoseRisk: boolean;
  minutesSinceLastDose?: number;
  nextSafeAtIso?: string;
  remainingQuantity: number;
  needsRepeatPrescription: boolean;
  message: string;
}

export interface RedFlagAssessment {
  level: "NONE" | "URGENT_111" | "EMERGENCY_999";
  matchedTriggers: string[];
  headline: string;
  actionGuidance: string;
  callNumber?: "999" | "111";
}

export interface ClinicalTermExplanation {
  clinicalTerm: string;
  plainMeaning: string;
  source?: string;
}

export interface SourceCitation {
  label: string;
  type: "visit_summary" | "medication_list" | "clinic_letter" | "vitals" | "guideline";
  excerpt?: string;
}

export interface VitalsAnomalyReport {
  level: "NORMAL" | "TREND_REVIEW" | "URGENT_111" | "EMERGENCY_999";
  alerts: string[];
  summary: string;
  callNumber?: "999" | "111";
}

export interface NonDiagnosticCheckResult {
  blocked: boolean;
  reason?: string;
  safeBoundaryResponse?: string;
}

export interface FhirResource {
  resourceType: string;
  id: string;
  [key: string]: unknown;
}

export interface FhirBundle {
  resourceType: "Bundle";
  id: string;
  type: "document";
  timestamp: string;
  meta: {
    profile: string[];
    tag: Array<{ system: string; code: string; display: string }>;
  };
  entry: Array<{
    fullUrl: string;
    resource: FhirResource;
  }>;
}
