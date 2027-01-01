package expo.modules.sparsemetronome

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.os.PowerManager

/** What the system media card shows. JS owns the metronome and supplies this. */
data class MediaControls(
  val title: String,
  val subtitle: String,
  val playing: Boolean,
  val canAdjustBpm: Boolean,
  val playLabel: String,
  val pauseLabel: String,
  val slowerLabel: String,
  val fasterLabel: String
)

/**
 * Keeps the existing Expo Audio output alive in the background.
 * The actual click/rendered/silent players stay owned by JS, not this service.
 *
 * With MediaControls set, its single notification is the system media card for
 * the metronome. The card describes the metronome itself, never a player: the
 * silent helper players must not appear as media. Without MediaControls it
 * stays a plain service notification.
 */
class BackgroundPlaybackService : Service() {
  private var foreground = false
  private var wakeLock: PowerManager.WakeLock? = null
  private var mediaSession: MediaSession? = null
  private val artwork: Bitmap by lazy { renderAppIcon() }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent == null) {
      stopSelfResult(startId)
      return START_NOT_STICKY
    }
    if (intent.getStringExtra("command") == COMMAND_MEDIA_CONTROL) {
      handleControl(intent.getStringExtra("control").orEmpty())
      if (!hasOwners()) stopSelfResult(startId)
      return START_NOT_STICKY
    }
    val owner = intent.getStringExtra("sessionId").orEmpty()
    val acquiring = intent.getStringExtra("command") == "acquireBackground"
    try {
      // Even a canceled startForegroundService request must fulfill Android's
      // foreground-start deadline before it is immediately stopped.
      if (acquiring || hasOwners()) ensureForeground()
      if (hasOwners()) {
        if (wakeLock == null) {
          wakeLock = (getSystemService(POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "$packageName:BackgroundPlayback")
            .apply { setReferenceCounted(false) }
        }
        if (wakeLock?.isHeld != true) wakeLock?.acquire()
      }
      if (acquiring && !containsOwner(owner)) {
        reply(intent, false, "CANCELED", "Background playback acquisition was canceled.")
      } else {
        reply(intent, true)
      }
    } catch (error: Exception) {
      unregisterOwner(owner)
      reply(intent, false, "FOREGROUND_SERVICE_START_FAILED", error.message)
    }
    if (!hasOwners()) {
      releaseResources()
      stopSelfResult(startId)
    }
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    releaseResources()
    if (instance === this) instance = null
    super.onDestroy()
  }

  private fun ensureForeground() {
    if (foreground) return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      (getSystemService(NOTIFICATION_SERVICE) as NotificationManager)
        .createNotificationChannel(
          NotificationChannel(CHANNEL_ID, "Background playback", NotificationManager.IMPORTANCE_LOW)
            .apply { setShowBadge(false) }
        )
    }
    val notification = buildNotification()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
    foreground = true
  }

  private fun buildNotification(): Notification {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
      ?: Intent().setPackage(packageName)
    val pendingIntent = PendingIntent.getActivity(
      this, 0, launchIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }
    builder
      .setSmallIcon(smallIcon())
      .setContentIntent(pendingIntent)
      .setOnlyAlertOnce(true)
    val controls = mediaControls
    if (controls == null) {
      releaseMediaSession()
      return builder
        .setContentTitle(applicationInfo.loadLabel(packageManager))
        .setContentText("Background playback enabled")
        .setCategory(Notification.CATEGORY_SERVICE)
        .setOngoing(true)
        .build()
    }

    // Android 13+ draws the buttons from the session, older versions from the
    // notification actions, so both describe the same controls.
    val session = updateMediaSession(controls)
    if (controls.canAdjustBpm) {
      builder.addAction(action(R.drawable.pulfors_media_slower, controls.slowerLabel, CONTROL_BPM_DOWN))
    }
    builder.addAction(
      if (controls.playing) action(R.drawable.pulfors_media_pause, controls.pauseLabel, CONTROL_PAUSE)
      else action(R.drawable.pulfors_media_play, controls.playLabel, CONTROL_PLAY)
    )
    if (controls.canAdjustBpm) {
      builder.addAction(action(R.drawable.pulfors_media_faster, controls.fasterLabel, CONTROL_BPM_UP))
    }
    val style = Notification.MediaStyle().setMediaSession(session.sessionToken)
    if (controls.canAdjustBpm) style.setShowActionsInCompactView(0, 1, 2)
    else style.setShowActionsInCompactView(0)
    return builder
      .setContentTitle(controls.title)
      .setContentText(controls.subtitle)
      .setLargeIcon(artwork)
      .setCategory(Notification.CATEGORY_TRANSPORT)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setShowWhen(false)
      .setOngoing(controls.playing)
      .setDeleteIntent(controlIntent(CONTROL_DISMISS))
      .setStyle(style)
      .build()
  }

  private fun updateMediaSession(controls: MediaControls): MediaSession {
    val session = mediaSession ?: MediaSession(this, "PulForsMetronome").also {
      it.setCallback(object : MediaSession.Callback() {
        override fun onPlay() = handleControl(CONTROL_PLAY)
        override fun onPause() = handleControl(CONTROL_PAUSE)
        override fun onStop() = handleControl(CONTROL_PAUSE)
        override fun onCustomAction(action: String, extras: Bundle?) = handleControl(action)
      })
      mediaSession = it
    }
    // No duration and no position: a metronome loop has no progress to show.
    session.setMetadata(
      MediaMetadata.Builder()
        .putString(MediaMetadata.METADATA_KEY_TITLE, controls.title)
        .putString(MediaMetadata.METADATA_KEY_ARTIST, controls.subtitle)
        .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artwork)
        .build()
    )
    val state = PlaybackState.Builder()
      .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE)
      .setState(
        if (controls.playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
        PlaybackState.PLAYBACK_POSITION_UNKNOWN,
        if (controls.playing) 1f else 0f
      )
    if (controls.canAdjustBpm) {
      state.addCustomAction(CONTROL_BPM_DOWN, controls.slowerLabel, R.drawable.pulfors_media_slower)
      state.addCustomAction(CONTROL_BPM_UP, controls.fasterLabel, R.drawable.pulfors_media_faster)
    }
    session.setPlaybackState(state.build())
    if (!session.isActive) session.isActive = true
    return session
  }

  /**
   * Shows the pressed state at once, as a music player does, and hands the
   * command to JS. JS reports back when the outcome differs.
   */
  private fun handleControl(control: String) {
    val controls = mediaControls ?: return
    val listener = onMediaControl ?: return
    if (control == CONTROL_PLAY || control == CONTROL_PAUSE) {
      setMediaControls(controls.copy(playing = control == CONTROL_PLAY))
    }
    listener(control)
  }

  private fun refreshNotification() {
    if (!foreground) return
    (getSystemService(NOTIFICATION_SERVICE) as NotificationManager)
      .notify(NOTIFICATION_ID, buildNotification())
  }

  private fun controlIntent(control: String): PendingIntent = PendingIntent.getService(
    this,
    control.hashCode(),
    Intent(this, BackgroundPlaybackService::class.java)
      .setAction("$packageName.MEDIA_CONTROL.$control")
      .putExtra("command", COMMAND_MEDIA_CONTROL)
      .putExtra("control", control),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
  )

  private fun action(icon: Int, label: String, control: String): Notification.Action =
    Notification.Action.Builder(Icon.createWithResource(this, icon), label, controlIntent(control)).build()

  /** The monochrome icon from the expo-notifications config, if this build has it. */
  private fun smallIcon(): Int =
    resources.getIdentifier("notification_icon", "drawable", packageName)
      .takeIf { it != 0 } ?: applicationInfo.icon

  private fun renderAppIcon(): Bitmap {
    val bitmap = Bitmap.createBitmap(ARTWORK_SIZE_PX, ARTWORK_SIZE_PX, Bitmap.Config.ARGB_8888)
    // The launcher entry carries the icon colour the user chose; the application itself does not.
    val launcher = packageManager.getLaunchIntentForPackage(packageName)?.component
    val icon = launcher?.let { runCatching { packageManager.getActivityIcon(it) }.getOrNull() }
      ?: applicationInfo.loadIcon(packageManager)
    icon.apply {
      setBounds(0, 0, ARTWORK_SIZE_PX, ARTWORK_SIZE_PX)
      draw(Canvas(bitmap))
    }
    return bitmap
  }

  private fun releaseMediaSession() {
    mediaSession?.apply {
      isActive = false
      release()
    }
    mediaSession = null
  }

  private fun releaseResources() {
    if (wakeLock?.isHeld == true) wakeLock?.release()
    wakeLock = null
    releaseMediaSession()
    if (foreground) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        stopForeground(STOP_FOREGROUND_REMOVE)
      } else {
        @Suppress("DEPRECATION")
        stopForeground(true)
      }
      foreground = false
    }
  }

  private fun reply(intent: Intent, success: Boolean, code: String? = null, message: String? = null) {
    val action = intent.getStringExtra("replyAction") ?: return
    sendBroadcast(
      Intent(action).setPackage(packageName)
        .putExtra("requestId", intent.getStringExtra("requestId"))
        .putExtra("sessionId", intent.getStringExtra("sessionId"))
        .putExtra("status", if (intent.getStringExtra("command") == "acquireBackground") "started" else "stopped")
        .putExtra("success", success)
        .putExtra("code", code)
        .putExtra("message", message)
    )
  }

  companion object {
    private const val CHANNEL_ID = "metronome_background_playback"
    private const val NOTIFICATION_ID = 7392
    private const val ARTWORK_SIZE_PX = 256
    private const val COMMAND_MEDIA_CONTROL = "mediaControl"
    const val CONTROL_PLAY = "PLAY"
    const val CONTROL_PAUSE = "PAUSE"
    const val CONTROL_BPM_DOWN = "BPM_DOWN"
    const val CONTROL_BPM_UP = "BPM_UP"
    const val CONTROL_DISMISS = "DISMISS"

    private var instance: BackgroundPlaybackService? = null
    private var mediaControls: MediaControls? = null
    /** Receives card and headset commands. Main queue only, like the owners. */
    var onMediaControl: ((String) -> Unit)? = null

    /** Null returns the running service to its plain notification. */
    fun setMediaControls(next: MediaControls?) {
      if (mediaControls == next) return
      mediaControls = next
      instance?.refreshNotification()
    }

    // Accessed exclusively on Android's main queue. Desired ownership is set
    // before dispatching service intents, so a late acquire cannot undo release.
    private val owners = mutableSetOf<String>()
    fun registerOwner(owner: String) { owners.add(owner) }
    fun unregisterOwner(owner: String) { owners.remove(owner) }
    private fun containsOwner(owner: String) = owners.contains(owner)
    private fun hasOwners() = owners.isNotEmpty()
  }
}