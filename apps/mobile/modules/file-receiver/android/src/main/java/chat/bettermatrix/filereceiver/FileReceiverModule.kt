package chat.bettermatrix.filereceiver

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Files pasted or dropped into a text field on Android: see modules/file-receiver/index.ts. */
class FileReceiverModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FileReceiver")

    View(FileReceiverView::class) {
      Events("onFiles")
    }
  }
}
