import AVFoundation
import ExpoModulesCore

/// Real interruptions only (calls, alarms, Siri). Opening Control Center or
/// locking the phone also makes an app inactive, but does not stop its sound.
public final class AudioInterruptionsModule: Module {
  private var observer: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("AudioInterruptions")
    Events("onInterruption")

    Function("start") {
      guard self.observer == nil else { return }
      self.observer = NotificationCenter.default.addObserver(
        forName: AVAudioSession.interruptionNotification, object: nil, queue: .main
      ) { [weak self] notification in
        self?.handle(notification)
      }
    }

    Function("stop") {
      self.removeObserver()
    }

    OnDestroy {
      self.removeObserver()
    }
  }

  private func removeObserver() {
    if let observer { NotificationCenter.default.removeObserver(observer) }
    observer = nil
  }

  private func handle(_ notification: Notification) {
    guard let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
          let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
    switch type {
    case .began:
      sendEvent("onInterruption", ["type": "began"])
    case .ended:
      // expo-audio reactivates the audio session on this same notification.
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
        self?.sendEvent("onInterruption", ["type": "ended"])
      }
    @unknown default:
      break
    }
  }
}
