import ExpoModulesCore
import UIKit
import UniformTypeIdentifiers

/// Files pasted or dropped into a text field on iOS: see modules/file-receiver/index.ts.
public class FileReceiverModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FileReceiver")

    View(FileReceiverView.self) {
      Events("onFiles")
      Prop("textOnly") { (view: FileReceiverView, textOnly: Bool) in
        view.textOnly = textOnly
      }
    }
  }
}

/// Wraps React Native's text field and has its files received.
class FileReceiverView: ExpoView {
  private let onFiles = EventDispatcher()

  private lazy var filePaste = FilePaste { [weak self] result in
    switch result {
    case .success(let file):
      let received: [String: Any?] = ["uri": file.url.absoluteString, "mime": file.mime]
      self?.onFiles(["files": [received], "error": NSNull()])
    case .failure(let error):
      self?.onFiles(["files": [], "error": error.localizedDescription])
    }
  }

  var textOnly = false {
    didSet { receive() }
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

  // A plain UITextView can decline the Paste action before consulting its paste delegate.
  // Answer next in the responder chain, without reading the clipboard until the user pastes.
  override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
    if action == #selector(paste(_:)) { return filePaste.hasFocus && UIPasteboard.general.hasImages }
    return super.canPerformAction(action, withSender: sender)
  }

  override func paste(_ sender: Any?) {
    let board = UIPasteboard.general
    guard filePaste.hasFocus && board.hasImages else { return }
    let providers = board.itemProviders
    if canPaste(providers) {
      filePaste.pasteImages(providers)
    } else if let images = board.images {
      // A local pasteboard may have images without advertising item providers.
      filePaste.pasteImages(images.map { NSItemProvider(object: $0) })
    }
  }

  // A keyboard can provide an image directly, independently of the general pasteboard.
  override func canPaste(_ itemProviders: [NSItemProvider]) -> Bool {
    filePaste.hasFocus && itemProviders.contains {
      $0.hasItemConformingToTypeIdentifier(UTType.image.identifier)
    }
  }

  override func paste(itemProviders: [NSItemProvider]) {
    guard filePaste.hasFocus else { return }
    filePaste.pasteImages(itemProviders)
  }

  private func receive() {
    filePaste.attach(to: window == nil || textOnly ? nil : Self.field(in: self))
  }

  private static func field(in view: UIView) -> UITextView? {
    if let field = view as? UITextView { return field }
    return view.subviews.lazy.compactMap { field(in: $0) }.first
  }
}
