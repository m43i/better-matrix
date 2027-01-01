import AVFoundation
import ExpoModulesCore

/// Calls' native side on iOS: see modules/call-media/index.ts. libwebrtc sets up the audio
/// session itself; this routes it and runs the camera.
public class CallMediaModule: Module {
  private let camera = CallCamera()
  private let audioLock = NSLock()
  private var cue: AVAudioPlayer?
  private var ending = false
  private enum Activation { case webRTC, system }
  private var activation: Activation?
  private var routeObserver: NSObjectProtocol?

  // The native timer runs even when React Native suspends JavaScript. Only the player
  // that started it can release the route, so another call can take over immediately.
  private func stopCue() {
    cue?.stop()
    cue = nil
    if ending {
      ending = false
      switch activation {
      case .webRTC:
        _ = BMSetWebRTCAudioActive(false)
      case .system:
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
      case nil:
        break
      }
      activation = nil
      CallAudioRoutes.forget()
    }
  }

  public func definition() -> ModuleDefinition {
    Name("CallMedia")

    // A headset connecting or going, or the route chosen: the stage's audio button follows.
    Events("onAudioRoute")

    OnStartObserving {
      self.routeObserver = NotificationCenter.default.addObserver(
        forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main
      ) { [weak self] notification in
        CallAudioRoutes.changed(notification)
        self?.sendEvent("onAudioRoute", [:])
      }
    }

    OnStopObserving {
      if let observer = self.routeObserver { NotificationCenter.default.removeObserver(observer) }
      self.routeObserver = nil
    }

    OnDestroy {
      self.audioLock.withLock {
        self.ending = true
        self.stopCue()
      }
    }

    Function("playCallCue") { (wave: Data?) in
      self.audioLock.withLock {
        self.stopCue()
        guard let wave, let player = try? AVAudioPlayer(data: wave), player.play() else { return }
        self.cue = player
        DispatchQueue.main.asyncAfter(deadline: .now() + player.duration + 0.08) { [weak self, weak player] in
          guard let self, let player else { return }
          self.audioLock.withLock {
            if self.cue === player { self.stopCue() }
          }
        }
      }
    }

    Function("prepare") { () -> Bool in
      true
    }

    Function("cameras") { () -> [String] in
      self.camera.names()
    }

    Function("startCamera") { (device: String?) in
      try self.camera.start(device)
    }

    Function("stopCamera") {
      self.camera.stop()
    }

    Function("setAudioActive") { (active: Bool) in
      self.audioLock.withLock {
        self.ending = !active
        if active {
          self.stopCue()
          guard self.activation == nil else { return }
          let session = AVAudioSession.sharedInstance()
          try? session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth, .allowBluetoothA2DP])
          // Hold a balanced activation through hangup. The engine can drop its own
          // activation immediately after CallEnded, while our cue is still playing.
          if BMSetWebRTCAudioActive(true) {
            self.activation = .webRTC
          } else if (try? session.setActive(true)) != nil {
            self.activation = .system
          }
        } else if self.cue == nil {
          self.stopCue()
        }
      }
    }

    Function("audioRoutes") { () -> [[String: Any?]] in
      CallAudioRoutes.available()
    }

    Function("audioRoute") { () -> String? in
      CallAudioRoutes.current()
    }

    Function("setAudioRoute") { (id: String) in
      CallAudioRoutes.choose(id)
    }

    View(CallVideoView.self) {
      Prop("video") { (view: CallVideoView, video: Int) in
        view.setVideo(UInt64(max(video, 0)))
      }
      Prop("contain") { (view: CallVideoView, contain: Bool?) in
        view.setContain(contain ?? false)
      }
      Prop("mirror") { (view: CallVideoView, mirror: Bool?) in
        view.transform = (mirror ?? false) ? CGAffineTransform(scaleX: -1, y: 1) : .identity
      }
    }
  }
}
