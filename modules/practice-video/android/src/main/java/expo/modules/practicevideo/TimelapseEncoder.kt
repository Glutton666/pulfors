package expo.modules.practicevideo

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.media.Image
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaFormat
import android.media.MediaMuxer
import java.io.File
import kotlin.math.max
import kotlin.math.min

/** Encodes stills with the device's own H.264 encoder; every frame gets an exact timestamp. */
internal object TimelapseEncoder {
  private const val MIME = MediaFormat.MIMETYPE_VIDEO_AVC
  private const val WAIT_US = 10_000L
  /** About ten seconds without any codec progress. */
  private const val MAX_IDLE_WAITS = 1_000

  fun encode(frames: List<String>, fps: Int, overlayText: String?, output: File) {
    require(frames.isNotEmpty() && fps > 0) { "No timelapse frames were captured." }
    val first = BitmapFactory.decodeFile(frames.first()) ?: throw IllegalStateException("Could not read a timelapse frame.")
    // Encoders commonly need sides that are a multiple of 16.
    val width = max(16, first.width / 16 * 16)
    val height = max(16, first.height / 16 * 16)
    first.recycle()

    val format = MediaFormat.createVideoFormat(MIME, width, height).apply {
      setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
      setInteger(MediaFormat.KEY_BIT_RATE, (width * height * 5).coerceIn(1_500_000, 12_000_000))
      setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
    }
    // Lollipop refuses to look up an encoder when the format names a frame rate.
    val name = MediaCodecList(MediaCodecList.REGULAR_CODECS).findEncoderForFormat(format)
    format.setInteger(MediaFormat.KEY_FRAME_RATE, fps)
    val codec = if (name != null) MediaCodec.createByCodecName(name) else MediaCodec.createEncoderByType(MIME)
    val muxer = MediaMuxer(output.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
    val drawer = FrameDrawer(width, height, overlayText)
    try {
      codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
      codec.start()
      run(codec, muxer, drawer, frames, fps)
      codec.stop()
      muxer.stop()
    } finally {
      drawer.release()
      codec.release()
      muxer.release()
    }
  }

  private fun run(codec: MediaCodec, muxer: MediaMuxer, drawer: FrameDrawer, frames: List<String>, fps: Int) {
    val info = MediaCodec.BufferInfo()
    var next = 0
    var inputDone = false
    var track = -1
    var idleWaits = 0
    while (true) {
      var progressed = false
      if (!inputDone) {
        val index = codec.dequeueInputBuffer(WAIT_US)
        if (index >= 0) {
          progressed = true
          val timeUs = next * 1_000_000L / fps
          if (next == frames.size) {
            codec.queueInputBuffer(index, 0, 0, timeUs, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
            inputDone = true
          } else {
            // Asking for the image last matters: each request invalidates the one before.
            val capacity = codec.getInputBuffer(index)?.capacity() ?: 0
            val image = codec.getInputImage(index) ?: throw IllegalStateException("The encoder gives no writable image.")
            drawer.draw(frames[next], image)
            codec.queueInputBuffer(index, 0, capacity, timeUs, 0)
            next += 1
          }
        }
      }
      val index = codec.dequeueOutputBuffer(info, WAIT_US)
      if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
        progressed = true
        track = muxer.addTrack(codec.outputFormat)
        muxer.start()
      } else if (index >= 0) {
        progressed = true
        val isConfig = info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0
        val data = codec.getOutputBuffer(index)
        if (data != null && info.size > 0 && !isConfig && track >= 0) muxer.writeSampleData(track, data, info)
        codec.releaseOutputBuffer(index, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return
      }
      idleWaits = if (progressed) 0 else idleWaits + 1
      check(idleWaits < MAX_IDLE_WAITS) { "The video encoder stopped responding." }
    }
  }
}

/** Draws one still, letterboxed and with the caption, into an encoder image. */
private class FrameDrawer(private val width: Int, private val height: Int, private val overlayText: String?) {
  private val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
  private val canvas = Canvas(bitmap)
  private val pixels = IntArray(width * height)
  private val picturePaint = Paint(Paint.FILTER_BITMAP_FLAG)
  private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.WHITE
    typeface = Typeface.DEFAULT_BOLD
    textSize = max(14f, height * 0.035f)
  }
  private val boxPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(150, 0, 0, 0) }

  fun release() = bitmap.recycle()

  fun draw(path: String, image: Image) {
    // A still that cannot be read repeats the one before it instead of failing the video.
    BitmapFactory.decodeFile(path)?.let { still ->
      val scale = min(width.toFloat() / still.width, height.toFloat() / still.height)
      val halfWidth = still.width * scale / 2
      val halfHeight = still.height * scale / 2
      canvas.drawColor(Color.BLACK)
      canvas.drawBitmap(
        still, null,
        RectF(width / 2f - halfWidth, height / 2f - halfHeight, width / 2f + halfWidth, height / 2f + halfHeight),
        picturePaint
      )
      still.recycle()
      if (!overlayText.isNullOrBlank()) drawOverlay(overlayText)
      bitmap.getPixels(pixels, 0, width, 0, 0, width, height)
    }
    writeYuv(image)
  }

  private fun drawOverlay(text: String) {
    val padding = textPaint.textSize * 0.6f
    val available = width - padding * 4
    val measured = textPaint.measureText(text)
    val original = textPaint.textSize
    if (measured > available) textPaint.textSize = original * available / measured
    val textWidth = textPaint.measureText(text)
    val metrics = textPaint.fontMetrics
    val boxHeight = metrics.descent - metrics.ascent + padding
    val bottom = height - padding
    canvas.drawRoundRect(
      RectF(padding, bottom - boxHeight, padding * 3 + textWidth, bottom), padding / 2, padding / 2, boxPaint
    )
    canvas.drawText(text, padding * 2, bottom - padding / 2 - metrics.descent, textPaint)
    textPaint.textSize = original
  }

  /** BT.601 limited range, the default the platform assumes for encoder input. */
  private fun writeYuv(image: Image) {
    val (yPlane, uPlane, vPlane) = image.planes
    val y = yPlane.buffer
    val u = uPlane.buffer
    val v = vPlane.buffer
    val yRow = yPlane.rowStride
    val yStep = yPlane.pixelStride
    for (row in 0 until height) {
      var at = row * yRow
      var source = row * width
      for (column in 0 until width) {
        val color = pixels[source++]
        val r = color shr 16 and 0xff
        val g = color shr 8 and 0xff
        val b = color and 0xff
        y.put(at, ((66 * r + 129 * g + 25 * b + 128 shr 8) + 16).toByte())
        at += yStep
      }
    }
    for (row in 0 until height / 2) {
      var uAt = row * uPlane.rowStride
      var vAt = row * vPlane.rowStride
      var source = row * 2 * width
      for (column in 0 until width / 2) {
        val color = pixels[source]
        source += 2
        val r = color shr 16 and 0xff
        val g = color shr 8 and 0xff
        val b = color and 0xff
        u.put(uAt, ((-38 * r - 74 * g + 112 * b + 128 shr 8) + 128).toByte())
        v.put(vAt, ((112 * r - 94 * g - 18 * b + 128 shr 8) + 128).toByte())
        uAt += uPlane.pixelStride
        vAt += vPlane.pixelStride
      }
    }
  }
}
