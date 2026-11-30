package com.peonies.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class PeoniesCoreTest {

    @Test
    fun ukNhsModulus11AndPiiScrubberWorkDeterministically() {
        assertTrue(UkPiiFirewall.isValidNhsNumber("943 476 5919"))
        assertFalse(UkPiiFirewall.isValidNhsNumber("943 476 5918"))

        val raw = "Patient Adaeze Okafor NHS No: 943 476 5919 DOB 14/03/1976 Postcode SW1A 2AA"
        val out = UkPiiFirewall.scrub(raw, listOf("Adaeze Okafor"))
        assertTrue(out.safeForCloud)
        assertFalse(out.scrubbedText.contains("943 476 5919"))
        assertFalse(out.scrubbedText.contains("SW1A 2AA"))
        assertFalse(out.scrubbedText.contains("Adaeze Okafor"))
    }

    @Test
    fun pharmacyEngineCatchesStrengthMismatchOtcInteractionAndExpiredPack() {
        val today = LocalDate.of(2026, 11, 30)
        val meds = SamplePeoniesData.defaultMedications

        val match = PharmacySafetyEngine.verify("Istin 5mg tablets", activeMedications = meds, allergies = listOf("Penicillin"), today = today)
        assertEquals(PharmacyVerdict.MATCH, match.verdict)

        val mismatch = PharmacySafetyEngine.verify("Amlodipine 10mg tablets", activeMedications = meds, allergies = emptyList(), today = today)
        assertEquals(PharmacyVerdict.STRENGTH_MISMATCH, mismatch.verdict)

        val interaction = PharmacySafetyEngine.verify("Nurofen 200mg Ibuprofen", isOtcPurchase = true, activeMedications = meds, allergies = emptyList(), today = today)
        assertEquals(PharmacyVerdict.INTERACTION_WARNING, interaction.verdict)

        val expired = PharmacySafetyEngine.verify("Amlodipine 5mg", barcodeRaw = "(01)05012345678900(17)250930(10)B1", activeMedications = meds, allergies = emptyList(), today = today)
        assertEquals(PharmacyVerdict.EXPIRED, expired.verdict)
    }

    @Test
    fun doubleDoseGuardAndRedFlagInterceptorWork() {
        val now = 1_800_000_000_000L
        val log = AdherenceLog("1", "med-apixaban-5", "Apixaban", "TAKEN", "wear_haptic", now - 20 * 60_000L)
        val eval = PharmacySafetyEngine.evaluateDoseSafety(SamplePeoniesData.defaultMedications[1], listOf(log), now)
        assertFalse(eval.allowed)
        assertTrue(eval.isDoubleDoseRisk)
        assertTrue(eval.needsRepeatPrescription)

        val emergency = RedFlagSafetyGuard.assess("I have severe chest pain and my throat is swelling")
        assertEquals(RedFlagLevel.EMERGENCY_999, emergency.level)
        assertEquals("999", emergency.callNumber)
    }

    @Test
    fun audioJournalTracksChunksAndFailoverWithoutDropping() {
        val journal = ChunkedAudioJournal()
        journal.appendChunk(3200)
        journal.appendChunk(3200, bookmarkLabel = "Medication dose")
        journal.triggerFailover(CaptureSource.PHONE_MIC, "BLE drop")
        journal.appendChunk(3200)

        assertEquals(3, journal.totalChunks())
        assertEquals(1, journal.failoverCount())
        assertEquals(1, journal.bookmarks().size)
        assertEquals(CaptureSource.PHONE_MIC, journal.currentSource())
    }
}
