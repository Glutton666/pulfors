package expo.modules.sparsemetronome

/**
 * Delivers one frame at a time from the display, or from a plain timer when
 * the display goes quiet.
 *
 * React Native runs every JS timer on display frames. Some phones stop sending
 * frames to an app a few seconds after it leaves the screen, even while its
 * foreground service is playing. JS timers then never fire, and playback
 * started from the notification waits forever.
 */
internal class FrameFallback(
  private val requestDisplayFrame: () -> Unit,
  private val scheduleTimer: (delayMs: Long) -> Unit,
  private val cancelTimer: () -> Unit,
) {
  private val lock = Any()
  private var pending: ((Long) -> Unit)? = null
  private var displayFrameRequested = false
  private var displayStalled = false
  private var lastFrameNanos = Long.MIN_VALUE

  fun post(frame: (Long) -> Unit) {
    synchronized(lock) {
      pending = frame
      // An unanswered request stays queued, so the display takes over again
      // as soon as it is back.
      if (!displayFrameRequested) {
        displayFrameRequested = true
        requestDisplayFrame()
      }
      cancelTimer()
      scheduleTimer(if (displayStalled) STALLED_INTERVAL_MS else STALL_TIMEOUT_MS)
    }
  }

  fun cancel() {
    synchronized(lock) {
      pending = null
      cancelTimer()
    }
  }

  fun onDisplayFrame(frameTimeNanos: Long) = deliver(frameTimeNanos, fromDisplay = true)

  fun onTimer(nowNanos: Long) = deliver(nowNanos, fromDisplay = false)

  private fun deliver(timeNanos: Long, fromDisplay: Boolean) {
    val frame: ((Long) -> Unit)?
    val frameTime: Long
    synchronized(lock) {
      if (fromDisplay) {
        displayFrameRequested = false
        displayStalled = false
        cancelTimer()
      } else if (pending != null) {
        displayStalled = true
      }
      frame = pending
      pending = null
      // A display frame can carry a time slightly before the last timer frame.
      frameTime = maxOf(timeNanos, lastFrameNanos)
      if (frame != null) lastFrameNanos = frameTime
    }
    // Outside the lock: the frame posts the next one, under React's own lock.
    frame?.invoke(frameTime)
  }

  companion object {
    const val STALL_TIMEOUT_MS = 100L
    const val STALLED_INTERVAL_MS = 16L
  }
}
