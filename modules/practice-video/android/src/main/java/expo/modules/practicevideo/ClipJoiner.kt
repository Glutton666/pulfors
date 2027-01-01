package expo.modules.practicevideo

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.media.MediaMuxer
import java.io.File
import java.nio.ByteBuffer
import kotlin.math.max

/**
 * Copies encoded samples, so joining a minute of video takes a moment and loses
 * no quality. A cut can only begin at a key frame: the result may start up to
 * one key frame interval early, never late.
 */
internal object ClipJoiner {
  class Clip(val path: String, val startUs: Long, val endUs: Long)

  private const val DEFAULT_FRAME_US = 33_333L
  private const val DEFAULT_AUDIO_FRAME_US = 21_334L
  private const val MIN_BUFFER_BYTES = 4 * 1024 * 1024

  /** Returns the length of the joined file in milliseconds. */
  fun join(clips: List<Clip>, output: File): Long {
    require(clips.isNotEmpty()) { "No recording to join." }
    val muxer = MediaMuxer(output.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
    try {
      muxer.setOrientationHint(rotationOf(clips.first().path))
      val outputTracks = addTracks(muxer, clips.first().path)
      val hasVideo = outputTracks.containsKey(true)
      require(hasVideo) { "The recording has no video track." }
      muxer.start()
      var offsetUs = 0L
      for (clip in clips) offsetUs += append(muxer, outputTracks, clip, offsetUs)
      muxer.stop()
      return offsetUs / 1000
    } finally {
      muxer.release()
    }
  }

  /** Output track by "is video"; the camera records at most one of each kind. */
  private fun addTracks(muxer: MediaMuxer, path: String): Map<Boolean, Int> = withExtractor(path) { extractor ->
    val tracks = mutableMapOf<Boolean, Int>()
    for (index in 0 until extractor.trackCount) {
      val format = extractor.getTrackFormat(index)
      val isVideo = format.isVideo() ?: continue
      if (!tracks.containsKey(isVideo)) tracks[isVideo] = muxer.addTrack(format)
    }
    tracks
  }

  /** Returns how long the appended part is, in microseconds. */
  private fun append(muxer: MediaMuxer, outputTracks: Map<Boolean, Int>, clip: Clip, offsetUs: Long): Long =
    withExtractor(clip.path) { extractor ->
      val kinds = mutableMapOf<Int, Boolean>()
      var bufferBytes = MIN_BUFFER_BYTES
      for (index in 0 until extractor.trackCount) {
        val format = extractor.getTrackFormat(index)
        val isVideo = format.isVideo() ?: continue
        if (!outputTracks.containsKey(isVideo) || kinds.containsValue(isVideo)) continue
        kinds[index] = isVideo
        extractor.selectTrack(index)
        if (format.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) {
          bufferBytes = max(bufferBytes, format.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE))
        }
      }
      extractor.seekTo(max(0L, clip.startUs), MediaExtractor.SEEK_TO_PREVIOUS_SYNC)

      val buffer = ByteBuffer.allocateDirect(bufferBytes)
      val info = MediaCodec.BufferInfo()
      var baseUs = -1L
      // Last sample and sample length of each track, by "is video".
      val lastUs = mutableMapOf<Boolean, Long>()
      val frameUs = mutableMapOf(true to DEFAULT_FRAME_US, false to DEFAULT_AUDIO_FRAME_US)
      while (true) {
        val track = extractor.sampleTrackIndex
        if (track < 0) break
        val timeUs = extractor.sampleTime
        val isVideo = kinds[track] == true
        // Audio before the first key frame would run ahead of the picture.
        if (baseUs < 0 && isVideo) baseUs = timeUs
        if (timeUs > clip.endUs) {
          // Both tracks are interleaved within a fraction of a second.
          if (isVideo || timeUs > clip.endUs + 1_000_000) break
        } else if (baseUs >= 0 && timeUs >= baseUs) {
          val size = extractor.readSampleData(buffer, 0)
          if (size < 0) break
          val relativeUs = timeUs - baseUs
          val isKeyFrame = extractor.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0
          info.set(0, size, offsetUs + relativeUs, if (isKeyFrame) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
          muxer.writeSampleData(outputTracks.getValue(isVideo), buffer, info)
          val previousUs = lastUs[isVideo]
          if (previousUs != null && relativeUs > previousUs) frameUs[isVideo] = relativeUs - previousUs
          lastUs[isVideo] = max(previousUs ?: 0L, relativeUs)
        }
        if (!extractor.advance()) break
      }
      // The sound often ends after the picture. The next part has to start after
      // both, or the muxer refuses its first sound sample and the join fails.
      lastUs.maxOfOrNull { (isVideo, last) -> last + frameUs.getValue(isVideo) } ?: 0L
    }

  private fun rotationOf(path: String): Int {
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(path)
      return retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
    } finally {
      retriever.release()
    }
  }

  private fun <T> withExtractor(path: String, block: (MediaExtractor) -> T): T {
    val extractor = MediaExtractor()
    try {
      extractor.setDataSource(path)
      return block(extractor)
    } finally {
      extractor.release()
    }
  }

  private fun MediaFormat.isVideo(): Boolean? {
    val mime = getString(MediaFormat.KEY_MIME) ?: return null
    return if (mime.startsWith("video/")) true else if (mime.startsWith("audio/")) false else null
  }
}
