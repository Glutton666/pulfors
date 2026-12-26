import AVFoundation
import ExpoModulesCore
import UIKit

struct PracticeVideoClipRecord: Record {
  @Field var uri: String = ""
  @Field var startMs: Double = 0
  @Field var endMs: Double = 0
}

private func videoError(_ message: String) -> NSError {
  NSError(domain: "PracticeVideo", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
}

public final class PracticeVideoModule: Module {
  private let queue = DispatchQueue(label: "expo.modules.practicevideo", qos: .utility)

  public func definition() -> ModuleDefinition {
    Name("PracticeVideo")

    AsyncFunction("extractFrames") { (uri: String, intervalMs: Double, offsetMs: Double, maxSize: Int) -> [String: Any] in
      try self.extractFrames(uri: uri, intervalMs: intervalMs, offsetMs: offsetMs, maxSize: maxSize)
    }.runOnQueue(queue)

    AsyncFunction("encodeFrames") { (frames: [String], fps: Int, overlayText: String?) -> String in
      let output = try self.newFile("mp4")
      do {
        try self.encodeFrames(try frames.map(self.localURL), fps: fps, overlayText: overlayText, output: output)
      } catch {
        try? FileManager.default.removeItem(at: output)
        throw error
      }
      return output.absoluteString
    }.runOnQueue(queue)

    AsyncFunction("joinClips") { (clips: [PracticeVideoClipRecord], promise: Promise) in
      do {
        try self.joinClips(clips, promise: promise)
      } catch {
        promise.reject("ERR_PRACTICE_VIDEO", error.localizedDescription)
      }
    }.runOnQueue(queue)
  }

  private func newFile(_ pathExtension: String) throws -> URL {
    let caches = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    let directory = caches.appendingPathComponent("practice-video", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    return directory.appendingPathComponent(UUID().uuidString).appendingPathExtension(pathExtension)
  }

  private func localURL(_ uri: String) throws -> URL {
    if uri.hasPrefix("/") { return URL(fileURLWithPath: uri) }
    guard let url = URL(string: uri), url.isFileURL else { throw videoError("Only local files are supported.") }
    return url
  }

  // MARK: Stills

  private func extractFrames(uri: String, intervalMs: Double, offsetMs: Double, maxSize: Int) throws -> [String: Any] {
    guard intervalMs > 0, maxSize > 0 else { throw videoError("Invalid still settings.") }
    let asset = AVURLAsset(url: try localURL(uri))
    let durationMs = CMTimeGetSeconds(asset.duration) * 1000
    guard durationMs.isFinite, durationMs > 0 else { throw videoError("The recording is empty.") }
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.maximumSize = CGSize(width: maxSize, height: maxSize)
    generator.requestedTimeToleranceBefore = CMTime(value: 100, timescale: 1000)
    generator.requestedTimeToleranceAfter = CMTime(value: 100, timescale: 1000)
    var frames: [String] = []
    var atMs = max(0, offsetMs)
    while atMs < durationMs {
      try autoreleasepool {
        let time = CMTime(value: CMTimeValue(atMs), timescale: 1000)
        // One unreadable moment must not cost the rest of the timelapse.
        if let image = try? generator.copyCGImage(at: time, actualTime: nil),
           let data = UIImage(cgImage: image).jpegData(compressionQuality: 0.85) {
          let file = try newFile("jpg")
          try data.write(to: file)
          frames.append(file.absoluteString)
        }
      }
      atMs += intervalMs
    }
    return ["frames": frames, "durationMs": durationMs]
  }

  // MARK: Timelapse

  private func encodeFrames(_ frames: [URL], fps: Int, overlayText: String?, output: URL) throws {
    guard fps > 0, let first = frames.lazy.compactMap({ UIImage(contentsOfFile: $0.path)?.cgImage }).first else {
      throw videoError("No timelapse frames were captured.")
    }
    let width = max(16, first.width / 16 * 16)
    let height = max(16, first.height / 16 * 16)
    let writer = try AVAssetWriter(outputURL: output, fileType: .mp4)
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: width,
      AVVideoHeightKey: height
    ])
    input.expectsMediaDataInRealTime = false
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
      kCVPixelBufferWidthKey as String: width,
      kCVPixelBufferHeightKey as String: height
    ])
    guard writer.canAdd(input) else { throw videoError("This device cannot encode the timelapse.") }
    writer.add(input)
    guard writer.startWriting() else { throw writer.error ?? videoError("Timelapse encoding did not start.") }
    writer.startSession(atSourceTime: .zero)

    var picture = first
    for (index, frame) in frames.enumerated() {
      try autoreleasepool {
        while !input.isReadyForMoreMediaData {
          guard writer.status == .writing else { throw writer.error ?? videoError("Timelapse encoding stopped.") }
          Thread.sleep(forTimeInterval: 0.005)
        }
        // A still that cannot be read repeats the one before it.
        if let next = UIImage(contentsOfFile: frame.path)?.cgImage { picture = next }
        guard let pool = adaptor.pixelBufferPool else { throw videoError("No video buffers are available.") }
        var created: CVPixelBuffer?
        CVPixelBufferPoolCreatePixelBuffer(nil, pool, &created)
        guard let buffer = created else { throw videoError("No video buffers are available.") }
        draw(picture, overlayText: overlayText, into: buffer, width: width, height: height)
        let time = CMTime(value: CMTimeValue(index), timescale: CMTimeScale(fps))
        guard adaptor.append(buffer, withPresentationTime: time) else {
          throw writer.error ?? videoError("Timelapse encoding stopped.")
        }
      }
    }
    input.markAsFinished()
    let finished = DispatchSemaphore(value: 0)
    writer.finishWriting { finished.signal() }
    finished.wait()
    guard writer.status == .completed else { throw writer.error ?? videoError("Timelapse encoding failed.") }
  }

  private func draw(_ image: CGImage, overlayText: String?, into buffer: CVPixelBuffer, width: Int, height: Int) {
    CVPixelBufferLockBaseAddress(buffer, [])
    defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
    guard let context = CGContext(
      data: CVPixelBufferGetBaseAddress(buffer), width: width, height: height, bitsPerComponent: 8,
      bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: CGColorSpaceCreateDeviceRGB(),
      bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
    ) else { return }
    let size = CGSize(width: width, height: height)
    context.setFillColor(UIColor.black.cgColor)
    context.fill(CGRect(origin: .zero, size: size))
    let scale = min(size.width / CGFloat(image.width), size.height / CGFloat(image.height))
    let fitted = CGSize(width: CGFloat(image.width) * scale, height: CGFloat(image.height) * scale)
    context.draw(image, in: CGRect(
      x: (size.width - fitted.width) / 2, y: (size.height - fitted.height) / 2,
      width: fitted.width, height: fitted.height
    ))
    guard let text = overlayText, !text.isEmpty else { return }

    // UIKit text needs a top-left origin.
    context.translateBy(x: 0, y: size.height)
    context.scaleBy(x: 1, y: -1)
    UIGraphicsPushContext(context)
    defer { UIGraphicsPopContext() }
    var font = UIFont.boldSystemFont(ofSize: max(14, size.height * 0.036))
    var textSize = (text as NSString).size(withAttributes: [.font: font])
    let available = size.width - 32 - font.pointSize * 1.6
    if textSize.width > available {
      font = UIFont.boldSystemFont(ofSize: font.pointSize * available / textSize.width)
      textSize = (text as NSString).size(withAttributes: [.font: font])
    }
    let padX = font.pointSize * 0.8
    let padY = font.pointSize * 0.45
    let box = CGRect(
      x: 16, y: size.height - 16 - textSize.height - padY * 2,
      width: textSize.width + padX * 2, height: textSize.height + padY * 2
    )
    UIColor(red: 10 / 255, green: 12 / 255, blue: 16 / 255, alpha: 0.72).setFill()
    UIBezierPath(rect: box).fill()
    (text as NSString).draw(
      at: CGPoint(x: box.minX + padX, y: box.minY + padY),
      withAttributes: [.font: font, .foregroundColor: UIColor.white]
    )
  }

  // MARK: Replay clip

  private func joinClips(_ clips: [PracticeVideoClipRecord], promise: Promise) throws {
    let composition = AVMutableComposition()
    guard let videoTrack = composition.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid) else {
      throw videoError("Could not prepare the replay.")
    }
    var audioTrack: AVMutableCompositionTrack?
    var cursor = CMTime.zero
    for clip in clips {
      let asset = AVURLAsset(url: try localURL(clip.uri))
      guard let video = asset.tracks(withMediaType: .video).first else { continue }
      let start = CMTime(value: CMTimeValue(max(0, clip.startMs)), timescale: 1000)
      let end = CMTimeMinimum(CMTime(value: CMTimeValue(max(0, clip.endMs)), timescale: 1000), video.timeRange.end)
      guard CMTimeCompare(end, start) > 0 else { continue }
      let range = CMTimeRange(start: start, end: end)
      if CMTimeCompare(cursor, .zero) == 0 { videoTrack.preferredTransform = video.preferredTransform }
      try videoTrack.insertTimeRange(range, of: video, at: cursor)
      if let audio = asset.tracks(withMediaType: .audio).first {
        if audioTrack == nil {
          audioTrack = composition.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)
        }
        // The picture alone is still a useful replay.
        try? audioTrack?.insertTimeRange(range, of: audio, at: cursor)
      }
      cursor = CMTimeAdd(cursor, range.duration)
    }
    guard CMTimeCompare(cursor, .zero) > 0 else { throw videoError("No recording to join.") }
    guard let export = AVAssetExportSession(asset: composition, presetName: AVAssetExportPresetHighestQuality) else {
      throw videoError("Could not prepare the replay.")
    }
    let output = try newFile("mp4")
    let durationMs = CMTimeGetSeconds(cursor) * 1000
    export.outputURL = output
    export.outputFileType = .mp4
    export.exportAsynchronously {
      if export.status == .completed {
        promise.resolve(["uri": output.absoluteString, "durationMs": durationMs])
      } else {
        try? FileManager.default.removeItem(at: output)
        promise.reject("ERR_PRACTICE_VIDEO", export.error?.localizedDescription ?? "Could not prepare the replay.")
      }
    }
  }
}
