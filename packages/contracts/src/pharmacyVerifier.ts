import type {
  AdherenceLog,
  DoseSafetyEvaluation,
  Gs1ParsedData,
  MedicationInstruction,
  PharmacyScanInput,
  PharmacyScanResult,
} from "./types.js";

interface DrugKnowledgeEntry {
  generic: string;
  brands: string[];
  drugClass: string;
  activeIngredients: string[];
  allergyGroups: string[];
}

const UK_DRUG_CATALOG: DrugKnowledgeEntry[] = [
  {
    generic: "amlodipine",
    brands: ["istin", "amlostin"],
    drugClass: "calcium_channel_blocker",
    activeIngredients: ["amlodipine"],
    allergyGroups: ["dihydropyridine"],
  },
  {
    generic: "ramipril",
    brands: ["tritace"],
    drugClass: "ace_inhibitor",
    activeIngredients: ["ramipril"],
    allergyGroups: ["ace_inhibitor"],
  },
  {
    generic: "bisoprolol",
    brands: ["cardicor", "emcor"],
    drugClass: "beta_blocker",
    activeIngredients: ["bisoprolol"],
    allergyGroups: ["beta_blocker"],
  },
  {
    generic: "apixaban",
    brands: ["eliquis"],
    drugClass: "anticoagulant",
    activeIngredients: ["apixaban"],
    allergyGroups: ["doac"],
  },
  {
    generic: "rivaroxaban",
    brands: ["xarelto"],
    drugClass: "anticoagulant",
    activeIngredients: ["rivaroxaban"],
    allergyGroups: ["doac"],
  },
  {
    generic: "warfarin",
    brands: ["marevan"],
    drugClass: "anticoagulant",
    activeIngredients: ["warfarin"],
    allergyGroups: ["warfarin"],
  },
  {
    generic: "metformin",
    brands: ["glucophage", "sukkartо", "sukkarto"],
    drugClass: "biguanide",
    activeIngredients: ["metformin"],
    allergyGroups: ["metformin"],
  },
  {
    generic: "atorvastatin",
    brands: ["lipitor"],
    drugClass: "statin",
    activeIngredients: ["atorvastatin"],
    allergyGroups: ["statin"],
  },
  {
    generic: "sertraline",
    brands: ["lustral"],
    drugClass: "ssri",
    activeIngredients: ["sertraline"],
    allergyGroups: ["ssri"],
  },
  {
    generic: "omeprazole",
    brands: ["losec"],
    drugClass: "ppi",
    activeIngredients: ["omeprazole"],
    allergyGroups: ["ppi"],
  },
  {
    generic: "amoxicillin",
    brands: ["amoxil"],
    drugClass: "penicillin_antibiotic",
    activeIngredients: ["amoxicillin"],
    allergyGroups: ["penicillin", "amoxicillin", "beta-lactam"],
  },
  {
    generic: "ibuprofen",
    brands: ["nurofen", "cuprofen", "brufen", "advil"],
    drugClass: "nsaid",
    activeIngredients: ["ibuprofen"],
    allergyGroups: ["nsaid", "ibuprofen", "aspirin"],
  },
  {
    generic: "naproxen",
    brands: ["naprosyn", "feminax ultra"],
    drugClass: "nsaid",
    activeIngredients: ["naproxen"],
    allergyGroups: ["nsaid", "naproxen", "aspirin"],
  },
  {
    generic: "paracetamol",
    brands: ["panadol", "calpol", "lemsip", "night nurse", "co-codamol"],
    drugClass: "analgesic",
    activeIngredients: ["paracetamol"],
    allergyGroups: ["paracetamol"],
  },
  {
    generic: "st john's wort",
    brands: ["hypericum", "kira", "kalms st john"],
    drugClass: "herbal_inducer",
    activeIngredients: ["hypericum perforatum"],
    allergyGroups: ["st john's wort"],
  },
];

interface InteractionRule {
  scannedClass: string;
  activeClass: string;
  severity: "caution" | "danger";
  reason: string;
}

const INTERACTION_RULES: InteractionRule[] = [
  {
    scannedClass: "nsaid",
    activeClass: "anticoagulant",
    severity: "danger",
    reason:
      "NSAIDs like Ibuprofen/Naproxen significantly increase stomach and internal bleeding risk when combined with blood thinners (Apixaban/Rivaroxaban/Warfarin).",
  },
  {
    scannedClass: "nsaid",
    activeClass: "ace_inhibitor",
    severity: "caution",
    reason:
      "NSAIDs can reduce the blood-pressure lowering effect of ACE inhibitors (like Ramipril) and place extra strain on the kidneys.",
  },
  {
    scannedClass: "nsaid",
    activeClass: "ssri",
    severity: "caution",
    reason:
      "Combining NSAIDs with SSRIs (like Sertraline) increases the risk of gastrointestinal bleeding.",
  },
  {
    scannedClass: "herbal_inducer",
    activeClass: "ssri",
    severity: "danger",
    reason:
      "St John's Wort interacts dangerously with SSRIs (risk of serotonin syndrome).",
  },
  {
    scannedClass: "herbal_inducer",
    activeClass: "anticoagulant",
    severity: "danger",
    reason:
      "St John's Wort reduces blood thinner effectiveness, increasing clot/stroke risk.",
  },
];

/**
 * Parses a GS1 DataMatrix (2D) barcode string into GTIN, Expiry Date, Batch/Lot, and Serial.
 * Supports both parenthesized human-readable format `(01)...(17)...(10)...` and FNC1 (`\u001D`) raw scans.
 */
export function parseGs1DataMatrix(raw: string, now: Date = new Date()): Gs1ParsedData {
  const cleaned = raw.trim();
  let gtin: string | undefined;
  let expiryRaw: string | undefined;
  let batchLot: string | undefined;
  let serial: string | undefined;

  if (cleaned.includes("(01)")) {
    gtin = cleaned.match(/\(01\)(\d{14})/)?.[1];
    expiryRaw = cleaned.match(/\(17\)(\d{6})/)?.[1];
    batchLot = cleaned.match(/\(10\)([^\(\u001D]+)/)?.[1];
    serial = cleaned.match(/\(21\)([^\(\u001D]+)/)?.[1];
  } else {
    // Raw GS1 stream: 01 + 14-digit GTIN, optional 17 + 6-digit YYMMDD, optional 10/21 separated by GS (\u001D)
    const stripped = cleaned.replace(/^\]d2/i, "");
    let idx = 0;
    while (idx < stripped.length) {
      if (stripped[idx] === "\u001D") {
        idx++;
        continue;
      }
      const ai = stripped.slice(idx, idx + 2);
      if (ai === "01" && idx + 16 <= stripped.length) {
        gtin = stripped.slice(idx + 2, idx + 16);
        idx += 16;
      } else if (ai === "17" && idx + 8 <= stripped.length) {
        expiryRaw = stripped.slice(idx + 2, idx + 8);
        idx += 8;
      } else if (ai === "10" || ai === "21") {
        const nextGs = stripped.indexOf("\u001D", idx + 2);
        const end = nextGs === -1 ? stripped.length : nextGs;
        const val = stripped.slice(idx + 2, end);
        if (ai === "10") batchLot = val;
        if (ai === "21") serial = val;
        idx = end + 1;
      } else {
        break;
      }
    }
  }

  let expiryIso: string | undefined;
  let isExpired = false;
  let daysUntilExpiry: number | undefined;

  if (expiryRaw && /^\d{6}$/.test(expiryRaw)) {
    const yy = Number(expiryRaw.slice(0, 2));
    const mm = Number(expiryRaw.slice(2, 4));
    const dd = Number(expiryRaw.slice(4, 6));
    const year = 2000 + yy;
    // GS1 allows day "00" meaning last day of that month
    const expiryDate =
      dd === 0
        ? new Date(Date.UTC(year, mm, 0, 23, 59, 59))
        : new Date(Date.UTC(year, mm - 1, dd, 23, 59, 59));
    expiryIso = expiryDate.toISOString().slice(0, 10);
    const diffMs = expiryDate.getTime() - now.getTime();
    daysUntilExpiry = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    isExpired = diffMs < 0;
  }

  return {
    raw: cleaned,
    gtin,
    expiryIso,
    batchLot,
    serial,
    isExpired,
    daysUntilExpiry,
  };
}

function resolveDrugFromText(text: string): {
  entry?: DrugKnowledgeEntry;
  matchedBrand?: string;
} {
  const lower = text.toLowerCase();
  for (const entry of UK_DRUG_CATALOG) {
    if (lower.includes(entry.generic)) {
      const matchedBrand = entry.brands.find((b) => lower.includes(b));
      return { entry, matchedBrand };
    }
    const matchedBrand = entry.brands.find((b) => lower.includes(b));
    if (matchedBrand) {
      return { entry, matchedBrand };
    }
  }
  return {};
}

function extractStrengthMg(text: string): number | undefined {
  const match = text.match(/(\d+(?:\.\d+)?)\s*(mg|mcg)\b/i);
  if (!match) return undefined;
  const val = Number(match[1]);
  const unit = match[2].toLowerCase();
  return unit === "mcg" ? val / 1000 : val;
}

function detectModifiedRelease(text: string): boolean {
  return /\b(modified[\s-]?release|prolonged[\s-]?release|slow[\s-]?release|MR|XL|SR|CR)\b/i.test(
    text
  );
}

/**
 * Dual-Modal UK Pharmacy Medicine & OTC Safety Verifier.
 * Combines GS1 DataMatrix barcode data (when present) with OCR box/dispensing sticker parsing.
 */
export function verifyPharmacyScan(
  input: PharmacyScanInput,
  activeMedications: MedicationInstruction[],
  patientAllergies: string[] = [],
  now: Date = new Date()
): PharmacyScanResult {
  const checkedAt = now.toISOString();
  const gs1 = input.barcodeRaw ? parseGs1DataMatrix(input.barcodeRaw, now) : undefined;
  const { entry: scannedDrug, matchedBrand } = resolveDrugFromText(input.ocrLabelText);
  const detectedStrengthMg = extractStrengthMg(input.ocrLabelText);
  const isScannedMr = detectModifiedRelease(input.ocrLabelText);
  const warnings: string[] = [];

  // 1. Check Expiry from GS1 DataMatrix
  if (gs1?.isExpired) {
    return {
      verdict: "EXPIRED",
      severity: "danger",
      detectedGenericName: scannedDrug?.generic,
      detectedBrandName: matchedBrand,
      detectedStrengthMg,
      gs1,
      headline: "EXPIRED MEDICINE PACK — DO NOT USE",
      explanation: `The GS1 barcode shows this pack expired on ${gs1.expiryIso} (Batch ${gs1.batchLot ?? "unknown"}). Return it to the pharmacist immediately.`,
      pharmacistQuestion:
        "Peonies scanned the barcode on this pack and shows it is past its expiry date—could you check the batch and swap it?",
      warnings: [`Expired on ${gs1.expiryIso}`],
      checkedAt,
    };
  }

  if (gs1?.daysUntilExpiry !== undefined && gs1.daysUntilExpiry <= 30) {
    warnings.push(`Pack expires soon (${gs1.expiryIso} — ${gs1.daysUntilExpiry} days left).`);
  }

  if (!scannedDrug) {
    return {
      verdict: "UNRECOGNIZED",
      severity: "caution",
      detectedStrengthMg,
      gs1,
      headline: "Could not verify medicine automatically",
      explanation:
        "No matching active ingredient was recognized from the label text. Hold the front of the box and pharmacy sticker clearly in frame or verify directly with the pharmacist.",
      pharmacistQuestion:
        "Could you confirm the active ingredient and strength on this box match my prescription?",
      warnings,
      checkedAt,
    };
  }

  // 2. Check Allergies (including class cross-sensitivity e.g. Penicillin -> Amoxicillin)
  const lowerAllergies = patientAllergies.map((a) => a.toLowerCase());
  const matchedAllergy = scannedDrug.allergyGroups.find((group) =>
    lowerAllergies.some((a) => a.includes(group) || group.includes(a))
  );
  if (matchedAllergy) {
    return {
      verdict: "ALLERGY_ALERT",
      severity: "danger",
      detectedGenericName: scannedDrug.generic,
      detectedBrandName: matchedBrand,
      detectedStrengthMg,
      gs1,
      headline: `ALLERGY ALERT: Contains ${scannedDrug.generic.toUpperCase()}`,
      explanation: `Your Peonies profile records an allergy to "${matchedAllergy}". ${scannedDrug.generic} belongs to this allergy group—DO NOT take this medicine.`,
      pharmacistQuestion: `I have a recorded ${matchedAllergy} allergy—this pack contains ${scannedDrug.generic}. Can we contact my GP for a safe alternative?`,
      warnings: [...warnings, `Recorded allergy conflict: ${matchedAllergy}`],
      checkedAt,
    };
  }

  // 3. Check Prescription Match against Active Medications
  const prescribedMatch = activeMedications.find(
    (m) =>
      m.active &&
      (m.genericName.toLowerCase() === scannedDrug.generic ||
        m.brandNames.some((b) => b.toLowerCase() === matchedBrand))
  );

  if (prescribedMatch) {
    // Check strength mismatch (critical dispensing safety check)
    if (
      detectedStrengthMg !== undefined &&
      Math.abs(detectedStrengthMg - prescribedMatch.strengthMg) > 0.001
    ) {
      return {
        verdict: "STRENGTH_MISMATCH",
        severity: "danger",
        detectedGenericName: scannedDrug.generic,
        detectedBrandName: matchedBrand,
        detectedStrengthMg,
        matchedMedicationId: prescribedMatch.id,
        gs1,
        headline: `STRENGTH MISMATCH: Box says ${detectedStrengthMg}mg, prescribed ${prescribedMatch.strengthMg}${prescribedMatch.strengthUnit}`,
        explanation: `Your clinician-verified Care Card specifies ${prescribedMatch.genericName} ${prescribedMatch.strengthMg}${prescribedMatch.strengthUnit}, but this pack reads ${detectedStrengthMg}mg. Stop and verify with the pharmacist before paying or taking.`,
        pharmacistQuestion: `My care plan lists ${prescribedMatch.genericName} ${prescribedMatch.strengthMg}${prescribedMatch.strengthUnit}, but this box says ${detectedStrengthMg}mg—was my dose changed or is this the wrong strength?`,
        warnings: [...warnings, "Strength does not match active care card"],
        checkedAt,
      };
    }

    // Check Modified-Release vs Standard formulation mismatch
    const prescribedIsMr = prescribedMatch.form === "modified-release";
    if (prescribedIsMr !== isScannedMr) {
      return {
        verdict: "FORM_MISMATCH",
        severity: "danger",
        detectedGenericName: scannedDrug.generic,
        detectedBrandName: matchedBrand,
        detectedStrengthMg,
        detectedForm: isScannedMr ? "modified-release" : "standard-release",
        matchedMedicationId: prescribedMatch.id,
        gs1,
        headline: `FORMULATION MISMATCH (${isScannedMr ? "Modified-Release" : "Standard"} pack)`,
        explanation: `Your Care Card prescribes ${prescribedMatch.form}, whereas this pack appears to be ${isScannedMr ? "Modified-Release (MR/XL)" : "standard immediate-release"}. These release medicine differently and should not be swapped without pharmacist sign-off.`,
        pharmacistQuestion: `My prescription is for ${prescribedMatch.form} ${prescribedMatch.genericName}—can you verify this formulation is interchangeable?`,
        warnings: [...warnings, "Formulation release-type mismatch"],
        checkedAt,
      };
    }

    // If user is buying OTC and already prescribed same active ingredient (duplicate therapy)
    if (input.scanMode === "otc_purchase") {
      return {
        verdict: "DUPLICATE_INGREDIENT",
        severity: "caution",
        detectedGenericName: scannedDrug.generic,
        detectedBrandName: matchedBrand,
        detectedStrengthMg,
        matchedMedicationId: prescribedMatch.id,
        gs1,
        headline: `DUPLICATE INGREDIENT: You already take ${prescribedMatch.genericName}`,
        explanation: `This over-the-counter pack (${matchedBrand ?? scannedDrug.generic}) contains ${scannedDrug.generic}, which is already in your active medications. Taking both can cause accidental overdose.`,
        pharmacistQuestion: `I already take ${prescribedMatch.genericName}—can you recommend an alternative without this ingredient?`,
        warnings: [...warnings, "Duplicate active ingredient risk"],
        checkedAt,
      };
    }

    return {
      verdict: "MATCH",
      severity: "safe",
      detectedGenericName: scannedDrug.generic,
      detectedBrandName: matchedBrand,
      detectedStrengthMg: detectedStrengthMg ?? prescribedMatch.strengthMg,
      detectedForm: prescribedMatch.form,
      matchedMedicationId: prescribedMatch.id,
      gs1,
      headline: `VERIFIED MATCH: ${prescribedMatch.genericName} ${prescribedMatch.strengthMg}${prescribedMatch.strengthUnit}`,
      explanation: matchedBrand
        ? `Brand "${matchedBrand}" contains the exact active ingredient (${prescribedMatch.genericName}) and strength on your Care Card. Directions: ${prescribedMatch.dosageInstructions}`
        : `Exact drug, strength, and formulation match your Care Card. Directions: ${prescribedMatch.dosageInstructions}`,
      pharmacistQuestion: "Are there any food, timing, or side-effect precautions I should remember?",
      warnings,
      checkedAt,
    };
  }

  // 4. Drug-Drug Interaction Check against all active prescriptions
  for (const activeMed of activeMedications.filter((m) => m.active)) {
    const activeCatalog = UK_DRUG_CATALOG.find(
      (c) => c.generic === activeMed.genericName.toLowerCase()
    );
    if (!activeCatalog) continue;

    const rule = INTERACTION_RULES.find(
      (r) =>
        (r.scannedClass === scannedDrug.drugClass &&
          r.activeClass === activeCatalog.drugClass) ||
        (r.activeClass === scannedDrug.drugClass &&
          r.scannedClass === activeCatalog.drugClass)
    );

    if (rule) {
      return {
        verdict: "INTERACTION_WARNING",
        severity: rule.severity,
        detectedGenericName: scannedDrug.generic,
        detectedBrandName: matchedBrand,
        detectedStrengthMg,
        gs1,
        headline: `INTERACTION WARNING with ${activeMed.genericName}`,
        explanation: rule.reason,
        pharmacistQuestion: `I take ${activeMed.genericName} (${activeMed.strengthMg}${activeMed.strengthUnit}). Is ${matchedBrand ?? scannedDrug.generic} safe for me, or what is a safer alternative?`,
        warnings: [...warnings, `Interacts with active prescription: ${activeMed.genericName}`],
        checkedAt,
      };
    }
  }

  return {
    verdict: "MATCH",
    severity: "safe",
    detectedGenericName: scannedDrug.generic,
    detectedBrandName: matchedBrand,
    detectedStrengthMg,
    gs1,
    headline: `No known interaction detected for ${matchedBrand ?? scannedDrug.generic}`,
    explanation: `No conflicts found against your active Peonies medications or recorded allergies. Always confirm OTC choices with the pharmacist if unsure.`,
    pharmacistQuestion: `Can you confirm ${matchedBrand ?? scannedDrug.generic} is suitable alongside my regular medicines?`,
    warnings,
    checkedAt,
  };
}

/**
 * Anti-Double-Dosing Guard & NHS Repeat Prescription Countdown evaluator.
 */
export function evaluateDoseSafety(
  medication: MedicationInstruction,
  recentLogs: AdherenceLog[],
  now: Date = new Date()
): DoseSafetyEvaluation {
  const takenLogs = recentLogs
    .filter((l) => l.medId === medication.id && l.status === "TAKEN")
    .sort((a, b) => new Date(b.loggedAt).getTime() - new Date(a.loggedAt).getTime());

  const latest = takenLogs[0];
  const needsRepeatPrescription =
    medication.remainingQuantity <= medication.refillAlertThreshold;

  if (latest) {
    const elapsedMs = now.getTime() - new Date(latest.loggedAt).getTime();
    const elapsedMins = Math.floor(elapsedMs / 60000);

    if (elapsedMins >= 0 && elapsedMins < medication.cooldownMinutes) {
      const nextSafeAt = new Date(
        new Date(latest.loggedAt).getTime() + medication.cooldownMinutes * 60000
      );
      return {
        allowed: false,
        isDoubleDoseRisk: true,
        minutesSinceLastDose: elapsedMins,
        nextSafeAtIso: nextSafeAt.toISOString(),
        remainingQuantity: medication.remainingQuantity,
        needsRepeatPrescription,
        message: `DOUBLE-DOSE GUARD: You already confirmed ${medication.genericName} ${medication.strengthMg}${medication.strengthUnit} ${elapsedMins} min ago via ${latest.confirmedVia.replace("_", " ")}. Next safe window starts at ${nextSafeAt.toISOString().slice(11, 16)} UTC.`,
      };
    }
  }

  const nextRemaining = Math.max(0, medication.remainingQuantity - 1);
  return {
    allowed: true,
    isDoubleDoseRisk: false,
    remainingQuantity: nextRemaining,
    needsRepeatPrescription: nextRemaining <= medication.refillAlertThreshold,
    message:
      nextRemaining <= medication.refillAlertThreshold
        ? `Dose safe to take. Only ${nextRemaining} doses left — order your NHS repeat prescription soon.`
        : `Dose safe to take (${nextRemaining} doses remaining in pack).`,
  };
}
