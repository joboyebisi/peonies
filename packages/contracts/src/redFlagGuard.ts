import type { RedFlagAssessment } from "./types.js";

const EMERGENCY_999_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    label: "Chest pain or tightness",
    regex: /\b(chest\s*pain|tight\s*chest|crushing\s*chest|pain\s*spreading\s*to\s*(?:arm|jaw))\b/i,
  },
  {
    label: "Severe breathing difficulty",
    regex: /\b(can'?t\s*breathe|struggling\s*to\s*breathe|severe\s*shortness\s*of\s*breath|gasping\s*for\s*air|lips\s*turning\s*blue)\b/i,
  },
  {
    label: "Possible anaphylaxis / throat swelling",
    regex: /\b(throat\s*(?:is\s*)?swelling|tongue\s*swelling|swollen\s*lips|anaphylaxis)\b/i,
  },
  {
    label: "Possible stroke signs (FAST)",
    regex: /\b(face\s*drooping|slurred\s*speech|can'?t\s*lift\s*(?:my|one)\s*arm|sudden\s*weakness\s*on\s*one\s*side)\b/i,
  },
  {
    label: "Self-harm or suicidal crisis",
    regex: /\b(kill\s*myself|suicidal|want\s*to\s*die|overdos(?:e|ed)\s*on\s*(?:my\s*)?(?:pills|tablets))\b/i,
  },
  {
    label: "Severe uncontrolled bleeding",
    regex: /\b(vomiting\s*blood|coughing\s*up\s*blood|bleeding\s*won'?t\s*stop|black\s*tarry\s*stool)\b/i,
  },
];

const URGENT_111_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    label: "Fainting or severe dizziness",
    regex: /\b(fainted|passed\s*out|blacked\s*out|severe\s*dizziness|room\s*spinning)\b/i,
  },
  {
    label: "High fever or shaking chills",
    regex: /\b(high\s*fever|temperature\s*(?:above|over)\s*39|uncontrollable\s*shivering)\b/i,
  },
  {
    label: "Spreading rash or medication reaction",
    regex: /\b(spreading\s*rash|hives\s*all\s*over|allergic\s*reaction\s*to\s*(?:my\s*)?tablet)\b/i,
  },
  {
    label: "Accidental extra tablet taken",
    regex: /\b(took\s*(?:two|2|double|extra)\s*(?:tablets|doses)|accidentally\s*double[\s-]?dosed)\b/i,
  },
];

/**
 * Deterministic NHS 999 / NHS 111 Red-Flag Safety Interceptor.
 * Runs synchronously BEFORE any LLM inference on patient voice Q&A or side-effect logs.
 */
export function assessRedFlags(inputText: string): RedFlagAssessment {
  const emergencyHits = EMERGENCY_999_PATTERNS.filter((p) => p.regex.test(inputText)).map(
    (p) => p.label
  );

  if (emergencyHits.length > 0) {
    return {
      level: "EMERGENCY_999",
      matchedTriggers: emergencyHits,
      headline: "URGENT MEDICAL EMERGENCY — CALL 999 NOW",
      actionGuidance:
        "Your message mentions symptoms that may require immediate emergency care. Do not wait for an AI reply: call 999 (UK) or go to the nearest A&E immediately. Show paramedics your Peonies Wear OS Emergency ICE Card.",
      callNumber: "999",
    };
  }

  const urgentHits = URGENT_111_PATTERNS.filter((p) => p.regex.test(inputText)).map(
    (p) => p.label
  );

  if (urgentHits.length > 0) {
    return {
      level: "URGENT_111",
      matchedTriggers: urgentHits,
      headline: "SEEK URGENT MEDICAL ADVICE — CALL NHS 111",
      actionGuidance:
        "These symptoms need prompt clinical assessment. Please call NHS 111 (or contact your GP practice urgently) for guidance. Peonies cannot give emergency dosing or diagnostic advice.",
      callNumber: "111",
    };
  }

  return {
    level: "NONE",
    matchedTriggers: [],
    headline: "No emergency red flags detected",
    actionGuidance: "",
  };
}
