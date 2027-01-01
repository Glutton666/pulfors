package expo.modules.audiointerruptions

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.AudioPlaybackConfiguration
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.annotation.RequiresApi
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.Executor

/**
 * Reports calls and alarms while the metronome plays, and earphones that are
 * unplugged or lost, so that the sound does not jump to the speaker. It takes no audio focus:
 * the metronome is meant to sound together with music, and without focus the
 * system never tells an app about a call.
 */
class AudioInterruptionsModule : Module() {
  private val handler = Handler(Looper.getMainLooper())
  private val audioManager: AudioManager
    get() = (appContext.reactContext ?: throw Exceptions.ReactContextLost())
      .getSystemService(Context.AUDIO_SERVICE) as AudioManager

  private var watching = false
  private var interrupted = false
  private var alertPlaying = false
  private var playbackCallback: Any? = null
  private var modeListener: Any? = null
  private val noisyReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      if (watching && intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
        sendEvent(EVENT, mapOf("type" to "outputLost"))
      }
    }
  }
  /** The context that holds the receiver; null while it is not registered. */
  private var noisyContext: Context? = null
  private val checkMode = object : Runnable {
    override fun run() {
      update()
      handler.postDelayed(this, MODE_CHECK_MS)
    }
  }
  private val reportEnd = Runnable {
    interrupted = false
    sendEvent(EVENT, mapOf("type" to "ended"))
  }

  override fun definition() = ModuleDefinition {
    Name("AudioInterruptions")
    Events(EVENT)
    Function("start") { handler.post { startWatching() }; Unit }
    Function("stop") { handler.post { stopWatching() }; Unit }
    OnDestroy { handler.post { stopWatching() } }
  }

  private fun startWatching() {
    if (watching) return
    watching = true
    registerNoisyReceiver()
    val manager = audioManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val callback = PlaybackCallback { configs ->
        alertPlaying = configs.any { it.audioAttributes.usage in ALERT_USAGES }
        update()
      }
      playbackCallback = callback
      manager.registerAudioPlaybackCallback(callback, handler)
      alertPlaying = manager.activePlaybackConfigurations.any { it.audioAttributes.usage in ALERT_USAGES }
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val listener = AudioManager.OnModeChangedListener { update() }
      modeListener = listener
      manager.addOnModeChangedListener(Executor { handler.post(it) }, listener)
      update()
    } else {
      handler.post(checkMode)
    }
  }

  private fun registerNoisyReceiver() {
    val context = appContext.reactContext?.applicationContext ?: return
    val filter = IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      context.registerReceiver(noisyReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      context.registerReceiver(noisyReceiver, filter)
    }
    noisyContext = context
  }

  private fun stopWatching() {
    if (!watching) return
    watching = false
    noisyContext?.unregisterReceiver(noisyReceiver)
    noisyContext = null
    handler.removeCallbacks(checkMode)
    handler.removeCallbacks(reportEnd)
    val manager = audioManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      (playbackCallback as? AudioManager.AudioPlaybackCallback)?.let(manager::unregisterAudioPlaybackCallback)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      (modeListener as? AudioManager.OnModeChangedListener)?.let(manager::removeOnModeChangedListener)
    }
    playbackCallback = null
    modeListener = null
    alertPlaying = false
    interrupted = false
  }

  private fun update() {
    if (!watching) return
    // A phone call is not a playback of its own; only the audio mode shows it.
    val active = alertPlaying || audioManager.mode in CALL_MODES
    handler.removeCallbacks(reportEnd)
    if (active) {
      if (!interrupted) {
        interrupted = true
        sendEvent(EVENT, mapOf("type" to "began"))
      }
    } else if (interrupted) {
      // Ringing, answering and a repeating alarm leave short gaps.
      handler.postDelayed(reportEnd, END_DELAY_MS)
    }
  }

  @RequiresApi(Build.VERSION_CODES.O)
  private class PlaybackCallback(
    private val onChanged: (List<AudioPlaybackConfiguration>) -> Unit
  ) : AudioManager.AudioPlaybackCallback() {
    override fun onPlaybackConfigChanged(configs: MutableList<AudioPlaybackConfiguration>) = onChanged(configs)
  }

  private companion object {
    const val EVENT = "onInterruption"
    const val MODE_CHECK_MS = 500L
    const val END_DELAY_MS = 1_000L
    val ALERT_USAGES = setOf(
      AudioAttributes.USAGE_ALARM,
      AudioAttributes.USAGE_NOTIFICATION_RINGTONE,
      AudioAttributes.USAGE_VOICE_COMMUNICATION
    )
    val CALL_MODES = setOf(
      AudioManager.MODE_RINGTONE,
      AudioManager.MODE_IN_CALL,
      AudioManager.MODE_IN_COMMUNICATION
    )
  }
}
