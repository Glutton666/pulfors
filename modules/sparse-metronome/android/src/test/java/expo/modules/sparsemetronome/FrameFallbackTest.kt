package expo.modules.sparsemetronome

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FrameFallbackTest {
  private var displayRequests = 0
  private var timerDelay: Long? = null
  private val received = mutableListOf<Long>()
  private val frames = FrameFallback(
    requestDisplayFrame = { displayRequests++ },
    scheduleTimer = { timerDelay = it },
    cancelTimer = { timerDelay = null },
  )

  @Test
  fun displayFramesAreUsedWhileTheyArrive() {
    frames.post { received += it }
    assertEquals(FrameFallback.STALL_TIMEOUT_MS, timerDelay)
    frames.onDisplayFrame(10)
    assertEquals(listOf(10L), received)
    assertNull(timerDelay)
  }

  @Test
  fun timerKeepsFramesComingWhenTheDisplayStops() {
    fun loop(time: Long) { received += time; if (received.size < 3) frames.post(::loop) }
    frames.post(::loop)
    frames.onTimer(100)
    assertEquals(FrameFallback.STALLED_INTERVAL_MS, timerDelay)
    frames.onTimer(116)
    frames.onTimer(132)
    assertEquals(listOf(100L, 116L, 132L), received)
    assertEquals(1, displayRequests)
  }

  @Test
  fun displayTakesOverAgainWithoutTimeGoingBack() {
    frames.post { received += it }
    frames.onTimer(100)
    frames.post { received += it }
    frames.onDisplayFrame(95)
    frames.post { received += it }
    assertEquals(listOf(100L, 100L), received)
    assertEquals(FrameFallback.STALL_TIMEOUT_MS, timerDelay)
    assertEquals(2, displayRequests)
  }

  @Test
  fun eachFrameIsDeliveredOnceAndCancelStopsIt() {
    frames.post { received += it }
    frames.onTimer(100)
    frames.onDisplayFrame(101)
    frames.post { received += it }
    frames.cancel()
    assertNull(timerDelay)
    frames.onDisplayFrame(102)
    frames.onTimer(103)
    assertEquals(listOf(100L), received)
  }
}
