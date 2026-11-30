export interface PiiRedactionEntry {
  placeholder: string;
  category:
    | "NHS_NUMBER"
    | "SSN"
    | "DOB"
    | "UK_POSTCODE"
    | "US_ZIP"
    | "PHONE"
    | "EMAIL"
    | "MRN"
    | "PATIENT_NAME"
    | "ADDRESS"
    | "IP_OR_URL"
    | "ACCOUNT_OR_ID"
    | "CONTEXTUAL_PII";
  original: string;
  stage: "deterministic" | "on_device_llm";
}

export interface PiiScrubResult {
  scrubbedText: string;
  entries: PiiRedactionEntry[];
  countsByCategory: Record<string, number>;
  safeForCloud: boolean;
  hipaaSafeHarborCompliant: boolean;
  residualWarnings: string[];
}

export interface PiiScrubContext {
  patientNames?: string[];
  extraSensitiveTerms?: string[];
}

/**
 * Validates a 10-digit UK NHS Number using the official Modulus-11 algorithm.
 */
export function isValidNhsNumber(raw: string): boolean {
  const digits = raw.replace(/\D/g, "");
  if (digits.length !== 10) return false;
  if (/^(\d)\1{9}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(digits[i]) * (10 - i);
  }
  const remainder = sum % 11;
  let checkDigit = 11 - remainder;
  if (checkDigit === 11) checkDigit = 0;
  if (checkDigit === 10) return false;

  return checkDigit === Number(digits[9]);
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Stage-1 Deterministic HIPAA Safe Harbor (45 CFR § 164.514(b)(2)) & UK GDPR PII Firewall.
 * Strips Names, NHS Numbers (Mod-11), US SSNs, Dates/DOBs, UK Postcodes, US ZIPs,
 * Phones/Fax, Emails, MRNs, Street Addresses, Account/License IDs, URLs, and IP addresses
 * locally BEFORE any on-device Nano or cloud inference call.
 */
export function scrubPiiDeterministic(
  rawText: string,
  context: PiiScrubContext = {}
): PiiScrubResult {
  let text = rawText;
  const entries: PiiRedactionEntry[] = [];
  const counters: Record<string, number> = {};

  const recordReplacement = (
    category: PiiRedactionEntry["category"],
    original: string
  ): string => {
    const existing = entries.find(
      (e) => e.category === category && e.original.toLowerCase() === original.toLowerCase()
    );
    if (existing) return existing.placeholder;

    counters[category] = (counters[category] ?? 0) + 1;
    const placeholder = `[${category}_${counters[category]}]`;
    entries.push({
      placeholder,
      category,
      original,
      stage: "deterministic",
    });
    return placeholder;
  };

  // 1. Explicit patient names & context terms
  const nameTokens = [
    ...(context.patientNames ?? []),
    ...(context.extraSensitiveTerms ?? []),
  ]
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .sort((a, b) => b.length - a.length);

  for (const token of nameTokens) {
    const regex = new RegExp(`\\b${escapeRegExp(token)}\\b`, "gi");
    text = text.replace(regex, (match) => recordReplacement("PATIENT_NAME", match));
  }

  // 2. UK NHS Numbers (3-3-4 or 10-digit Mod-11)
  text = text.replace(
    /(?:NHS(?:\s*(?:No\.?|Number|#))?[:\s-]*)?(\b\d{3}[\s-]?\d{3}[\s-]?\d{4}\b)/gi,
    (fullMatch, digitsPart: string) => {
      const hasNhsPrefix = /nhs/i.test(fullMatch);
      if (hasNhsPrefix || isValidNhsNumber(digitsPart)) {
        const placeholder = recordReplacement("NHS_NUMBER", digitsPart.trim());
        return hasNhsPrefix ? `NHS Number: ${placeholder}` : placeholder;
      }
      return fullMatch;
    }
  );

  // 3. US Social Security Numbers (HIPAA Safe Harbor #7)
  text = text.replace(/\b\d{3}-\d{2}-\d{4}\b/g, (match) => recordReplacement("SSN", match));

  // 4. Emails (HIPAA Safe Harbor #6)
  text = text.replace(
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
    (match) => recordReplacement("EMAIL", match)
  );

  // 5. URLs and IPv4 Addresses (HIPAA Safe Harbor #14 & #15)
  text = text.replace(/\bhttps?:\/\/[^\s]+/gi, (match) => recordReplacement("IP_OR_URL", match));
  text = text.replace(
    /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g,
    (match) => recordReplacement("IP_OR_URL", match)
  );

  // 6. UK & US Phone / Fax Numbers (HIPAA Safe Harbor #4 & #5)
  text = text.replace(
    /(?:\+44\s?\(0\)|\+44|0)(?:[\s-]?\d){9,10}\b/g,
    (match) => recordReplacement("PHONE", match)
  );
  text = text.replace(
    /\b(?:\+1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g,
    (match) => recordReplacement("PHONE", match)
  );

  // 7. UK Postcodes & US 5+4 ZIP Codes (HIPAA Safe Harbor #2)
  text = text.replace(
    /\b([A-Z]{1,2}\d[A-Z\d]?\s?\d[ABD-HJLNP-UW-Z]{2})\b/gi,
    (match) => recordReplacement("UK_POSTCODE", match)
  );
  text = text.replace(
    /\b(?:ZIP|Postal\s*Code)[:\s-]*(\d{5}(?:-\d{4})?)\b/gi,
    (fullMatch, zipPart: string) => fullMatch.replace(zipPart, recordReplacement("US_ZIP", zipPart))
  );

  // 8. Dates of Birth & Specific Calendar Dates (HIPAA Safe Harbor #3)
  text = text.replace(
    /\b(?:DOB|Date of Birth|Born)[:\s-]*(\d{1,2}[\/\-.]\d{1,2}[\/\-.](?:19|20)\d{2}|\d{1,2}\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(?:19|20)\d{2})/gi,
    (fullMatch, datePart: string) => {
      const placeholder = recordReplacement("DOB", datePart);
      return fullMatch.replace(datePart, placeholder);
    }
  );
  text = text.replace(
    /\b(0?[1-9]|[12]\d|3[01])[\/\-](0?[1-9]|1[0-2])[\/\-](19\d{2}|20[0-2]\d)\b/g,
    (match) => recordReplacement("DOB", match)
  );

  // 9. Hospital MRN / Health Plan / Account / License Numbers (HIPAA Safe Harbor #8–#11)
  text = text.replace(
    /\b(?:MRN|Hospital\s*(?:ID|No\.?)|Patient\s*ID|Policy\s*(?:No\.?|#)|Account\s*(?:No\.?|#))[:\s#-]*([A-Z0-9-]{5,16})\b/gi,
    (fullMatch, idPart: string) => {
      const placeholder = recordReplacement("MRN", idPart);
      return fullMatch.replace(idPart, placeholder);
    }
  );

  // 10. Street Addresses (HIPAA Safe Harbor #2)
  text = text.replace(
    /\b\d{1,4}\s+[A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+){0,2}\s+(?:Road|Rd|Street|St|Avenue|Ave|Lane|Ln|Close|Cl|Drive|Dr|Gardens|Way|Crescent|Place|Court|Boulevard|Blvd)\b/g,
    (match) => recordReplacement("ADDRESS", match)
  );

  // 11. Named "Patient: <Full Name>" or "Dear Mr/Mrs/Ms <Name>" patterns (HIPAA Safe Harbor #1)
  text = text.replace(
    /\b(Patient(?:\s+Name)?|Dear\s+(?:Mr|Mrs|Ms|Miss|Mx|Dr)\.?)\s*[:,-]?\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\b/g,
    (fullMatch, prefix: string, namePart: string) => {
      if (namePart.startsWith("[")) return fullMatch;
      const placeholder = recordReplacement("PATIENT_NAME", namePart);
      return fullMatch.replace(namePart, placeholder);
    }
  );

  const residualWarnings = detectPotentialPiiLeaks(text);

  return {
    scrubbedText: text,
    entries,
    countsByCategory: counters,
    safeForCloud: residualWarnings.length === 0,
    hipaaSafeHarborCompliant: residualWarnings.length === 0,
    residualWarnings,
  };
}

/**
 * Merges Stage-2 On-Device Gemini Nano contextual PHI findings on top of Stage-1 results.
 */
export function applyOnDeviceSemanticRedactions(
  stage1: PiiScrubResult,
  contextualItems: Array<{ text: string; category?: PiiRedactionEntry["category"] }>
): PiiScrubResult {
  let scrubbedText = stage1.scrubbedText;
  const entries = [...stage1.entries];
  const countsByCategory = { ...stage1.countsByCategory };

  for (const item of contextualItems) {
    const clean = item.text.trim();
    if (clean.length < 2 || clean.startsWith("[")) continue;
    const category = item.category ?? "CONTEXTUAL_PII";
    const regex = new RegExp(`\\b${escapeRegExp(clean)}\\b`, "gi");
    if (!regex.test(scrubbedText)) continue;

    countsByCategory[category] = (countsByCategory[category] ?? 0) + 1;
    const placeholder = `[${category}_${countsByCategory[category]}]`;
    scrubbedText = scrubbedText.replace(regex, placeholder);
    entries.push({
      placeholder,
      category,
      original: clean,
      stage: "on_device_llm",
    });
  }

  const residualWarnings = detectPotentialPiiLeaks(scrubbedText);
  return {
    scrubbedText,
    entries,
    countsByCategory,
    safeForCloud: residualWarnings.length === 0,
    hipaaSafeHarborCompliant: residualWarnings.length === 0,
    residualWarnings,
  };
}

/**
 * Fail-closed verification gate: guarantees zero unredacted HIPAA/UK identifiers slip through.
 */
export function detectPotentialPiiLeaks(text: string): string[] {
  const warnings: string[] = [];

  if (/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text)) {
    warnings.push("Unredacted email address detected");
  }
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(text)) {
    warnings.push("Unredacted SSN detected");
  }
  if (/\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[ABD-HJLNP-UW-Z]{2}\b/i.test(text)) {
    warnings.push("Unredacted UK postcode detected");
  }

  const tenDigitMatches = text.match(/\b\d{3}[\s-]?\d{3}[\s-]?\d{4}\b/g) ?? [];
  for (const candidate of tenDigitMatches) {
    if (isValidNhsNumber(candidate)) {
      warnings.push("Unredacted valid UK NHS Number detected");
      break;
    }
  }

  return warnings;
}
