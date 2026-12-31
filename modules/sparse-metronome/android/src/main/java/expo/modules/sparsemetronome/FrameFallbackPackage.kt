package expo.modules.sparsemetronome

import android.app.Application
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.view.Choreographer
import com.facebook.react.internal.ChoreographerProvider
import com.facebook.react.modules.core.ReactChoreographer
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package

/** Found by Expo autolinking through the "Package" file name and import. */
class FrameFallbackPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(object : ApplicationLifecycleListener {
      override fun onCreate(application: Application) {
        // React keeps the first provider it is given, and sets its own only
        // when the JS runtime starts, after the application is created.
        ReactChoreographer.initialize(FallbackChoreographerProvider)
      }
    })
}

private object FallbackChoreographerProvider : ChoreographerProvider {
  override fun getChoreographer(): ChoreographerProvider.Choreographer = FallbackChoreographer()
}

/** Created on the main thread, where both frame sources also deliver. */
private class FallbackChoreographer : ChoreographerProvider.Choreographer {
  private val display = Choreographer.getInstance()
  private val handler = Handler(Looper.getMainLooper())
  private val displayCallback = Choreographer.FrameCallback { frames.onDisplayFrame(it) }
  private val timerCallback = Runnable { frames.onTimer(System.nanoTime()) }
  private val frames: FrameFallback = FrameFallback(
    requestDisplayFrame = { display.postFrameCallback(displayCallback) },
    scheduleTimer = { delayMs -> handler.postDelayed(timerCallback, delayMs) },
    cancelTimer = { handler.removeCallbacks(timerCallback) },
  )

  // React shares one callback between all of its users, so one slot is enough.
  override fun postFrameCallback(callback: Choreographer.FrameCallback) = frames.post(callback::doFrame)

  override fun removeFrameCallback(callback: Choreographer.FrameCallback) = frames.cancel()
}
