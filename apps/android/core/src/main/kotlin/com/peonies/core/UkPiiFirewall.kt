package com.peonies.core

data class PiiScrubOutput(
    val scrubbedText: String,
    val redactionCount: Int,
    val safeForCloud: Boolean
)

/**
 * Deterministic Stage-1 UK PII Firewall (mirrors @peonies/contracts TypeScript logic).
 * Always executes locally BEFORE any Gemini Nano or cloud fallback call.
 */
object UkPiiFirewall {

    private val nhsRegex = Regex("""(?:NHS(?:\s*(?:No\.?|Number|#))?[:\s-]*)?(\b\d{3}[\s-]?\d{3}[\s-]?\d{4}\b)""", RegexOption.IGNORE_CASE)
    private val emailRegex = Regex("""\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b""", RegexOption.IGNORE_CASE)
    private val ukPhoneRegex = Regex("""(?:\+44\s?\(0\)|\+44|0)(?:[\s-]?\d){9,10}\b""")
    private val ukPostcodeRegex = Regex("""\b([A-Z]{1,2}\d[A-Z\d]?\s?\d[ABD-HJLNP-UW-Z]{2})\b""", RegexOption.IGNORE_CASE)
    private val dobRegex = Regex("""\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](19\d{2}|20[0-2]\d)\b""")

    fun isValidNhsNumber(raw: String): Boolean {
        val digits = raw.filter { it.isDigit() }
        if (digits.length != 10) return false
        if (digits.all { it == digits[0] }) return false

        var sum = 0
        for (i in 0 until 9) {
            sum += (digits[i] - '0') * (10 - i)
        }
        val remainder = sum % 11
        var checkDigit = 11 - remainder
        if (checkDigit == 11) checkDigit = 0
        if (checkDigit == 10) return false
        return checkDigit == (digits[9] - '0')
    }

    fun scrub(rawText: String, patientNames: List<String> = emptyList()): PiiScrubOutput {
        var text = rawText
        var count = 0

        for (name in patientNames.sortedByDescending { it.length }) {
            val clean = name.trim()
            if (clean.length < 2) continue
            val regex = Regex("""\b${Regex.escape(clean)}\b""", RegexOption.IGNORE_CASE)
            if (regex.containsMatchIn(text)) {
                count++
                text = regex.replace(text, "[PATIENT_NAME_$count]")
            }
        }

        text = nhsRegex.replace(text) { match ->
            val candidate = match.groupValues[1]
            val hasPrefix = match.value.contains("nhs", ignoreCase = true)
            if (hasPrefix || isValidNhsNumber(candidate)) {
                count++
                if (hasPrefix) "NHS Number: [NHS_NUMBER_$count]" else "[NHS_NUMBER_$count]"
            } else {
                match.value
            }
        }

        text = emailRegex.replace(text) {
            count++
            "[EMAIL_$count]"
        }
        text = ukPhoneRegex.replace(text) {
            count++
            "[PHONE_$count]"
        }
        text = ukPostcodeRegex.replace(text) {
            count++
            "[UK_POSTCODE_$count]"
        }
        text = dobRegex.replace(text) {
            count++
            "[DOB_$count]"
        }

        val hasLeak = emailRegex.containsMatchIn(text) || ukPostcodeRegex.containsMatchIn(text)
        return PiiScrubOutput(scrubbedText = text, redactionCount = count, safeForCloud = !hasLeak)
    }
}
