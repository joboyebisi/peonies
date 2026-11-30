import type {
  CarePackage,
  MedicationInstruction,
  VitalsSnapshot,
} from "./types.js";

/**
 * Valid synthetic UK NHS Number passing Modulus-11 check (943 476 5919 -> check digit 9).
 */
export const SAMPLE_SYNTHETIC_NHS_NUMBER = "943 476 5919";

export const SAMPLE_CONSULTATION_TRANSCRIPT = `Clinician (Dr. Priya Patel): Good morning Mrs. Adaeze Okafor, confirming your NHS Number 943 476 5919, DOB 14/03/1976, living at 24 Maple Gardens, SW1A 2AA, mobile 07700 900412. Your Wear OS watch shows you accepted recording.
Patient: Thank you Doctor. My blood pressure readings from my cuff and watch have been around 148 over 92 this week, and I get mild headaches in the morning.
Clinician: I can see your 7-day Peonies vitals snapshot: average BP 148/92 mmHg, resting heart rate 72 bpm, SpO2 98%. We are starting Amlodipine 5mg once every morning with water, and continuing your Apixaban 5mg twice daily for atrial fibrillation.
Patient: [BOOKMARK] Should I take Amlodipine with breakfast, and can I take Ibuprofen for my headaches?
Clinician: You can take Amlodipine 5mg with or without food around 8am. Very important: do NOT take Ibuprofen or Naproxen because they interact dangerously with Apixaban and increase bleeding risk. Use Paracetamol if needed, and monitor your ankles for swelling. Let's book a nurse blood-pressure check in 4 weeks and check your U&Es blood test.`;

export const SAMPLE_NHS_LETTER = `NHS Foundation Trust — Cardiology Outpatient Clinic
Patient: Adaeze Okafor | NHS No: 943 476 5919 | DOB: 14/03/1976
Address: 24 Maple Gardens, London SW1A 2AA

Dear Patient,
Following your hypertension and paroxysmal atrial fibrillation review, we have initiated Amlodipine 5mg OD (brand equivalent: Istin) to optimise your systolic BP (<135/85 mmHg home target). Please continue Apixaban 5mg BD and strictly avoid OTC NSAIDs (e.g., Ibuprofen). Please arrange fasting U&Es and HbA1c phlebotomy prior to your 4-week GP titration review. Seek urgent medical attention (999) for chest pain, acute dyspnoea, or unexplained heavy bleeding.`;

export const SAMPLE_VITALS_SNAPSHOT: VitalsSnapshot = {
  id: "vitals-demo-7d",
  patientUid: "patient-demo-1",
  periodStart: "2026-11-23T08:00:00Z",
  periodEnd: "2026-11-30T08:00:00Z",
  sourceDevices: ["Pixel Watch 3 (Wear OS Health Services)", "Omron Evolv BP (Health Connect)"],
  metrics: {
    avgHeartRateBpm: 74,
    restingHeartRateBpm: 68,
    avgSystolicMmHg: 148,
    avgDiastolicMmHg: 92,
    minSpo2Pct: 97,
    avgDailySteps: 6420,
    avgSleepHours: 6.9,
  },
  sharedWithClinicianUid: "clinician-demo-1",
  sharedAt: "2026-11-30T07:15:00Z",
};

export const SAMPLE_MEDICATIONS: MedicationInstruction[] = [
  {
    id: "med-amlodipine-5",
    genericName: "Amlodipine",
    brandNames: ["Istin"],
    strengthMg: 5,
    strengthUnit: "mg",
    form: "tablet",
    dosageInstructions: "Take ONE 5mg tablet once daily every morning with water (with or without food).",
    scheduleTimes: ["08:00"],
    cooldownMinutes: 720,
    packQuantity: 28,
    remainingQuantity: 28,
    refillAlertThreshold: 7,
    isHighRisk: false,
    approvedByPatient: true,
    active: true,
    warnings: ["Watch for ankle swelling or lightheadedness when standing quickly."],
  },
  {
    id: "med-apixaban-5",
    genericName: "Apixaban",
    brandNames: ["Eliquis"],
    strengthMg: 5,
    strengthUnit: "mg",
    form: "tablet",
    dosageInstructions: "Take ONE 5mg tablet twice daily (morning and evening). Do not stop without medical advice.",
    scheduleTimes: ["08:00", "20:00"],
    cooldownMinutes: 360,
    packQuantity: 56,
    remainingQuantity: 6,
    refillAlertThreshold: 7,
    isHighRisk: true,
    approvedByPatient: true,
    active: true,
    warnings: ["Blood thinner — strictly avoid Ibuprofen/Naproxen (NSAIDs). Report unusual bleeding."],
  },
];

export const SAMPLE_CARE_PACKAGE: CarePackage = {
  id: "pkg-demo-001",
  encounterId: "enc-demo-001",
  clinicianUid: "clinician-demo-1",
  clinicianName: "Dr. Priya Patel",
  clinicName: "St Thomas' Community GP Practice (NHS)",
  patientUid: "patient-demo-1",
  verificationState: "CLINICIAN_VERIFIED",
  status: "PUBLISHED",
  visitDate: "2026-11-30",
  title: "Blood Pressure & Anticoagulation Review",
  summaryPlain:
    "Your recent watch and home blood pressure readings averaged 148/92, which is higher than target. You are starting Amlodipine 5mg once each morning to gently lower your blood pressure, while continuing Apixaban 5mg twice daily to protect against blood clots.",
  keyTakeaways: [
    "Start Amlodipine 5mg once daily at 08:00 (with or without food).",
    "Continue Apixaban 5mg twice daily at 08:00 and 20:00 (only 6 tablets left — request NHS repeat prescription).",
    "Do NOT buy or take Ibuprofen or Naproxen for headaches — they interact with Apixaban. Use Paracetamol if needed.",
    "Book a nurse blood pressure check and routine U&Es blood test in 4 weeks.",
  ],
  followUpLetter: SAMPLE_NHS_LETTER,
  medications: SAMPLE_MEDICATIONS,
  vitalsPrompts: [
    "Measure sitting blood pressure twice daily for 7 days and sync via Health Connect.",
    "Log any morning dizziness or ankle swelling on your Wear OS watch.",
  ],
  redFlags: [
    "Call 999 immediately for chest pain, severe shortness of breath, sudden weakness/slurred speech, or heavy bleeding.",
    "Contact GP / NHS 111 if you notice worsening ankle swelling, fainting, or black stools.",
  ],
  preVisitQuestions: [
    "My home blood pressure averaged 148/92 on Peonies—what exact target should I look for after 4 weeks on Amlodipine?",
    "Do I need to fast before my upcoming U&Es and HbA1c blood test?",
    "If my morning headaches continue while avoiding Ibuprofen, what other safe options do I have?",
  ],
  publishedAt: "2026-11-30T07:20:00Z",
};
