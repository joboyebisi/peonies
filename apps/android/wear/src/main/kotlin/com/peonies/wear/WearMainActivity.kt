package com.peonies.wear

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Bookmark
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.LocalHospital
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.ChipDefaults
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Scaffold
import androidx.wear.compose.material.Text
import androidx.wear.compose.material.TimeText
import com.peonies.core.AdherenceLog
import com.peonies.core.PharmacySafetyEngine
import com.peonies.core.SamplePeoniesData
import com.peonies.wear.audio.WearAudioCaptureManager
import com.peonies.wear.haptics.WearHapticController

class WearMainActivity : ComponentActivity() {

    private val requestMicPermission = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) {}

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestMicPermission.launch(Manifest.permission.RECORD_AUDIO)
        }
        val haptics = WearHapticController(this)

        setContent {
            val scope = rememberCoroutineScope()
            val captureManager = remember { WearAudioCaptureManager(this, scope) }
            MaterialTheme {
                PeoniesWearScreen(
                    captureManager = captureManager,
                    haptics = haptics
                )
            }
        }
    }
}

@Composable
fun PeoniesWearScreen(
    captureManager: WearAudioCaptureManager,
    haptics: WearHapticController
) {
    var isRecording by remember { mutableStateOf(false) }
    var chunksSent by remember { mutableIntStateOf(0) }
    var statusLine by remember { mutableStateOf("74 bpm · 97%") }
    val logs = remember { mutableStateListOf<AdherenceLog>() }
    val meds = SamplePeoniesData.defaultMedications

    Scaffold(timeText = { TimeText() }) {
        ScalingLazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .background(Color(0xFF081012))
                .padding(horizontal = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            item {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("Peonies", color = Color(0xFF5EEAD4), fontWeight = FontWeight.Bold)
                    Text(
                        statusLine,
                        color = Color(0xFFCBD5E1),
                        textAlign = TextAlign.Center,
                        style = MaterialTheme.typography.caption2
                    )
                }
            }

            item {
                Chip(
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        if (isRecording) {
                            captureManager.stopCapture()
                            isRecording = false
                            statusLine = "Saved $chunksSent chunks"
                            haptics.buzzConfirmationTick()
                        } else {
                            isRecording = true
                            chunksSent = 0
                            haptics.buzzConfirmationTick()
                            captureManager.startLiveCapture(
                                initiatedBy = "patient_watch",
                                onChunkSent = { chunksSent = it; statusLine = "Recording · $it" },
                                onStatusChange = { statusLine = it }
                            )
                        }
                    },
                    colors = ChipDefaults.chipColors(
                        backgroundColor = if (isRecording) Color(0xFFC8325A) else Color(0xFF0C6B68)
                    ),
                    icon = { Icon(if (isRecording) Icons.Rounded.Stop else Icons.Rounded.Mic, contentDescription = null) },
                    label = { Text(if (isRecording) "Stop visit" else "Record visit") }
                )
            }

            if (isRecording) {
                item {
                    Chip(
                        modifier = Modifier.fillMaxWidth(),
                        onClick = {
                            captureManager.sendBookmark("Watch tap #$chunksSent")
                            haptics.buzzConfirmationTick()
                            statusLine = "Bookmark saved"
                        },
                        colors = ChipDefaults.chipColors(backgroundColor = Color(0xFF1E293B)),
                        icon = { Icon(Icons.Rounded.Bookmark, contentDescription = null) },
                        label = { Text("Bookmark") }
                    )
                }
            }

            item {
                val med = meds[0]
                Chip(
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        val eval = PharmacySafetyEngine.evaluateDoseSafety(med, logs)
                        if (eval.allowed) {
                            logs.add(0, AdherenceLog("w-${System.currentTimeMillis()}", med.id, med.genericName, "TAKEN", "wear_haptic", System.currentTimeMillis()))
                            captureManager.sendDoseConfirmed(med.id)
                            haptics.buzzConfirmationTick()
                            statusLine = "Taken: ${med.genericName}"
                        } else {
                            haptics.buzzUrgentAlert()
                            statusLine = "Already taken"
                        }
                    },
                    colors = ChipDefaults.chipColors(backgroundColor = Color(0xFF134E4A)),
                    icon = { Icon(Icons.Rounded.Check, contentDescription = null) },
                    label = { Text("Amlodipine 5mg") },
                    secondaryLabel = { Text("08:00 · Tap taken") }
                )
            }

            item {
                Chip(
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        haptics.buzzRoutineDoseReminder()
                        statusLine = "Haptic pulse sent"
                    },
                    colors = ChipDefaults.chipColors(backgroundColor = Color(0xFF1E293B)),
                    icon = { Icon(Icons.Rounded.NotificationsActive, contentDescription = null) },
                    label = { Text("Haptic alert") }
                )
            }

            item {
                Chip(
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        haptics.buzzUrgentAlert()
                        statusLine = "Apixaban · Penicillin allergy"
                    },
                    colors = ChipDefaults.chipColors(backgroundColor = Color(0xFF881337)),
                    icon = { Icon(Icons.Rounded.LocalHospital, contentDescription = null) },
                    label = { Text("Emergency ICE") },
                    secondaryLabel = { Text("Blood thinner · Allergy") }
                )
            }
        }
    }
}
