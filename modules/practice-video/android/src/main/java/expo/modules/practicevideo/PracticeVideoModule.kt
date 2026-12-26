package expo.modules.practicevideo

import android.content.Context
import android.net.Uri
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class PracticeVideoClipRecord : Record {
  @Field val uri: String = ""
  @Field val startMs: Double = 0.0
  @Field val endMs: Double = 0.0
}

class PracticeVideoModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("PracticeVideo")

    AsyncFunction("extractFrames") Coroutine { uri: String, intervalMs: Double, offsetMs: Double, maxSize: Int ->
      withContext(Dispatchers.IO) {
        val result = VideoFrames.extract(localPath(uri), intervalMs, offsetMs, maxSize) { newFile("jpg") }
        mapOf(
          "frames" to result.files.map { Uri.fromFile(it).toString() },
          "durationMs" to result.durationMs.toDouble()
        )
      }
    }

    AsyncFunction("encodeFrames") Coroutine { frames: List<String>, fps: Int, overlayText: String? ->
      withContext(Dispatchers.IO) {
        val output = newFile("mp4")
        writeOrDelete(output) { TimelapseEncoder.encode(frames.map(::localPath), fps, overlayText, output) }
        Uri.fromFile(output).toString()
      }
    }

    AsyncFunction("joinClips") Coroutine { clips: List<PracticeVideoClipRecord> ->
      withContext(Dispatchers.IO) {
        val output = newFile("mp4")
        val durationMs = writeOrDelete(output) {
          ClipJoiner.join(
            clips.map { ClipJoiner.Clip(localPath(it.uri), (it.startMs * 1000).toLong(), (it.endMs * 1000).toLong()) },
            output
          )
        }
        mapOf("uri" to Uri.fromFile(output).toString(), "durationMs" to durationMs.toDouble())
      }
    }
  }

  private fun <T> writeOrDelete(output: File, write: () -> T): T =
    try {
      write()
    } catch (error: Throwable) {
      output.delete()
      throw error
    }

  private fun newFile(extension: String): File {
    val directory = File(context.cacheDir, "practice-video").apply { mkdirs() }
    return File(directory, "${UUID.randomUUID()}.$extension")
  }

  private fun localPath(uri: String): String {
    val parsed = Uri.parse(uri)
    val path = if (parsed.scheme == null || parsed.scheme == "file") parsed.path else null
    require(!path.isNullOrEmpty()) { "Only local files are supported." }
    return path
  }
}
