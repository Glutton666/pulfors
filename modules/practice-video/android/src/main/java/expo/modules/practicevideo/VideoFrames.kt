package expo.modules.practicevideo

import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.os.Build
import java.io.File
import kotlin.math.max
import kotlin.math.roundToInt

internal object VideoFrames {
  class Result(val files: List<File>, val durationMs: Long)

  fun extract(path: String, intervalMs: Double, offsetMs: Double, maxSize: Int, newFile: () -> File): Result {
    require(intervalMs > 0 && maxSize > 0) { "Invalid still settings." }
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(path)
      val durationMs = retriever.metadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
      val files = mutableListOf<File>()
      var atMs = max(0.0, offsetMs)
      while (atMs < durationMs) {
        frameAt(retriever, (atMs * 1000).toLong(), maxSize)?.let { bitmap ->
          val file = newFile()
          file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 85, it) }
          bitmap.recycle()
          files.add(file)
        }
        atMs += intervalMs
      }
      return Result(files, durationMs)
    } finally {
      retriever.release()
    }
  }

  private fun frameAt(retriever: MediaMetadataRetriever, timeUs: Long, maxSize: Int): Bitmap? {
    val option = MediaMetadataRetriever.OPTION_CLOSEST
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      // Android keeps the aspect ratio and applies the rotation itself.
      return retriever.getScaledFrameAtTime(timeUs, option, maxSize, maxSize)
    }
    val full = retriever.getFrameAtTime(timeUs, option) ?: return null
    val scale = maxSize.toFloat() / max(full.width, full.height)
    if (scale >= 1f) return full
    val scaled = Bitmap.createScaledBitmap(
      full, (full.width * scale).roundToInt().coerceAtLeast(1), (full.height * scale).roundToInt().coerceAtLeast(1), true
    )
    if (scaled !== full) full.recycle()
    return scaled
  }

  private fun MediaMetadataRetriever.metadata(key: Int): Long = extractMetadata(key)?.toLongOrNull() ?: 0L
}
