import type { EncounterRecord, FhirBundle, FhirResource } from "./types.js";

/**
 * Confirmed-Only FHIR R4 Document Bundle Adapter.
 * Enforces the safety invariant that DRAFT encounters can NEVER produce a FHIR R4 bundle.
 */
export function buildConfirmedFhirBundle(encounter: EncounterRecord): FhirBundle {
  if (encounter.status === "DRAFT") {
    throw new Error(
      "FHIR_GATE_BLOCKED: Cannot generate FHIR R4 bundle while encounter status is DRAFT. Clinician confirmation is required."
    );
  }

  const timestamp = encounter.confirmedAt ?? new Date().toISOString();
  const entries: Array<{ fullUrl: string; resource: FhirResource }> = [];

  // 1. Composition (Clinical SOAP Summary)
  const compositionId = `comp-${encounter.id}`;
  entries.push({
    fullUrl: `urn:uuid:${compositionId}`,
    resource: {
      resourceType: "Composition",
      id: compositionId,
      status: "final",
      type: {
        coding: [
          {
            system: "http://loinc.org",
            code: "11488-4",
            display: "Consultation note",
          },
        ],
      },
      date: timestamp,
      author: [{ display: `${encounter.clinicianName} (${encounter.clinicName})` }],
      title: "Peonies Clinician-Confirmed Consultation Note",
      section: [
        { title: "Subjective", text: { status: "generated", div: `<div>${encounter.soapDraft.subjective}</div>` } },
        { title: "Objective", text: { status: "generated", div: `<div>${encounter.soapDraft.objective}</div>` } },
        { title: "Assessment", text: { status: "generated", div: `<div>${encounter.soapDraft.assessment}</div>` } },
        { title: "Plan", text: { status: "generated", div: `<div>${encounter.soapDraft.plan}</div>` } },
      ],
    },
  });

  // 2. MedicationRequest resources
  for (const med of encounter.medicationsDraft) {
    const medReqId = `medreq-${med.id}`;
    entries.push({
      fullUrl: `urn:uuid:${medReqId}`,
      resource: {
        resourceType: "MedicationRequest",
        id: medReqId,
        status: "active",
        intent: "order",
        medicationCodeableConcept: {
          text: `${med.genericName} ${med.strengthMg}${med.strengthUnit} ${med.form}`,
        },
        authoredOn: timestamp,
        dosageInstruction: [
          {
            text: med.dosageInstructions,
            timing: {
              repeat: {
                timeOfDay: med.scheduleTimes.map((t) => `${t}:00`),
              },
            },
          },
        ],
        dispenseRequest: {
          quantity: {
            value: med.packQuantity,
            unit: med.form,
          },
        },
      },
    });
  }

  // 3. DocumentReference (Patient Follow-Up Letter)
  const docRefId = `docref-${encounter.id}`;
  entries.push({
    fullUrl: `urn:uuid:${docRefId}`,
    resource: {
      resourceType: "DocumentReference",
      id: docRefId,
      status: "current",
      type: {
        coding: [
          {
            system: "http://loinc.org",
            code: "34109-9",
            display: "Patient discharge / follow-up letter",
          },
        ],
      },
      date: timestamp,
      description: "Clinician-confirmed NHS follow-up letter (PII-scrubbed copy)",
      content: [
        {
          attachment: {
            contentType: "text/plain",
            title: "NHS Follow-Up Letter",
            data: toBase64Utf8(encounter.followUpLetterDraft),
          },
        },
      ],
    },
  });

  // 4. LOINC-coded Observation resources from Opt-In Wearable Vitals Snapshot
  const vitals = encounter.attachedVitalsSnapshot;
  if (vitals) {
    const m = vitals.metrics;
    if (m.avgHeartRateBpm !== undefined) {
      entries.push(
        makeObservation(`obs-hr-${vitals.id}`, "8867-4", "Heart rate", m.avgHeartRateBpm, "/min", vitals.periodEnd)
      );
    }
    if (m.minSpo2Pct !== undefined) {
      entries.push(
        makeObservation(`obs-spo2-${vitals.id}`, "2708-6", "Oxygen saturation in Arterial blood", m.minSpo2Pct, "%", vitals.periodEnd)
      );
    }
    if (m.avgSystolicMmHg !== undefined && m.avgDiastolicMmHg !== undefined) {
      const bpId = `obs-bp-${vitals.id}`;
      entries.push({
        fullUrl: `urn:uuid:${bpId}`,
        resource: {
          resourceType: "Observation",
          id: bpId,
          status: "final",
          code: {
            coding: [
              { system: "http://loinc.org", code: "85354-9", display: "Blood pressure panel" },
            ],
          },
          effectiveDateTime: vitals.periodEnd,
          component: [
            {
              code: { coding: [{ system: "http://loinc.org", code: "8480-6", display: "Systolic blood pressure" }] },
              valueQuantity: { value: m.avgSystolicMmHg, unit: "mmHg" },
            },
            {
              code: { coding: [{ system: "http://loinc.org", code: "8462-4", display: "Diastolic blood pressure" }] },
              valueQuantity: { value: m.avgDiastolicMmHg, unit: "mmHg" },
            },
          ],
        },
      });
    }
    if (m.avgBloodGlucoseMmolL !== undefined) {
      entries.push(
        makeObservation(`obs-glu-${vitals.id}`, "14749-6", "Glucose [Moles/volume] in Serum or Plasma", m.avgBloodGlucoseMmolL, "mmol/L", vitals.periodEnd)
      );
    }
  }

  return {
    resourceType: "Bundle",
    id: `bundle-${encounter.id}`,
    type: "document",
    timestamp,
    meta: {
      profile: ["https://fhir.hl7.org.uk/StructureDefinition/UKCore-Bundle"],
      tag: [
        {
          system: "https://peonies.health/verification",
          code: "CLINICIAN_CONFIRMED",
          display: "Clinician Confirmed Care Package",
        },
      ],
    },
    entry: entries,
  };
}

function makeObservation(
  id: string,
  loincCode: string,
  display: string,
  value: number,
  unit: string,
  effectiveDateTime: string
): { fullUrl: string; resource: FhirResource } {
  return {
    fullUrl: `urn:uuid:${id}`,
    resource: {
      resourceType: "Observation",
      id,
      status: "final",
      code: {
        coding: [{ system: "http://loinc.org", code: loincCode, display }],
      },
      effectiveDateTime,
      valueQuantity: { value, unit },
    },
  };
}

function toBase64Utf8(str: string): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(str, "utf-8").toString("base64");
  }
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}
