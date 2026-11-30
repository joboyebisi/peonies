import { describe, expect, it } from "vitest";
import {
  applyOnDeviceSemanticRedactions,
  assessNonDiagnosticBoundary,
  assessRedFlags,
  assessVitalsAnomalies,
  buildConfirmedFhirBundle,
  buildDynamicClinicalExtraction,
  evaluateDoseSafety,
  extractClinicalGlossary,
  extractMedicationsFromTranscript,
  getClinicalGuidelineCitations,
  isValidNhsNumber,
  parseGs1DataMatrix,
  SAMPLE_CONSULTATION_TRANSCRIPT,
  SAMPLE_MEDICATIONS,
  SAMPLE_SYNTHETIC_NHS_NUMBER,
  SAMPLE_VITALS_SNAPSHOT,
  scrubPiiDeterministic,
  verifyPharmacyScan,
  type AdherenceLog,
  type EncounterRecord,
} from "./index.js";

describe("UK PII Firewall", () => {
  it("validates official UK NHS Modulus-11 checksums", () => {
    expect(isValidNhsNumber(SAMPLE_SYNTHETIC_NHS_NUMBER)).toBe(true);
    expect(isValidNhsNumber("9434765918")).toBe(false);
    expect(isValidNhsNumber("1111111111")).toBe(false);
    expect(isValidNhsNumber("12345")).toBe(false);
  });

  it("deterministically scrubs NHS number, DOB, UK postcode, phone, address, and patient name", () => {
    const result = scrubPiiDeterministic(SAMPLE_CONSULTATION_TRANSCRIPT, {
      patientNames: ["Adaeze Okafor"],
    });

    expect(result.safeForCloud).toBe(true);
    expect(result.residualWarnings).toHaveLength(0);
    expect(result.scrubbedText).not.toContain("943 476 5919");
    expect(result.scrubbedText).not.toContain("14/03/1976");
    expect(result.scrubbedText).not.toContain("SW1A 2AA");
    expect(result.scrubbedText).not.toContain("07700 900412");
    expect(result.scrubbedText).not.toContain("Adaeze Okafor");
    expect(result.scrubbedText).toContain("[NHS_NUMBER_1]");
    expect(result.scrubbedText).toContain("[UK_POSTCODE_1]");
  });

  it("merges stage-2 on-device Gemini Nano contextual redactions", () => {
    const stage1 = scrubPiiDeterministic("Patient visited St Thomas' cardiology with cousin Tunde.");
    const stage2 = applyOnDeviceSemanticRedactions(stage1, [
      { text: "Tunde", category: "CONTEXTUAL_PII" },
    ]);
    expect(stage2.scrubbedText).toContain("[CONTEXTUAL_PII_1]");
    expect(stage2.scrubbedText).not.toContain("Tunde");
    expect(stage2.entries.some((e) => e.stage === "on_device_llm")).toBe(true);
  });
});

describe("UK Pharmacy Verifier & GS1 DataMatrix", () => {
  const fixedNow = new Date("2026-11-30T10:00:00Z");

  it("parses GS1 DataMatrix barcodes (GTIN, expiry, batch, serial) and flags expired packs", () => {
    const expired = parseGs1DataMatrix("(01)05012345678900(17)250930(10)B9921(21)SER001", fixedNow);
    expect(expired.gtin).toBe("05012345678900");
    expect(expired.expiryIso).toBe("2025-09-30");
    expect(expired.batchLot).toBe("B9921");
    expect(expired.isExpired).toBe(true);

    const valid = parseGs1DataMatrix("01050123456789001728123110LOT77\u001D21SN88", fixedNow);
    expect(valid.isExpired).toBe(false);
    expect(valid.batchLot).toBe("LOT77");
    expect(valid.serial).toBe("SN88");
  });

  it("matches UK brand equivalents (Istin -> Amlodipine 5mg) cleanly", () => {
    const res = verifyPharmacyScan(
      {
        ocrLabelText: "ISTIN 5mg tablets (Amlodipine besilate) - Take ONE tablet daily",
        scanMode: "prescription_pickup",
      },
      SAMPLE_MEDICATIONS,
      ["Penicillin"],
      fixedNow
    );
    expect(res.verdict).toBe("MATCH");
    expect(res.severity).toBe("safe");
    expect(res.matchedMedicationId).toBe("med-amlodipine-5");
  });

  it("flags dangerous strength mismatches (10mg dispensed vs 5mg prescribed)", () => {
    const res = verifyPharmacyScan(
      {
        ocrLabelText: "Amlodipine 10mg tablets - 28 tablets",
        scanMode: "prescription_pickup",
      },
      SAMPLE_MEDICATIONS,
      [],
      fixedNow
    );
    expect(res.verdict).toBe("STRENGTH_MISMATCH");
    expect(res.severity).toBe("danger");
  });

  it("flags dangerous OTC NSAID interaction with prescribed Apixaban", () => {
    const res = verifyPharmacyScan(
      {
        ocrLabelText: "Nurofen Express 200mg liquid capsules (Ibuprofen)",
        scanMode: "otc_purchase",
      },
      SAMPLE_MEDICATIONS,
      [],
      fixedNow
    );
    expect(res.verdict).toBe("INTERACTION_WARNING");
    expect(res.severity).toBe("danger");
    expect(res.explanation).toContain("bleeding risk");
  });

  it("triggers allergy alerts for cross-class Penicillin -> Amoxicillin", () => {
    const res = verifyPharmacyScan(
      {
        ocrLabelText: "Amoxicillin 500mg capsules - 21 capsules",
        scanMode: "prescription_pickup",
      },
      SAMPLE_MEDICATIONS,
      ["Penicillin"],
      fixedNow
    );
    expect(res.verdict).toBe("ALLERGY_ALERT");
    expect(res.severity).toBe("danger");
  });

  it("blocks accidental double-dosing within cooldown window and flags repeat Rx countdown", () => {
    const recentLogs: AdherenceLog[] = [
      {
        id: "log-1",
        medId: "med-apixaban-5",
        medName: "Apixaban",
        scheduledFor: "2026-11-30T08:00:00Z",
        status: "TAKEN",
        confirmedVia: "wear_haptic",
        loggedAt: "2026-11-30T09:20:00Z",
      },
    ];
    const evalResult = evaluateDoseSafety(SAMPLE_MEDICATIONS[1], recentLogs, fixedNow);
    expect(evalResult.allowed).toBe(false);
    expect(evalResult.isDoubleDoseRisk).toBe(true);
    expect(evalResult.minutesSinceLastDose).toBe(40);
    expect(evalResult.needsRepeatPrescription).toBe(true);
  });
});

describe("NHS 999 / 111 Red-Flag Safety Interceptor", () => {
  it("escalates emergency chest pain / breathing / throat swelling to 999", () => {
    const res = assessRedFlags("I have severe chest pain and my throat is swelling up");
    expect(res.level).toBe("EMERGENCY_999");
    expect(res.callNumber).toBe("999");
  });

  it("escalates accidental double dose or fainting to NHS 111", () => {
    const res = assessRedFlags("I accidentally took two tablets of my morning medicine");
    expect(res.level).toBe("URGENT_111");
    expect(res.callNumber).toBe("111");
  });

  it("allows routine medication questions", () => {
    const res = assessRedFlags("Can I take Amlodipine with breakfast?");
    expect(res.level).toBe("NONE");
  });
});

describe("Confirmed-Only FHIR R4 Adapter", () => {
  const baseEncounter: EncounterRecord = {
    id: "enc-1",
    clinicianUid: "clinician-1",
    clinicianName: "Dr. Priya Patel",
    clinicName: "St Thomas' GP",
    status: "DRAFT",
    consent: {
      clinicianConsentAt: "2026-11-30T07:00:00Z",
      patientConsentAt: "2026-11-30T07:00:05Z",
      initiatedBy: "clinician",
      captureSource: "wear_os",
      consentVersion: "1.0",
      piiFirewallActive: true,
    },
    captureTelemetry: {
      primarySource: "wear_os",
      durationSec: 420,
      totalChunks: 210,
      droppedChunks: 0,
      watchBatteryPct: 86,
      failoverEvents: [],
      bookmarks: [],
    },
    scrubbedTranscript: "Scrubbed clinical transcript",
    redactionCounts: { NHS_NUMBER: 1 },
    attachedVitalsSnapshot: SAMPLE_VITALS_SNAPSHOT,
    soapDraft: {
      subjective: "Morning headaches and elevated home BP.",
      objective: "7-day home BP avg 148/92 mmHg, HR 74 bpm, SpO2 97%.",
      assessment: "Hypertension requiring antihypertensive initiation.",
      plan: "Start Amlodipine 5mg OD; continue Apixaban 5mg BD.",
      evidenceLinks: [],
    },
    patientSummaryDraft: "Plain summary",
    followUpLetterDraft: "Dear Patient, follow-up letter.",
    medicationsDraft: SAMPLE_MEDICATIONS,
    vitalsPromptsDraft: ["Check BP twice daily"],
    redFlagsDraft: ["Call 999 for chest pain"],
    updatedAt: "2026-11-30T07:10:00Z",
  };

  it("blocks FHIR R4 export while encounter is still DRAFT", () => {
    expect(() => buildConfirmedFhirBundle(baseEncounter)).toThrow("FHIR_GATE_BLOCKED");
  });

  it("exports valid FHIR R4 Bundle with Composition, MedicationRequests, DocumentReference, and LOINC Observations when CONFIRMED", () => {
    const bundle = buildConfirmedFhirBundle({
      ...baseEncounter,
      status: "CONFIRMED",
      confirmedAt: "2026-11-30T07:15:00Z",
    });

    expect(bundle.resourceType).toBe("Bundle");
    const resourceTypes = bundle.entry.map((e) => e.resource.resourceType);
    expect(resourceTypes).toContain("Composition");
    expect(resourceTypes).toContain("MedicationRequest");
    expect(resourceTypes).toContain("DocumentReference");
    expect(resourceTypes).toContain("Observation");
  });
});

describe("Dynamic Clinical Extractor (Zero Stubs)", () => {
  it("extracts only prescribed medications and excludes avoided drugs", () => {
    const transcript =
      "Patient reports high blood sugar and headaches. We are starting Metformin 500mg twice daily with meals. Do not take Ibuprofen because of stomach irritation. Book a 4-week HbA1c review.";
    const meds = extractMedicationsFromTranscript(transcript);
    expect(meds.map((m) => m.genericName)).toEqual(["Metformin"]);
    expect(meds[0].strengthMg).toBe(500);
    expect(meds[0].scheduleTimes).toEqual(["08:00", "20:00"]);

    const draft = buildDynamicClinicalExtraction({
      scrubbedTranscript: transcript,
      bookmarks: [],
      clinicianName: "Dr. Test",
    });
    expect(draft.title).toContain("Metformin");
    expect(draft.medicationsDraft).toHaveLength(1);
    expect(draft.soapDraft.evidenceLinks.length).toBeGreaterThan(0);
  });

  it("pairs original clinical terminology with plain-language explanations and NICE guidelines", () => {
    const letter =
      "Paroxysmal atrial fibrillation (CHA2DS2-VASc 3). Commence Apixaban 5mg BD, continue Metformin MR, arrange U&Es and avoid NSAIDs.";
    const terms = extractClinicalGlossary(letter);
    expect(terms.some((t) => t.clinicalTerm.includes("atrial fibrillation"))).toBe(true);
    expect(terms.some((t) => t.clinicalTerm.includes("Modified-release"))).toBe(true);
    expect(terms.some((t) => t.clinicalTerm.includes("U&Es"))).toBe(true);

    const refs = getClinicalGuidelineCitations(letter);
    expect(refs.some((r) => r.label.includes("NICE NG196"))).toBe(true);
    expect(refs.some((r) => r.label.includes("NHS BNF"))).toBe(true);
  });
});

describe("Non-Diagnostic Boundary & Biometric Anomaly Triage", () => {
  it("blocks new diagnosis or unprescribed dose-change requests while allowing plan questions", () => {
    const diag = assessNonDiagnosticBoundary("Can you diagnose me — do I have cancer?");
    expect(diag.blocked).toBe(true);
    expect(diag.safeBoundaryResponse).toContain("cannot diagnose");

    const rx = assessNonDiagnosticBoundary("Can I double my dose of Ramipril tonight?");
    expect(rx.blocked).toBe(true);

    const safe = assessNonDiagnosticBoundary("What does my verified plan say about Ramipril?");
    expect(safe.blocked).toBe(false);
  });

  it("escalates critical BP/SpO2 to 999 and surfaces notable resting HR/BP trends for review", () => {
    const crisis = assessVitalsAnomalies({ avgSystolicMmHg: 186, avgDiastolicMmHg: 122, minSpo2Pct: 97 });
    expect(crisis.level).toBe("EMERGENCY_999");
    expect(crisis.callNumber).toBe("999");

    const lowO2 = assessVitalsAnomalies({ minSpo2Pct: 89 });
    expect(lowO2.level).toBe("EMERGENCY_999");

    const trend = assessVitalsAnomalies(
      { avgSystolicMmHg: 146, avgDiastolicMmHg: 92, restingHeartRateBpm: 84, minSpo2Pct: 97 },
      { restingHeartRateBpm: 68 }
    );
    expect(trend.level).toBe("TREND_REVIEW");
    expect(trend.alerts.length).toBe(2);
  });
});
