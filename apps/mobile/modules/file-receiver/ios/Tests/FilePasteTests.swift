import UIKit
import UniformTypeIdentifiers
import XCTest
@testable import FileReceiver

final class FilePasteTests: XCTestCase {
  @MainActor
  func testComposerShouldAdvertiseImagesOnlyWhileAttached() {
    let field = UITextView()
    let original = field.pasteConfiguration?.acceptableTypeIdentifiers
    let receiver = FilePaste { _ in XCTFail("No paste requested") }
    receiver.attach(to: field)
    XCTAssertTrue(field.pasteDelegate === receiver)
    XCTAssertTrue(field.pasteConfiguration?.acceptableTypeIdentifiers.contains(UTType.image.identifier) == true)
    receiver.attach(to: nil)
    XCTAssertEqual(field.pasteConfiguration?.acceptableTypeIdentifiers, original)
  }

  @MainActor
  func testImageShouldWinOverItsAlternateTextAndLink() throws {
    let provider = NSItemProvider(object: "description" as NSString)
    provider.registerObject(try XCTUnwrap(NSURL(string: "https://example.org")), visibility: .all)
    provider.registerObject(UIImage(), visibility: .all)
    XCTAssertTrue(FilePaste.fileType(of: provider)?.conforms(to: .image) == true)
  }

  @MainActor
  func testTextShouldStayWithTheField() {
    XCTAssertNil(FilePaste.fileType(of: NSItemProvider(object: "hello" as NSString)))
  }

  @MainActor
  func testKeyboardImageShouldBecomeAFileWithoutReadingTheClipboard() async {
    let image = UIGraphicsImageRenderer(size: CGSize(width: 2, height: 2)).image { context in
      context.fill(CGRect(x: 0, y: 0, width: 2, height: 2))
    }
    let done = expectation(description: "Image attached")
    let receiver = FilePaste { result in
      defer { done.fulfill() }
      do {
        let file = try result.get()
        defer { try? FileManager.default.removeItem(at: file.url) }
        XCTAssertFalse(file.url.pathExtension.isEmpty)
        XCTAssertTrue(file.mime?.hasPrefix("image/") == true)
        XCTAssertNotNil(UIImage(contentsOfFile: file.url.path))
      } catch {
        XCTFail(error.localizedDescription)
      }
    }
    receiver.pasteImages([NSItemProvider(object: image)])
    await fulfillment(of: [done], timeout: 5)
  }
}
