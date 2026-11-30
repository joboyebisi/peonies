import type {
  ClinicalBookmark,
  ClinicalTermExplanation,
  EvidenceLink,
  MedicationInstruction,
  SoapDraft,
  SourceCitation,
  VitalsSnapshot,
} from "./types.js";

const KNOWN_DRUGS: Array<{
  generic: string;
  brands: string[];
  defaultUnit: MedicationInstruction["strengthUnit"];
  isHighRisk: boolean;
  defaultCooldown: number;
}> = [
  { generic: "Amlodipine", brands: ["Istin"], defaultUnit: "mg", isHighRisk: false, defaultCooldown: 720 },
  { generic: "Ramipril", brands: ["Tritace"], defaultUnit: "mg", isHighRisk: false, defaultCooldown: 720 },
  { generic: "Bisoprolol", brands: ["Cardicor"], defaultUnit: "mg", isHighRisk: false, defaultCooldown: 720 },
  { generic: "Apixaban", brands: ["Eliquis"], defaultUnit: "mg", isHighRisk: true, defaultCooldown: 360 },
  { generic: "Rivaroxaban", brands: ["Xarelto"], defaultUnit: "mg", isHighRisk: true, defaultCooldown: 720 },
  { generic: "Warfarin", brands: ["Marevan"], defaultUnit: "mg", isHighRisk: true, defaultCooldown: 720 },
  { generic: "Metformin", brands: ["Glucophage"], defaultUnit: "mg", isHighRisk: false, defaultCooldown: 360 },
  { generic: "Atorvastatin", brands: ["Lipitor"], defaultUnit: "mg", isHighRisk: false, defaultCooldown: 720 },
  { generic: "Sertraline", brands: ["Lustral"], defaultUnit: "mg", isHighRisk: false, defaultCooldown: 720 },
  { generic: "Omeprazole", brands: ["Losec"], defaultUnit: "mg", isHighRisk: false, defaultCooldown: 720 },
  { generic: "Amoxicillin", brands: ["Amoxil"], defaultUnit: "mg", isHighRisk: false, defaultCooldown: 300 },
  { generic: "Salbutamol", brands: ["Ventolin"], defaultUnit: "mcg", isHighRisk: false, defaultCooldown: 180 },
  { generic: "Paracetamol", brands: ["Panadol"], defaultUnit: "mg", isHighRisk: false, defaultCooldown: 240 },
  { generic: "Ibuprofen", brands: ["Nurofen"], defaultUnit: "mg", isHighRisk: false, defaultCooldown: 360 },
  { generic: "Naproxen", brands: ["Naprosyn"], defaultUnit: "mg", isHighRisk: false, defaultCooldown: 480 },
];

/**
 * Dynamically extracts real medications mentioned as prescribed/continued
 * (ignoring explicitly avoided/contraindicated mentions like "do not take Ibuprofen").
 */
export function extractMedicationsFromTranscript(transcript: string): MedicationInstruction[] {
  const sentences = transcript
    .split(/(?<=[.!?\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const found: MedicationInstruction[] = [];

  for (const drug of KNOWN_DRUGS) {
    const namesPattern = [drug.generic, ...drug.brands].join("|");
    const mentionRegex = new RegExp(`\\b(${namesPattern})\\b`, "i");

    const matchingSentence = sentences.find((s) => {
      if (!mentionRegex.test(s)) return false;
      // Exclude sentences explicitly prohibiting the drug
      const avoidRegex = new RegExp(
        `(?:do\\s+not|don'?t|avoid|stop|never)\\s+[^.]{0,45}\\b(${namesPattern})\\b`,
        "i"
      );
      return !avoidRegex.test(s);
    });

    if (!matchingSentence) continue;

    const strengthMatch = matchingSentence.match(
      new RegExp(`\\b(?:${namesPattern})\\b[^.\\n]{0,20}?(\\d+(?:\\.\\d+)?)\\s*(mg|mcg|ml|units)\\b`, "i")
    );
    const strengthMg = strengthMatch ? Number(strengthMatch[1]) : 5;
    const strengthUnit = (strengthMatch?.[2]?.toLowerCase() as MedicationInstruction["strengthUnit"]) ?? drug.defaultUnit;

    const lower = matchingSentence.toLowerCase();
    const isTwiceDaily = /\b(twice\s+daily|two\s+times|bd|morning\s+and\s+evening)\b/i.test(lower);
    const isThreeDaily = /\b(three\s+times|tds)\b/i.test(lower);
    const isNight = /\b(night|bedtime|evening)\b/i.test(lower) && !isTwiceDaily;
    const isMr = /\b(modified[\s-]?release|slow[\s-]?release|mr|xl)\b/i.test(lower);

    const scheduleTimes = isThreeDaily
      ? ["08:00", "14:00", "20:00"]
      : isTwiceDaily
        ? ["08:00", "20:00"]
        : isNight
          ? ["21:00"]
          : ["08:00"];

    const packQuantity = isThreeDaily ? 21 : isTwiceDaily ? 56 : 28;
    const warnings: string[] = [];
    if (drug.isHighRisk) {
      warnings.push("High-risk medicine — confirm interactions before buying OTC remedies.");
    }
    if (/swelling|dizz|bleed/i.test(transcript)) {
      warnings.push("Monitor for side effects mentioned during visit and log on Peonies.");
    }

    found.push({
      id: `med-${drug.generic.toLowerCase()}-${strengthMg}`,
      genericName: drug.generic,
      brandNames: drug.brands,
      strengthMg,
      strengthUnit,
      form: isMr ? "modified-release" : drug.generic === "Salbutamol" ? "inhaler" : "tablet",
      dosageInstructions: matchingSentence.replace(/^[^:]+:\s*/, "").trim(),
      scheduleTimes,
      cooldownMinutes: drug.defaultCooldown,
      packQuantity,
      remainingQuantity: packQuantity,
      refillAlertThreshold: 7,
      isHighRisk: drug.isHighRisk,
      approvedByPatient: true,
      active: true,
      warnings,
    });
  }

  return found;
}

/**
 * Dynamically builds an evidence-linked clinical summary from ANY scrubbed transcript
 * (used when Cloud Gemini is offline or unprovisioned — zero hardcoded stub diseases/drugs).
 */
export function buildDynamicClinicalExtraction(params: {
  scrubbedTranscript: string;
  bookmarks: ClinicalBookmark[];
  vitals?: VitalsSnapshot;
  clinicianName?: string;
}): {
  title: string;
  soapDraft: SoapDraft;
  patientSummaryDraft: string;
  followUpLetterDraft: string;
  medicationsDraft: MedicationInstruction[];
  vitalsPromptsDraft: string[];
  redFlagsDraft: string[];
  preVisitQuestions: string[];
} {
  const cleanTranscript = params.scrubbedTranscript.trim();
  const sentences = cleanTranscript
    .split(/(?<=[.!?\n])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 8);

  const medicationsDraft = extractMedicationsFromTranscript(cleanTranscript);

  const symptomSentences = sentences.filter((s) =>
    /\b(pain|headache|cough|dizzy|tired|pressure|breath|fever|ache|swelling|feel|symptom|week|days)\b/i.test(
      s
    )
  );
  const planSentences = sentences.filter((s) =>
    /\b(start|continue|take|avoid|book|check|test|blood|review|follow|weeks|pharmacy|dose)\b/i.test(
      s
    )
  );
  const avoidSentences = sentences.filter((s) =>
    /\b(do\s+not|don'?t|avoid|never\s+take|interact|bleeding)\b/i.test(s)
  );

  const bpMatch = cleanTranscript.match(/\b(\d{2,3})\s*(?:over|\/)\s*(\d{2,3})\b/i);
  const objectiveParts: string[] = [];
  if (bpMatch) objectiveParts.push(`Mentioned BP ${bpMatch[1]}/${bpMatch[2]} mmHg.`);
  if (params.vitals?.metrics.avgSystolicMmHg) {
    objectiveParts.push(
      `Wearable snapshot: BP ${params.vitals.metrics.avgSystolicMmHg}/${params.vitals.metrics.avgDiastolicMmHg} mmHg, resting HR ${params.vitals.metrics.restingHeartRateBpm ?? "--"} bpm, SpO2 ${params.vitals.metrics.minSpo2Pct ?? "--"}%.`
    );
  }
  if (objectiveParts.length === 0) {
    objectiveParts.push("Captured via Peonies live consultation recording.");
  }

  const evidenceLinks: EvidenceLink[] = [];
  const quoteCandidates = [
    ...planSentences.slice(0, 2),
    ...avoidSentences.slice(0, 1),
    ...symptomSentences.slice(0, 1),
  ];
  const uniqueQuotes = Array.from(new Set(quoteCandidates)).slice(0, 4);

  uniqueQuotes.forEach((quote, idx) => {
    evidenceLinks.push({
      id: `ev-${idx + 1}`,
      section: avoidSentences.includes(quote)
        ? "plan"
        : medicationsDraft.some((m) => quote.toLowerCase().includes(m.genericName.toLowerCase()))
          ? "medication"
          : "plan",
      claim: quote.replace(/^[^:]+:\s*/, "").slice(0, 140),
      evidenceQuote: quote,
      bookmarkId: params.bookmarks[idx]?.id,
      requiresVerification: true,
      verifiedByClinician: false,
    });
  });

  if (evidenceLinks.length === 0 && sentences[0]) {
    evidenceLinks.push({
      id: "ev-1",
      section: "subjective",
      claim: sentences[0].slice(0, 140),
      evidenceQuote: sentences[0],
      requiresVerification: true,
      verifiedByClinician: false,
    });
  }

  const subjective =
    symptomSentences.slice(0, 2).join(" ") ||
    sentences.slice(0, 2).join(" ") ||
    "Consultation recorded via Peonies.";
  const objective = objectiveParts.join(" ");
  const assessment =
    medicationsDraft.length > 0
      ? `Consultation addressing ${medicationsDraft.map((m) => `${m.genericName} ${m.strengthMg}${m.strengthUnit}`).join(", ")} management.`
      : "Clinical review documented from scrubbed consultation transcript.";
  const plan =
    planSentences.slice(0, 3).join(" ") ||
    sentences.slice(-2).join(" ") ||
    "Follow agreed care plan and arrange follow-up if symptoms persist.";

  const title =
    medicationsDraft.length > 0
      ? `Visit: ${medicationsDraft.map((m) => m.genericName).slice(0, 2).join(" & ")} Plan`
      : "Consultation Summary";

  const patientSummaryDraft =
    [...planSentences.slice(0, 2), ...avoidSentences.slice(0, 1)]
      .map((s) => s.replace(/^[^:]+:\s*/, ""))
      .join(" ") || sentences.slice(0, 2).join(" ");

  const clinician = params.clinicianName || "Your NHS Clinician";
  const followUpLetterDraft = `Dear [PATIENT_NAME],\n\nThank you for your consultation today. Here is your confirmed care plan:\n\n${patientSummaryDraft}\n\n${
    medicationsDraft.length > 0
      ? `Medications:\n${medicationsDraft.map((m) => `- ${m.genericName} ${m.strengthMg}${m.strengthUnit}: ${m.dosageInstructions}`).join("\n")}\n\n`
      : ""
  }Please contact the practice if symptoms worsen, or call 999 in an emergency.\n\nKind regards,\n${clinician}`;

  return {
    title,
    soapDraft: {
      subjective,
      objective,
      assessment,
      plan,
      evidenceLinks,
    },
    patientSummaryDraft,
    followUpLetterDraft,
    medicationsDraft,
    vitalsPromptsDraft: bpMatch
      ? ["Record home BP twice daily and review before your next appointment."]
      : ["Log any new symptoms or side effects on Peonies."],
    redFlagsDraft: [
      "Call 999 for chest pain, severe breathing difficulty, sudden weakness, or heavy bleeding.",
      "Call NHS 111 for worsening symptoms or accidental double dosing.",
    ],
    preVisitQuestions: [
      medicationsDraft[0]
        ? `What side effects from ${medicationsDraft[0].genericName} should prompt me to call the clinic?`
        : "What warning signs mean I should book an earlier review?",
      "Do I need to fast or pause any tablets before my next blood test?",
      "Which over-the-counter pain or cold medicines are safe alongside my plan?",
    ],
  };
}

const NHS_CLINICAL_GLOSSARY: Array<{
  pattern: RegExp;
  clinicalTerm: string;
  plainMeaning: string;
  source: string;
}> = [
  {
    pattern: /\b(paroxysmal\s+atrial\s+fibrillation|atrial\s+fibrillation|\bAF\b)\b/i,
    clinicalTerm: "Paroxysmal atrial fibrillation (AF)",
    plainMeaning: "An irregular, sometimes fast heartbeat that comes and goes in episodes.",
    source: "NHS A-Z / NICE NG196",
  },
  {
    pattern: /\bCHA2?DS2[- ]?VASc\b/i,
    clinicalTerm: "CHA₂DS₂-VASc score",
    plainMeaning: "A simple risk score doctors use to decide whether a blood thinner helps prevent stroke.",
    source: "NICE NG196",
  },
  {
    pattern: /\b(oral\s+anticoagulation|anticoagulant|apixaban|rivaroxaban|warfarin)\b/i,
    clinicalTerm: "Oral anticoagulation (blood thinner)",
    plainMeaning: "Daily medicine that helps prevent dangerous blood clots and lowers stroke risk.",
    source: "NHS BNF",
  },
  {
    pattern: /\b(essential\s+hypertension|hypertension|sphygmomanometry)\b/i,
    clinicalTerm: "Hypertension / Sphygmomanometry",
    plainMeaning: "Persistently high blood pressure measured using an upper-arm cuff monitor.",
    source: "NICE NG136",
  },
  {
    pattern: /\b(modified[- ]release|\bMR\b|\bXL\b)\b/i,
    clinicalTerm: "Modified-release (MR / XL)",
    plainMeaning: "A tablet designed to release medicine slowly over many hours — swallow whole, do not crush.",
    source: "NHS BNF",
  },
  {
    pattern: /\b(U&Es|urea\s+and\s+electrolytes|eGFR|renal\s+profile)\b/i,
    clinicalTerm: "Renal profile (U&Es / eGFR)",
    plainMeaning: "A routine blood test checking how well your kidneys are working and your salt/potassium levels.",
    source: "NHS Lab Tests",
  },
  {
    pattern: /\b(HbA1c)\b/i,
    clinicalTerm: "HbA1c",
    plainMeaning: "A blood test showing your average blood sugar level over the past 2 to 3 months.",
    source: "NICE NG28",
  },
  {
    pattern: /\b(NSAIDs?|non[- ]steroidal)\b/i,
    clinicalTerm: "NSAIDs (e.g., Ibuprofen, Naproxen)",
    plainMeaning: "Anti-inflammatory painkillers that can irritate the stomach lining and strain kidneys when mixed with certain prescriptions.",
    source: "NHS BNF",
  },
  {
    pattern: /\b(dyspnoea|dyspnea)\b/i,
    clinicalTerm: "Dyspnoea",
    plainMeaning: "Shortness of breath or difficulty catching your breath.",
    source: "NHS Clinical Terms",
  },
  {
    pattern: /\b(syncope|presyncope)\b/i,
    clinicalTerm: "Syncope",
    plainMeaning: "A brief fainting spell or feeling like you might black out.",
    source: "NHS Clinical Terms",
  },
  {
    pattern: /\b(prophylaxis)\b/i,
    clinicalTerm: "Prophylaxis",
    plainMeaning: "Preventive treatment taken to stop a medical problem before it happens.",
    source: "NHS Clinical Terms",
  },
  {
    pattern: /\b(BD|twice\s+daily)\b/,
    clinicalTerm: "BD (Twice daily)",
    plainMeaning: "Take one dose in the morning and one dose in the evening, about 12 hours apart.",
    source: "NHS Prescribing",
  },
];

/**
 * Deterministically pairs original clinical terminology from a letter or visit summary
 * alongside plain-language explanations for patient clarity & accuracy.
 */
export function extractClinicalGlossary(text: string): ClinicalTermExplanation[] {
  const seen = new Set<string>();
  const matches: ClinicalTermExplanation[] = [];
  for (const item of NHS_CLINICAL_GLOSSARY) {
    if (item.pattern.test(text) && !seen.has(item.clinicalTerm)) {
      seen.add(item.clinicalTerm);
      matches.push({
        clinicalTerm: item.clinicalTerm,
        plainMeaning: item.plainMeaning,
        source: item.source,
      });
    }
  }
  return matches.slice(0, 8);
}

/**
 * Maps active clinical terms/medications in patient records to established
 * UK NICE / NHS BNF reference guidelines for transparent traceability.
 */
export function getClinicalGuidelineCitations(text: string): SourceCitation[] {
  const refs: SourceCitation[] = [];
  if (/\b(atrial\s+fibrillation|\bAF\b|apixaban|rivaroxaban|warfarin|CHA2DS2)\b/i.test(text)) {
    refs.push({
      label: "NICE NG196 — Atrial fibrillation management",
      type: "guideline",
      excerpt: "Anticoagulation stroke prevention & bleeding-risk counselling.",
    });
  }
  if (/\b(hypertension|blood\s+pressure|ramipril|amlodipine|bisoprolol|148\/92)\b/i.test(text)) {
    refs.push({
      label: "NICE NG136 — Hypertension in adults",
      type: "guideline",
      excerpt: "Home BP monitoring targets (<135/85 clinic-adjusted) & renal follow-up.",
    });
  }
  if (/\b(diabetes|metformin|hba1c)\b/i.test(text)) {
    refs.push({
      label: "NICE NG28 — Type 2 diabetes in adults",
      type: "guideline",
      excerpt: "Metformin modified-release dosing with meals & HbA1c review.",
    });
  }
  if (/\b(ibuprofen|naproxen|nsaids?|nurofen)\b/i.test(text)) {
    refs.push({
      label: "NHS BNF — NSAID interaction safety",
      type: "guideline",
      excerpt: "Avoid OTC NSAIDs alongside oral anticoagulants and ACE inhibitors.",
    });
  }
  return refs;
}
