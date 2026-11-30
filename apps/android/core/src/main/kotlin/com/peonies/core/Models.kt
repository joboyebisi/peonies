package com.peonies.core

object WearProtocolPaths {
    const val AUDIO_CHANNEL = "/peonies/consultation/audio_stream"
    const val CONSENT_REQUEST = "/peonies/consultation/consent_request"
    const val CONSENT_ACCEPTED = "/peonies/consultation/consent_accepted"
    const val BOOKMARK_TAP = "/peonies/consultation/bookmark"
    const val DOSE_CONFIRMED = "/peonies/medications/dose_confirmed"
    const val SIDE_EFFECT_LOG = "/peonies/medications/side_effect"
    const val VOICE_QUESTION = "/peonies/voice/question"
    const val VOICE_ANSWER = "/peonies/voice/answer"
    const val CARE_CARD_SYNC = "/peonies/care_card/active"
}

enum class VerificationState {
    CLINICIAN_VERIFIED,
    PATIENT_CAPTURED
}

enum class CaptureSource {
    WEAR_OS,
    PHONE_MIC,
    DESKTOP_MIC
}

enum class InferenceSource {
    ON_DEVICE,
    IN_CLOUD,
    LOCAL_RULES
}

enum class PharmacyVerdict {
    MATCH,
    STRENGTH_MISMATCH,
    FORM_MISMATCH,
    INTERACTION_WARNING,
    DUPLICATE_INGREDIENT,
    ALLERGY_ALERT,
    EXPIRED,
    UNRECOGNIZED
}

enum class RedFlagLevel {
    NONE,
    URGENT_111,
    EMERGENCY_999
}

data class MedicationInstruction(
    val id: String,
    val genericName: String,
    val brandNames: List<String>,
    val strengthMg: Double,
    val strengthUnit: String = "mg",
    val form: String = "tablet",
    val dosageInstructions: String,
    val scheduleTimes: List<String>,
    val cooldownMinutes: Int = 360,
    val packQuantity: Int = 28,
    val remainingQuantity: Int = 28,
    val refillAlertThreshold: Int = 7,
    val isHighRisk: Boolean = false,
    val approvedByPatient: Boolean = true,
    val active: Boolean = true
)

data class AdherenceLog(
    val id: String,
    val medId: String,
    val medName: String,
    val status: String, // TAKEN, SNOOZED, SKIPPED
    val confirmedVia: String, // wear_haptic, phone_tap, pack_scan
    val loggedAtEpochMs: Long
)

data class VitalsSnapshot(
    val avgHeartRateBpm: Int? = null,
    val restingHeartRateBpm: Int? = null,
    val avgSystolicMmHg: Int? = null,
    val avgDiastolicMmHg: Int? = null,
    val minSpo2Pct: Int? = null,
    val avgDailySteps: Int? = null,
    val sourceDevices: List<String> = emptyList()
)

data class CarePackageSummary(
    val id: String,
    val title: String,
    val clinicianName: String,
    val verificationState: VerificationState,
    val summaryPlain: String,
    val medications: List<MedicationInstruction>,
    val allergies: List<String>,
    val iceContact: String
)

data class Gs1Data(
    val raw: String,
    val gtin: String? = null,
    val expiryIso: String? = null,
    val batchLot: String? = null,
    val isExpired: Boolean = false
)

data class PharmacyScanResult(
    val verdict: PharmacyVerdict,
    val isDanger: Boolean,
    val headline: String,
    val explanation: String,
    val pharmacistQuestion: String,
    val gs1: Gs1Data? = null
)

data class DoseSafetyResult(
    val allowed: Boolean,
    val isDoubleDoseRisk: Boolean,
    val remainingQuantity: Int,
    val needsRepeatPrescription: Boolean,
    val message: String
)

data class RedFlagResult(
    val level: RedFlagLevel,
    val headline: String,
    val guidance: String,
    val callNumber: String? = null
)

object SamplePeoniesData {
    val defaultMedications = listOf(
        MedicationInstruction(
            id = "med-amlodipine-5",
            genericName = "Amlodipine",
            brandNames = listOf("Istin"),
            strengthMg = 5.0,
            dosageInstructions = "Take ONE 5mg tablet every morning with water.",
            scheduleTimes = listOf("08:00"),
            cooldownMinutes = 720,
            packQuantity = 28,
            remainingQuantity = 28,
            isHighRisk = false
        ),
        MedicationInstruction(
            id = "med-apixaban-5",
            genericName = "Apixaban",
            brandNames = listOf("Eliquis"),
            strengthMg = 5.0,
            dosageInstructions = "Take ONE 5mg tablet twice daily (08:00 & 20:00). Blood thinner.",
            scheduleTimes = listOf("08:00", "20:00"),
            cooldownMinutes = 360,
            packQuantity = 56,
            remainingQuantity = 6,
            isHighRisk = true
        )
    )

    val defaultCarePackage = CarePackageSummary(
        id = "pkg-demo-001",
        title = "Blood Pressure & Anticoagulation Review",
        clinicianName = "Dr. Priya Patel (NHS GP)",
        verificationState = VerificationState.CLINICIAN_VERIFIED,
        summaryPlain = "Home BP averaged 148/92. Start Amlodipine 5mg every morning and continue Apixaban 5mg twice daily. Strictly avoid Ibuprofen/Naproxen.",
        medications = defaultMedications,
        allergies = listOf("Penicillin"),
        iceContact = "Next of Kin • Stored offline on Peonies Watch"
    )
}
