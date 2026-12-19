import ExpoModulesCore
import UIKit

/// Files pasted or dropped into a text field on iOS: see modules/file-receiver/index.ts.
public class FileReceiverModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FileReceiver")

    View(FileReceiverView.self) {
      Events("onFiles")
    }
  }
}

/// Wraps React Native's text field and has its files received.
class FileReceiverView: ExpoView {
  private let onFiles = EventDispatcher()

  private lazy var paste = FilePaste { [weak self] result in
    switch result {
    case .success(let file):
      let received: [String: Any?] = ["uri": file.url.absoluteString, "mime": file.mime]
      self?.onFiles(["files": [received], "error": nil])
    case .failure(let error):
      self?.onFiles(["files": [], "error": error.localizedDescription])
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    receive()
  }

  // React Native reuses its fields: one leaving the screen goes back as it came.
  override func didMoveToWindow() {
    super.didMoveToWindow()
    receive()
  }

  private func receive() {
    paste.attach(to: window == nil ? nil : Self.field(in: self))
  }

  private static func field(in view: UIView) -> UITextView? {
    if let field = view as? UITextView { return field }
    return view.subviews.lazy.compactMap { field(in: $0) }.first
  }
}
