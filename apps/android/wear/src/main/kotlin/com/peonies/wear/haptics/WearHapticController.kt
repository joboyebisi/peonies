package com.peonies.wear.haptics

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

/**
 * Distinct Wear OS tactile haptic vocabulary so patients recognize alerts without looking.
 */
class WearHapticController(private val context: Context) {

    private fun vibrator(): Vibrator? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }

    /** Gentle double pulse for scheduled routine medication reminder. */
    fun buzzRoutineDoseReminder() {
        vibrator()?.vibrate(
            VibrationEffect.createWaveform(longArrayOf(0, 140, 110, 140), intArrayOf(0, 170, 0, 170), -1)
        )
    }

    /** Crisp escalating 3-pulse warning for missed medication window or double-dose alert. */
    fun buzzUrgentAlert() {
        vibrator()?.vibrate(
            VibrationEffect.createWaveform(longArrayOf(0, 200, 90, 200, 90, 260), intArrayOf(0, 200, 0, 230, 0, 255), -1)
        )
    }

    /** Single reassuring confirmation tick when dose logged or bookmark dropped. */
    fun buzzConfirmationTick() {
        vibrator()?.vibrate(VibrationEffect.createOneShot(65L, 180))
    }
}
