import UIKit
import UniformTypeIdentifiers

/// One file received: the app's own copy, under the file's name.
struct PastedFile {
  let url: URL
  let mime: String?
}

/// Takes the files pasted or dropped into a text view, which asks its paste delegate about both.
/// Each is copied into the cache and reported in the order it came; text is left to the view.
@MainActor
final class FilePaste: NSObject, UITextPasteDelegate {
  /// A file on its way: nil until its copy is done.
  private final class Arrival {
    var result: Result<PastedFile, Error>?
  }

  private let received: (Result<PastedFile, Error>) -> Void
  private var arriving: [Arrival] = []
  private weak var field: UITextView?
  private weak var previousDelegate: UITextPasteDelegate?
  private var fieldAccepted: UIPasteConfiguration?

  init(received: @escaping (Result<PastedFile, Error>) -> Void) {
    self.received = received
  }

  /// Receives the files of `next`; the field before it is left as it was.
  func attach(to next: UITextView?) {
    guard next !== field else { return }
    if let field, field.pasteDelegate === self {
      field.pasteDelegate = previousDelegate
      field.pasteConfiguration = fieldAccepted
    }
    field = next
    previousDelegate = next?.pasteDelegate
    fieldAccepted = next?.pasteConfiguration
    // The keyboard looks for image support explicitly, even though images conform to data.
    next?.pasteConfiguration = UIPasteConfiguration(
      acceptableTypeIdentifiers: [UTType.image, .text, .url, .data].map(\.identifier))
    next?.pasteDelegate = self
  }

  var hasFocus: Bool {
    field?.isFirstResponder == true && field?.isEditable == true
  }

  func textPasteConfigurationSupporting(
    _ textPasteConfigurationSupporting: UITextPasteConfigurationSupporting, transform item: UITextPasteItem
  ) {
    let provider = item.itemProvider
    guard let type = Self.fileType(of: provider) else {
      item.setDefaultResult()
      return
    }
    receive(provider, as: type)
    item.setNoResult()
  }

  /// Take only images when handling Paste on behalf of the field.
  func pasteImages(_ providers: [NSItemProvider]) {
    for provider in providers {
      if let type = Self.fileType(of: provider), type.conforms(to: .image) {
        receive(provider, as: type)
      }
    }
  }

  private func receive(_ provider: NSItemProvider, as type: UTType) {
    let arrival = Arrival()
    arriving.append(arrival)
    let finish: (Result<PastedFile, Error>) -> Void = { result in
      DispatchQueue.main.async {
        arrival.result = result
        self.report()
      }
    }

    // Keep the original bytes (including animated GIFs) whenever a file is available.
    provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, error in
      if let url, !type.conforms(to: .image) || type.preferredFilenameExtension != nil {
        // The system deletes its file once this returns, so it is copied here.
        finish(Result { try Self.copy(url, as: type) })
      } else if type.conforms(to: .image) {
        // Some keyboards supply just a UIImage, with no file or concrete format.
        provider.loadObject(ofClass: UIImage.self) { object, error in
          finish(Result {
            guard let image = object as? UIImage else { throw error ?? CocoaError(.fileReadUnknown) }
            return try Self.save(image)
          })
        }
      } else {
        finish(.failure(error ?? CocoaError(.fileReadUnknown)))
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

  /// An image can also advertise its source URL or alternate text.
  static func fileType(of item: NSItemProvider) -> UTType? {
    let types = item.registeredTypeIdentifiers.compactMap { UTType($0) }
    if let image = types.first(where: { $0 != .image && $0.conforms(to: .image) }) {
      return image
    }
    if item.hasItemConformingToTypeIdentifier(UTType.image.identifier) { return .image }
    if types.contains(where: { $0.conforms(to: .text) }) {
      // Text is a file when it has a file's name. A link's is its page's title.
      let named = item.suggestedName != nil || types.contains(.fileURL)
      if !named || types.contains(.url) { return nil }
    }
    return types.first { $0.conforms(to: .data) && !$0.conforms(to: .url) }
  }

  nonisolated private static func folder() throws -> URL {
    let files = FileManager.default
    let folder = try files.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      .appendingPathComponent("uploads/\(UUID().uuidString)", isDirectory: true)
    try files.createDirectory(at: folder, withIntermediateDirectories: true)
    return folder
  }

  nonisolated private static func save(_ image: UIImage) throws -> PastedFile {
    guard let data = image.pngData() else { throw CocoaError(.fileReadCorruptFile) }
    let copy = try folder().appendingPathComponent("image.png")
    try data.write(to: copy)
    return PastedFile(url: copy, mime: UTType.png.preferredMIMEType)
  }

  nonisolated private static func copy(_ url: URL, as type: UTType) throws -> PastedFile {
    var copy = try folder().appendingPathComponent(url.lastPathComponent)
    // Upload::Path uses the extension. A paste provider may give us an extensionless temp file.
    if type.conforms(to: .image), let ext = type.preferredFilenameExtension,
       UTType(filenameExtension: copy.pathExtension) != type {
      copy = copy.appendingPathExtension(ext)
    }
    try FileManager.default.copyItem(at: url, to: copy)
    return PastedFile(url: copy, mime: type.preferredMIMEType)
  }
}
