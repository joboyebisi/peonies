package com.peonies.core

import java.time.LocalDate
import java.time.YearMonth

/**
 * Dual-Modal UK Pharmacy Safety Verifier, GS1 DataMatrix Parser,
 * OTC Interaction Shield & Anti-Double-Dosing Guard.
 */
object PharmacySafetyEngine {

    private data class DrugEntry(
        val generic: String,
        val brands: List<String>,
        val drugClass: String,
        val allergyGroups: List<String>
    )

    private val catalog = listOf(
        DrugEntry("amlodipine", listOf("istin"), "ccb", listOf("dihydropyridine")),
        DrugEntry("ramipril", listOf("tritace"), "ace_inhibitor", listOf("ace_inhibitor")),
        DrugEntry("bisoprolol", listOf("cardicor"), "beta_blocker", listOf("beta_blocker")),
        DrugEntry("apixaban", listOf("eliquis"), "anticoagulant", listOf("doac")),
        DrugEntry("rivaroxaban", listOf("xarelto"), "anticoagulant", listOf("doac")),
        DrugEntry("warfarin", listOf("marevan"), "anticoagulant", listOf("warfarin")),
        DrugEntry("amoxicillin", listOf("amoxil"), "penicillin", listOf("penicillin", "amoxicillin")),
        DrugEntry("ibuprofen", listOf("nurofen", "cuprofen", "advil"), "nsaid", listOf("nsaid", "ibuprofen")),
        DrugEntry("naproxen", listOf("naprosyn"), "nsaid", listOf("nsaid", "naproxen")),
        DrugEntry("paracetamol", listOf("panadol", "lemsip", "calpol"), "analgesic", listOf("paracetamol")),
        DrugEntry("st john's wort", listOf("hypericum"), "herbal_inducer", listOf("st john's wort"))
    )

    fun parseGs1(raw: String, today: LocalDate = LocalDate.now()): Gs1Data {
        val cleaned = raw.trim()
        val gtin = Regex("""\(01\)(\d{14})""").find(cleaned)?.groupValues?.get(1)
            ?: Regex("""^01(\d{14})""").find(cleaned.removePrefix("]d2"))?.groupValues?.get(1)
        val expRaw = Regex("""\(17\)(\d{6})""").find(cleaned)?.groupValues?.get(1)
            ?: Regex("""17(\d{6})""").find(cleaned)?.groupValues?.get(1)
        val batch = Regex("""\(10\)([^(]+)""").find(cleaned)?.groupValues?.get(1)

        var expiryIso: String? = null
        var isExpired = false
        if (expRaw != null && expRaw.length == 6) {
            val year = 2000 + expRaw.substring(0, 2).toInt()
            val month = expRaw.substring(2, 4).toInt().coerceIn(1, 12)
            val day = expRaw.substring(4, 6).toInt()
            val date = if (day == 0) {
                YearMonth.of(year, month).atEndOfMonth()
            } else {
                LocalDate.of(year, month, day.coerceAtMost(YearMonth.of(year, month).lengthOfMonth()))
            }
            expiryIso = date.toString()
            isExpired = date.isBefore(today)
        }

        return Gs1Data(raw = cleaned, gtin = gtin, expiryIso = expiryIso, batchLot = batch, isExpired = isExpired)
    }

    fun verify(
        ocrLabelText: String,
        barcodeRaw: String? = null,
        isOtcPurchase: Boolean = false,
        activeMedications: List<MedicationInstruction>,
        allergies: List<String>,
        today: LocalDate = LocalDate.now()
    ): PharmacyScanResult {
        val gs1 = barcodeRaw?.takeIf { it.isNotBlank() }?.let { parseGs1(it, today) }
        if (gs1?.isExpired == true) {
            return PharmacyScanResult(
                verdict = PharmacyVerdict.EXPIRED,
                isDanger = true,
                headline = "EXPIRED PACK (${gs1.expiryIso}) — DO NOT USE",
                explanation = "GS1 DataMatrix shows this medicine pack is past its expiry date. Return to pharmacist.",
                pharmacistQuestion = "This pack scanned as expired (${gs1.expiryIso}) — can you swap it?",
                gs1 = gs1
            )
        }

        val lower = ocrLabelText.lowercase()
        val scanned = catalog.firstOrNull { entry ->
            lower.contains(entry.generic) || entry.brands.any { lower.contains(it) }
        } ?: return PharmacyScanResult(
            verdict = PharmacyVerdict.UNRECOGNIZED,
            isDanger = false,
            headline = "Could not identify medicine automatically",
            explanation = "Hold the medicine box and white dispensing sticker clearly in frame or ask the pharmacist.",
            pharmacistQuestion = "Could you confirm this box matches my prescription?",
            gs1 = gs1
        )

        val matchedAllergy = scanned.allergyGroups.firstOrNull { group ->
            allergies.any { it.lowercase().contains(group) || group.contains(it.lowercase()) }
        }
        if (matchedAllergy != null) {
            return PharmacyScanResult(
                verdict = PharmacyVerdict.ALLERGY_ALERT,
                isDanger = true,
                headline = "ALLERGY ALERT: Contains ${scanned.generic.uppercase()}",
                explanation = "Conflicts with your recorded allergy ($matchedAllergy). Do NOT take this medicine.",
                pharmacistQuestion = "I have a $matchedAllergy allergy—this contains ${scanned.generic}. What is a safe alternative?",
                gs1 = gs1
            )
        }

        val strengthMg = Regex("""(\d+(?:\.\d+)?)\s*mg\b""", RegexOption.IGNORE_CASE)
            .find(ocrLabelText)?.groupValues?.get(1)?.toDoubleOrNull()

        val prescribed = activeMedications.firstOrNull {
            it.active && it.genericName.equals(scanned.generic, ignoreCase = true)
        }

        if (prescribed != null) {
            if (strengthMg != null && kotlin.math.abs(strengthMg - prescribed.strengthMg) > 0.001) {
                return PharmacyScanResult(
                    verdict = PharmacyVerdict.STRENGTH_MISMATCH,
                    isDanger = true,
                    headline = "STRENGTH MISMATCH: Pack reads ${strengthMg}mg vs prescribed ${prescribed.strengthMg}mg",
                    explanation = "Your verified Care Card prescribes ${prescribed.genericName} ${prescribed.strengthMg}mg, not ${strengthMg}mg. Stop and check with the pharmacist.",
                    pharmacistQuestion = "My care card says ${prescribed.strengthMg}mg ${prescribed.genericName}, but this box reads ${strengthMg}mg—can you double-check?",
                    gs1 = gs1
                )
            }
            if (isOtcPurchase) {
                return PharmacyScanResult(
                    verdict = PharmacyVerdict.DUPLICATE_INGREDIENT,
                    isDanger = true,
                    headline = "DUPLICATE INGREDIENT: Already taking ${prescribed.genericName}",
                    explanation = "Avoid doubling up on ${prescribed.genericName}.",
                    pharmacistQuestion = "I already take ${prescribed.genericName}—what OTC option avoids duplicating it?",
                    gs1 = gs1
                )
            }
            return PharmacyScanResult(
                verdict = PharmacyVerdict.MATCH,
                isDanger = false,
                headline = "VERIFIED MATCH: ${prescribed.genericName} ${prescribed.strengthMg}${prescribed.strengthUnit}",
                explanation = "Exact drug and strength match your Care Card. ${prescribed.dosageInstructions}",
                pharmacistQuestion = "Are there any food or timing precautions I should remember?",
                gs1 = gs1
            )
        }

        // Interaction check (e.g., NSAID + Anticoagulant/ACE inhibitor)
        val interactingAnticoag = activeMedications.firstOrNull { med ->
            val cat = catalog.firstOrNull { it.generic.equals(med.genericName, ignoreCase = true) }
            scanned.drugClass == "nsaid" && (cat?.drugClass == "anticoagulant" || cat?.drugClass == "ace_inhibitor")
        }
        if (interactingAnticoag != null) {
            return PharmacyScanResult(
                verdict = PharmacyVerdict.INTERACTION_WARNING,
                isDanger = true,
                headline = "INTERACTION WARNING with ${interactingAnticoag.genericName}",
                explanation = "NSAIDs like ${scanned.generic} increase bleeding/kidney risk alongside ${interactingAnticoag.genericName}. Ask the pharmacist for a safer alternative.",
                pharmacistQuestion = "I take ${interactingAnticoag.genericName}. Is ${scanned.generic} safe, or should I use something else?",
                gs1 = gs1
            )
        }

        return PharmacyScanResult(
            verdict = PharmacyVerdict.MATCH,
            isDanger = false,
            headline = "No known conflict detected for ${scanned.generic}",
            explanation = "No conflicts detected with your active Peonies medicines or allergies.",
            pharmacistQuestion = "Can you confirm ${scanned.generic} is suitable with my current prescriptions?",
            gs1 = gs1
        )
    }

    fun evaluateDoseSafety(
        medication: MedicationInstruction,
        recentLogs: List<AdherenceLog>,
        nowEpochMs: Long = System.currentTimeMillis()
    ): DoseSafetyResult {
        val latestTaken = recentLogs
            .filter { it.medId == medication.id && it.status == "TAKEN" }
            .maxByOrNull { it.loggedAtEpochMs }

        if (latestTaken != null) {
            val elapsedMin = ((nowEpochMs - latestTaken.loggedAtEpochMs) / 60_000L).toInt()
            if (elapsedMin in 0 until medication.cooldownMinutes) {
                return DoseSafetyResult(
                    allowed = false,
                    isDoubleDoseRisk = true,
                    remainingQuantity = medication.remainingQuantity,
                    needsRepeatPrescription = medication.remainingQuantity <= medication.refillAlertThreshold,
                    message = "DOUBLE-DOSE GUARD: Already confirmed ${medication.genericName} $elapsedMin min ago via ${latestTaken.confirmedVia}."
                )
            }
        }

        val nextRemaining = (medication.remainingQuantity - 1).coerceAtLeast(0)
        val lowStock = nextRemaining <= medication.refillAlertThreshold
        return DoseSafetyResult(
            allowed = true,
            isDoubleDoseRisk = false,
            remainingQuantity = nextRemaining,
            needsRepeatPrescription = lowStock,
            message = if (lowStock) {
                "Dose confirmed. Only $nextRemaining doses left — order NHS repeat prescription!"
            } else {
                "Dose confirmed ($nextRemaining remaining)."
            }
        )
    }
}
