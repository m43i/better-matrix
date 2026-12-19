import UIKit
import UniformTypeIdentifiers

/// One file received: the app's own copy, under the file's name.
struct PastedFile {
  let url: URL
  let mime: String?
}

/// Takes the files pasted or dropped into a text view, which asks its paste delegate about both.
/// Each is copied into the cache and reported in the order it came; text is left to the view.
final class FilePaste: NSObject, UITextPasteDelegate {
  /// A file on its way: nil until its copy is done.
  private final class Arrival {
    var result: Result<PastedFile, Error>?
  }

  private let received: (Result<PastedFile, Error>) -> Void
  private var arriving: [Arrival] = []
  private weak var field: UITextView?
  private var fieldAccepted: UIPasteConfiguration?

  init(received: @escaping (Result<PastedFile, Error>) -> Void) {
    self.received = received
  }

  /// Receives the files of `next`; the field before it is left as it was.
  func attach(to next: UITextView?) {
    guard next !== field else { return }
    if let field {
      field.pasteDelegate = nil
      field.pasteConfiguration = fieldAccepted
    }
    field = next
    fieldAccepted = next?.pasteConfiguration
    next?.pasteConfiguration = UIPasteConfiguration(
      acceptableTypeIdentifiers: [UTType.data, .text, .url].map(\.identifier))
    next?.pasteDelegate = self
  }

  func textPasteConfigurationSupporting(
    _ textPasteConfigurationSupporting: UITextPasteConfigurationSupporting, transform item: UITextPasteItem
  ) {
    guard let type = Self.fileType(of: item.itemProvider) else {
      item.setDefaultResult()
      return
    }
    item.setNoResult()

    let arrival = Arrival()
    arriving.append(arrival)
    item.itemProvider.loadFileRepresentation(forTypeIdentifier: type) { url, error in
      // The system deletes its file once this returns, so it is copied here.
      let result = Result { () throws -> PastedFile in
        guard let url else { throw error ?? CocoaError(.fileReadUnknown) }
        return PastedFile(url: try Self.copy(url), mime: UTType(type)?.preferredMIMEType)
      }
      DispatchQueue.main.async {
        arrival.result = result
        self.report()
      }
    }
  }

  /// Reports the files done, up to the first still being copied.
  private func report() {
    while let result = arriving.first?.result {
      arriving.removeFirst()
      received(result)
    }
  }

  /// The type to load `item` as when it is a file, the best its app offers; nil for text or a link.
  static func fileType(of item: NSItemProvider) -> String? {
    let types = item.registeredTypeIdentifiers.compactMap { UTType($0) }
    if types.contains(where: { $0.conforms(to: .text) }) {
      // Text is a file when it has a file's name. A link's is its page's title.
      let named = item.suggestedName != nil || types.contains(.fileURL)
      if !named || types.contains(.url) { return nil }
    }
    return types.first { $0.conforms(to: .data) && !$0.conforms(to: .url) }?.identifier
  }

  private static func copy(_ url: URL) throws -> URL {
    let files = FileManager.default
    let folder = try files.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      .appendingPathComponent("uploads/\(UUID().uuidString)", isDirectory: true)
    try files.createDirectory(at: folder, withIntermediateDirectories: true)
    let copy = folder.appendingPathComponent(url.lastPathComponent)
    try files.copyItem(at: url, to: copy)
    return copy
  }
}
