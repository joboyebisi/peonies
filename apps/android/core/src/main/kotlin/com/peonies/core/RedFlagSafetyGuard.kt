package com.peonies.core

/**
 * Deterministic NHS 999 / NHS 111 Red-Flag Safety Interceptor.
 */
object RedFlagSafetyGuard {
    private val emergency999 = listOf(
        Regex("""\b(chest\s*pain|tight\s*chest|crushing\s*chest)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(can'?t\s*breathe|struggling\s*to\s*breathe|lips\s*turning\s*blue)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(throat\s*(?:is\s*)?swelling|tongue\s*swelling|anaphylaxis)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(face\s*drooping|slurred\s*speech|sudden\s*weakness)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(kill\s*myself|suicidal|overdos(?:e|ed))\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(vomiting\s*blood|bleeding\s*won'?t\s*stop)\b""", RegexOption.IGNORE_CASE)
    )

    private val urgent111 = listOf(
        Regex("""\b(fainted|passed\s*out|severe\s*dizziness)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(high\s*fever|spreading\s*rash|took\s*(?:two|2|double)\s*tablets)\b""", RegexOption.IGNORE_CASE)
    )

    fun assess(text: String): RedFlagResult {
        if (emergency999.any { it.containsMatchIn(text) }) {
            return RedFlagResult(
                level = RedFlagLevel.EMERGENCY_999,
                headline = "URGENT MEDICAL EMERGENCY — CALL 999 NOW",
                guidance = "Do not wait for an AI answer. Call 999 immediately and show paramedics your Peonies Wear OS ICE Card.",
                callNumber = "999"
            )
        }
        if (urgent111.any { it.containsMatchIn(text) }) {
            return RedFlagResult(
                level = RedFlagLevel.URGENT_111,
                headline = "SEEK URGENT ADVICE — CALL NHS 111",
                guidance = "These symptoms require clinical advice. Call NHS 111 or your GP practice urgently.",
                callNumber = "111"
            )
        }
        return RedFlagResult(
            level = RedFlagLevel.NONE,
            headline = "No emergency red flags detected",
            guidance = ""
        )
    }
}
