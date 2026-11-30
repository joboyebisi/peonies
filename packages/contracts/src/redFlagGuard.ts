import type {
  NonDiagnosticCheckResult,
  RedFlagAssessment,
  VitalsAnomalyReport,
  VitalsMetricSummary,
} from "./types.js";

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

const NON_DIAGNOSTIC_PATTERNS: Array<{ reason: string; regex: RegExp }> = [
  {
    reason: "New diagnosis request",
    regex: /\b(diagnose\s+me|what\s+(?:disease|condition|illness)\s+do\s+i\s+have|do\s+i\s+have\s+(?:cancer|diabetes|heart\s+failure|dementia|a\s+blood\s+clot|stroke|pneumonia|lupus|sepsis))\b/i,
  },
  {
    reason: "Unprescribed medication or dose change request",
    regex: /\b(prescribe\s+me|recommend\s+a\s+new\s+(?:drug|medicine|antibiotic|medication)|can\s+i\s+(?:double|triple|increase|stop\s+taking)\s+my\s+(?:dose|tablet|medicine|medication)|should\s+i\s+start\s+taking\s+[a-z]+)\b/i,
  },
];

/**
 * Deterministic Non-Diagnostic & Non-Prescribing Boundary Guard.
 * Ensures Peonies strictly explains existing confirmed diagnoses/prescriptions
 * and never invents diagnoses or recommends unprescribed medication changes.
 */
export function assessNonDiagnosticBoundary(inputText: string): NonDiagnosticCheckResult {
  const hit = NON_DIAGNOSTIC_PATTERNS.find((p) => p.regex.test(inputText));
  if (!hit) {
    return { blocked: false };
  }
  return {
    blocked: true,
    reason: hit.reason,
    safeBoundaryResponse:
      "Peonies can only explain diagnoses and treatments already confirmed by your clinician—it cannot diagnose new conditions or recommend changing or starting medicines. Please discuss this with your GP or pharmacist, or call NHS 111 if you need timely clinical advice.",
  };
}

/**
 * Deterministic Biometric & Longitudinal Vitals Anomaly Triage.
 * Flags critical emergency readings (999/111) as well as notable wearable trends
 * (e.g., elevated BP or resting heart-rate drift) for clinician review.
 */
export function assessVitalsAnomalies(
  metrics: VitalsMetricSummary,
  baseline?: VitalsMetricSummary
): VitalsAnomalyReport {
  const emergencyAlerts: string[] = [];
  const urgentAlerts: string[] = [];
  const trendAlerts: string[] = [];

  if (
    (metrics.avgSystolicMmHg !== undefined && metrics.avgSystolicMmHg >= 180) ||
    (metrics.avgDiastolicMmHg !== undefined && metrics.avgDiastolicMmHg >= 120)
  ) {
    emergencyAlerts.push(
      `Severe blood pressure reading (${metrics.avgSystolicMmHg ?? "--"}/${metrics.avgDiastolicMmHg ?? "--"} mmHg — hypertensive crisis threshold >= 180/120).`
    );
  } else if (
    (metrics.avgSystolicMmHg !== undefined && metrics.avgSystolicMmHg >= 140) ||
    (metrics.avgDiastolicMmHg !== undefined && metrics.avgDiastolicMmHg >= 90)
  ) {
    trendAlerts.push(
      `Elevated home BP trend (${metrics.avgSystolicMmHg ?? "--"}/${metrics.avgDiastolicMmHg ?? "--"} mmHg vs. <140/90 target) — flag for GP review.`
    );
  }

  if (metrics.minSpo2Pct !== undefined && metrics.minSpo2Pct < 92) {
    emergencyAlerts.push(
      `Critically low oxygen saturation (SpO2 ${metrics.minSpo2Pct}% < 92%).`
    );
  } else if (metrics.minSpo2Pct !== undefined && metrics.minSpo2Pct < 95) {
    urgentAlerts.push(`Borderline low oxygen saturation (SpO2 ${metrics.minSpo2Pct}%).`);
  }

  if (
    metrics.restingHeartRateBpm !== undefined &&
    (metrics.restingHeartRateBpm >= 120 || metrics.restingHeartRateBpm <= 45)
  ) {
    urgentAlerts.push(
      `Notable resting heart rate anomaly (${metrics.restingHeartRateBpm} bpm outside 46-119 bpm safe range).`
    );
  } else if (
    metrics.restingHeartRateBpm !== undefined &&
    baseline?.restingHeartRateBpm !== undefined &&
    Math.abs(metrics.restingHeartRateBpm - baseline.restingHeartRateBpm) >= 12
  ) {
    const delta = metrics.restingHeartRateBpm - baseline.restingHeartRateBpm;
    trendAlerts.push(
      `Resting heart rate shifted ${delta > 0 ? `+${delta}` : delta} bpm vs. baseline (${baseline.restingHeartRateBpm} -> ${metrics.restingHeartRateBpm} bpm) — review at next visit.`
    );
  }

  if (emergencyAlerts.length > 0) {
    return {
      level: "EMERGENCY_999",
      alerts: [...emergencyAlerts, ...urgentAlerts, ...trendAlerts],
      summary: "Critical vital sign reading detected — seek emergency care (999 / A&E) immediately.",
      callNumber: "999",
    };
  }
  if (urgentAlerts.length > 0) {
    return {
      level: "URGENT_111",
      alerts: [...urgentAlerts, ...trendAlerts],
      summary: "Abnormal vital sign detected — contact NHS 111 or your clinician promptly.",
      callNumber: "111",
    };
  }
  if (trendAlerts.length > 0) {
    return {
      level: "TREND_REVIEW",
      alerts: trendAlerts,
      summary: "Notable biometric trend surfaced for clinician review.",
    };
  }
  return {
    level: "NORMAL",
    alerts: [],
    summary: "Recent vitals are within typical home monitoring bounds.",
  };
}
