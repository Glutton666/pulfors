package expo.modules.appleft

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.media.AudioManager
import android.os.PowerManager
import android.view.View
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/** Long enough for a dialog or picker to be on top; Android may freeze the app after about 10 s. */
private const val SETTLE_MS = 1500L

class AppLeftModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AppLeft")

    AsyncFunction("confirm") Coroutine { ->
      withContext(Dispatchers.Main) {
        // JavaScript timers stop in the background, so the wait has to be here.
        delay(SETTLE_MS)
        appContext.currentActivity?.let(::hasLeft) ?: false
      }
    }
  }

  private fun hasLeft(activity: Activity): Boolean {
    // A permission question only covers the screen; it stays visible below.
    if (activity.window.decorView.windowVisibility == View.VISIBLE) return false
    val power = activity.getSystemService(Context.POWER_SERVICE) as PowerManager
    if (!power.isInteractive) return false
    val audio = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    if (audio.isMusicActive) return false
    // A recording makes no sound, and closing the screen would lose it.
    if (audio.activeRecordingConfigurations.isNotEmpty()) return false
    // A picker that will return a result sits on top in our own task.
    val manager = activity.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    val top = manager.appTasks.firstOrNull()?.taskInfo?.topActivity
    return top != null && top.packageName == activity.packageName &&
      top.className.substringAfterLast('.').startsWith("MainActivity")
  }
}
