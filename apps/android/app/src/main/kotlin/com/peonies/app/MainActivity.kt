package com.peonies.app

import android.os.Bundle
import android.speech.tts.TextToSpeech
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.MedicalInformation
import androidx.compose.material.icons.rounded.Medication
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material.icons.rounded.VolumeUp
import androidx.compose.material.icons.rounded.Watch
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.peonies.app.ai.HybridAiRepository
import com.peonies.app.ai.HybridAnswer
import com.peonies.app.vitals.HealthConnectRepository
import com.peonies.app.wear.WearEventBus
import com.peonies.app.wear.WearInboundEvent
import com.peonies.core.AdherenceLog
import com.peonies.core.PharmacySafetyEngine
import com.peonies.core.PharmacyScanResult
import com.peonies.core.RedFlagLevel
import com.peonies.core.SamplePeoniesData
import com.peonies.core.VitalsSnapshot
import kotlinx.coroutines.launch
import java.util.Locale

class MainActivity : ComponentActivity() {

    private var tts: TextToSpeech? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        tts = TextToSpeech(this) { status ->
            if (status == TextToSpeech.SUCCESS) tts?.language = Locale.UK
        }
        val aiRepo = HybridAiRepository()
        val healthRepo = HealthConnectRepository(this)

        setContent {
            MaterialTheme {
                PeoniesPhoneApp(
                    aiRepo = aiRepo,
                    healthRepo = healthRepo,
                    onSpeakFallback = { text ->
                        tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "peonies_tts")
                    }
                )
            }
        }
    }

    override fun onDestroy() {
        tts?.shutdown()
        super.onDestroy()
    }
}

@Composable
fun PeoniesPhoneApp(
    aiRepo: HybridAiRepository,
    healthRepo: HealthConnectRepository,
    onSpeakFallback: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var selectedTab by remember { mutableIntStateOf(0) }
    var carePackage by remember { mutableStateOf(SamplePeoniesData.defaultCarePackage) }
    val adherenceLogs = remember { mutableStateListOf<AdherenceLog>() }
    var vitals by remember { mutableStateOf<VitalsSnapshot?>(null) }
    var watchStatus by remember { mutableStateOf("Watch synced") }

    var voiceQuery by remember { mutableStateOf("When do I take Amlodipine?") }
    var latestAnswer by remember { mutableStateOf<HybridAnswer?>(null) }

    var scanLabel by remember { mutableStateOf("Nurofen 200mg Ibuprofen") }
    var scanBarcode by remember { mutableStateOf("") }
    var isOtcCheck by remember { mutableStateOf(true) }
    var pharmacyResult by remember { mutableStateOf<PharmacyScanResult?>(null) }
    var doseBanner by remember { mutableStateOf<String?>(null) }

    fun speak(text: String) {
        scope.launch {
            val streamed = aiRepo.streamGeminiSpeech(text)
            if (!streamed) onSpeakFallback(text)
        }
    }

    LaunchedEffect(Unit) {
        vitals = healthRepo.readSevenDaySnapshot()
        WearEventBus.events.collect { event ->
            when (event) {
                is WearInboundEvent.ConsentAccepted -> watchStatus = "Visit accepted on Watch"
                is WearInboundEvent.AudioChunkReceived -> watchStatus = "Recording · ${event.totalChunks} chunks"
                is WearInboundEvent.BookmarkTapped -> watchStatus = "Bookmark: ${event.label}"
                is WearInboundEvent.DoseConfirmed -> {
                    val med = carePackage.medications.firstOrNull { it.id == event.medId }
                    if (med != null) {
                        val safety = PharmacySafetyEngine.evaluateDoseSafety(med, adherenceLogs)
                        doseBanner = safety.message
                        if (safety.allowed) {
                            adherenceLogs.add(0, AdherenceLog("w-${System.currentTimeMillis()}", med.id, med.genericName, "TAKEN", "wear_haptic", System.currentTimeMillis()))
                        }
                    }
                }
                is WearInboundEvent.VoiceQuestionReceived -> {
                    voiceQuery = event.question
                    selectedTab = 1
                    val ans = aiRepo.answerQuestion(event.question, carePackage)
                    latestAnswer = ans
                    speak(ans.text)
                }
            }
        }
    }

    val teal = Color(0xFF0C6B68)
    val rose = Color(0xFFC8325A)
    val canvas = Color(0xFFF7F9F9)
    val ink = Color(0xFF0E1B1E)

    val navItems = listOf(
        Pair("Care", Icons.Rounded.MedicalInformation),
        Pair("Voice", Icons.Rounded.Mic),
        Pair("Pharmacy", Icons.Rounded.QrCodeScanner),
        Pair("Meds", Icons.Rounded.Medication)
    )

    Scaffold(
        containerColor = canvas,
        bottomBar = {
            NavigationBar(containerColor = Color.White) {
                navItems.forEachIndexed { idx, (label, icon) ->
                    NavigationBarItem(
                        selected = selectedTab == idx,
                        onClick = { selectedTab = idx },
                        icon = { Icon(icon, contentDescription = label) },
                        label = { Text(label) }
                    )
                }
            }
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(16.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // Minimal Header
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Peonies", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold, color = ink)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Icon(Icons.Rounded.Watch, contentDescription = null, tint = teal)
                    Text(watchStatus, style = MaterialTheme.typography.bodySmall, color = teal, fontWeight = FontWeight.Medium)
                }
            }

            when (selectedTab) {
                0 -> {
                    Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Icon(Icons.Rounded.VerifiedUser, contentDescription = null, tint = teal)
                                    Text(carePackage.title, fontWeight = FontWeight.Bold, color = ink)
                                }
                                IconButton(onClick = { speak(carePackage.summaryPlain) }) {
                                    Icon(Icons.Rounded.VolumeUp, contentDescription = "Listen", tint = teal)
                                }
                            }
                            Text(carePackage.summaryPlain, style = MaterialTheme.typography.bodyMedium, color = ink)
                        }
                    }

                    vitals?.let { v ->
                        Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(16.dp),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Column {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Icon(Icons.Rounded.Favorite, contentDescription = null, tint = rose)
                                        Text("BP", style = MaterialTheme.typography.labelSmall, color = Color.Gray)
                                    }
                                    Text("${v.avgSystolicMmHg}/${v.avgDiastolicMmHg}", fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium, color = rose)
                                }
                                Column {
                                    Text("HR", style = MaterialTheme.typography.labelSmall, color = Color.Gray)
                                    Text("${v.restingHeartRateBpm} bpm", fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium, color = ink)
                                }
                                Column {
                                    Text("SpO2", style = MaterialTheme.typography.labelSmall, color = Color.Gray)
                                    Text("${v.minSpo2Pct}%", fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium, color = teal)
                                }
                            }
                        }
                    }
                }

                1 -> {
                    Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            OutlinedTextField(
                                value = voiceQuery,
                                onValueChange = { voiceQuery = it },
                                label = { Text("Ask Peonies") },
                                modifier = Modifier.fillMaxWidth()
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(
                                    onClick = {
                                        scope.launch {
                                            val ans = aiRepo.answerQuestion(voiceQuery, carePackage)
                                            latestAnswer = ans
                                            speak(ans.text)
                                        }
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = teal)
                                ) {
                                    Icon(Icons.Rounded.Mic, contentDescription = null)
                                    Spacer(modifier = Modifier.padding(horizontal = 3.dp))
                                    Text("Ask")
                                }
                                OutlinedButton(onClick = {
                                    voiceQuery = "Severe chest pain and throat swelling"
                                    scope.launch {
                                        val ans = aiRepo.answerQuestion(voiceQuery, carePackage)
                                        latestAnswer = ans
                                        speak(ans.text)
                                    }
                                }) {
                                    Text("Test 999")
                                }
                            }
                            latestAnswer?.let { ans ->
                                val bg = if (ans.redFlag.level == RedFlagLevel.EMERGENCY_999) Color(0xFFFEE2E2) else Color(0xFFEEF4F4)
                                Surface(shape = RoundedCornerShape(12.dp), color = bg, modifier = Modifier.fillMaxWidth()) {
                                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text(ans.text, style = MaterialTheme.typography.bodyMedium, color = ink)
                                        Text(ans.modelLabel, style = MaterialTheme.typography.labelSmall, color = Color.Gray)
                                    }
                                }
                            }
                        }
                    }
                }

                2 -> {
                    Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedButton(onClick = { scanLabel = "ISTIN 5mg tablets"; scanBarcode = "(01)05012345678900(17)281231(10)B44"; isOtcCheck = false }) { Text("Istin 5mg") }
                                OutlinedButton(onClick = { scanLabel = "Amlodipine 10mg"; scanBarcode = ""; isOtcCheck = false }) { Text("10mg") }
                                OutlinedButton(onClick = { scanLabel = "Nurofen Ibuprofen"; scanBarcode = ""; isOtcCheck = true }) { Text("Ibuprofen") }
                            }
                            OutlinedTextField(
                                value = scanLabel,
                                onValueChange = { scanLabel = it },
                                label = { Text("Pack label") },
                                modifier = Modifier.fillMaxWidth()
                            )
                            Button(
                                onClick = {
                                    val res = PharmacySafetyEngine.verify(
                                        ocrLabelText = scanLabel,
                                        barcodeRaw = scanBarcode.ifBlank { null },
                                        isOtcPurchase = isOtcCheck,
                                        activeMedications = carePackage.medications,
                                        allergies = carePackage.allergies
                                    )
                                    pharmacyResult = res
                                    speak("${res.headline}. ${res.explanation}")
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = teal)
                            ) {
                                Icon(Icons.Rounded.QrCodeScanner, contentDescription = null)
                                Spacer(modifier = Modifier.padding(horizontal = 3.dp))
                                Text("Verify")
                            }
                            pharmacyResult?.let { res ->
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = if (res.isDanger) Color(0xFFFEE2E2) else Color(0xFFDCFCE7),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text(res.headline, fontWeight = FontWeight.Bold, color = ink)
                                        Text(res.explanation, style = MaterialTheme.typography.bodySmall, color = ink)
                                    }
                                }
                            }
                        }
                    }
                }

                else -> {
                    doseBanner?.let { banner ->
                        Surface(shape = RoundedCornerShape(12.dp), color = Color(0xFFEEF4F4), modifier = Modifier.fillMaxWidth()) {
                            Text(banner, modifier = Modifier.padding(12.dp), fontWeight = FontWeight.Medium, color = ink)
                        }
                    }
                    carePackage.medications.forEach { med ->
                        Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(16.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column {
                                    Text("${med.genericName} ${med.strengthMg.toInt()}${med.strengthUnit}", fontWeight = FontWeight.Bold, color = ink)
                                    Text("${med.scheduleTimes.joinToString(", ")} · ${med.remainingQuantity} left", style = MaterialTheme.typography.bodySmall, color = Color.Gray)
                                }
                                Button(
                                    onClick = {
                                        val eval = PharmacySafetyEngine.evaluateDoseSafety(med, adherenceLogs)
                                        doseBanner = eval.message
                                        if (eval.allowed) {
                                            adherenceLogs.add(0, AdherenceLog("log-${System.currentTimeMillis()}", med.id, med.genericName, "TAKEN", "phone_tap", System.currentTimeMillis()))
                                            carePackage = carePackage.copy(
                                                medications = carePackage.medications.map {
                                                    if (it.id == med.id) it.copy(remainingQuantity = eval.remainingQuantity) else it
                                                }
                                            )
                                        }
                                        speak(eval.message)
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = teal)
                                ) {
                                    Icon(Icons.Rounded.Check, contentDescription = null)
                                    Spacer(modifier = Modifier.padding(horizontal = 2.dp))
                                    Text("Taken")
                                }
                            }
                        }
                    }
                    Spacer(modifier = Modifier.height(6.dp))
                }
            }
        }
    }
}
