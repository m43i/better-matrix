package chat.bettermatrix.filereceiver

import android.content.ClipData
import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.view.View
import android.webkit.MimeTypeMap
import android.widget.EditText
import androidx.core.view.ContentInfoCompat
import androidx.core.view.ViewCompat
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Wraps React Native's text field and takes the files pasted, dropped or inserted by the keyboard
 * into it: Android hands all three to one listener. Text is left to the field.
 */
class FileReceiverView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onFiles by EventDispatcher<Map<String, Any?>>()

  // React Native lays the field out; LinearLayout, which ExpoView is, would shrink it to its text.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) = Unit

  override fun onViewAdded(child: View) {
    super.onViewAdded(child)
    if (child is EditText) {
      ViewCompat.setOnReceiveContentListener(child, FILE_TYPES) { _, content -> receive(content) }
    }
  }

  override fun onViewRemoved(child: View) {
    if (child is EditText) ViewCompat.setOnReceiveContentListener(child, null, null)
    super.onViewRemoved(child)
  }

  /** Takes the files of `content`, and gives back the rest for the field. */
  private fun receive(content: ContentInfoCompat): ContentInfoCompat? {
    val parts = content.partition(::isFile)
    parts.first?.let(::copy)
    return parts.second
  }

  /** Text can carry its document's address along: it stays text. */
  private fun isFile(item: ClipData.Item) =
    item.uri?.scheme == ContentResolver.SCHEME_CONTENT && item.text == null

  private fun copy(content: ContentInfoCompat) {
    appContext.backgroundCoroutineScope.launch(Dispatchers.IO) {
      var error: String? = null
      // The right to read a dropped file lasts as long as `content` is held.
      val clip = content.clip
      val files = (0 until clip.itemCount).mapNotNull { index ->
        try {
          copy(clip.getItemAt(index).uri)
        } catch (failure: Exception) {
          // Another app's provider answers: it may throw anything.
          error = failure.localizedMessage ?: failure.javaClass.simpleName
          null
        }
      }
      onFiles(mapOf("files" to files, "error" to error))
    }
  }

  /** Copies a file into the app's cache, under its own name. */
  private fun copy(uri: Uri): Map<String, String?> {
    val resolver = context.contentResolver
    val mime = resolver.getType(uri)
    val folder = File(context.cacheDir, "uploads/${UUID.randomUUID()}")
    if (!folder.mkdirs()) throw IOException("$folder")
    val file = File(folder, fileName(resolver, uri, mime))
    val source = resolver.openInputStream(uri) ?: throw IOException("$uri")
    source.use { input -> file.outputStream().use { input.copyTo(it) } }
    return mapOf("uri" to Uri.fromFile(file).toString(), "mime" to mime)
  }

  private fun fileName(resolver: ContentResolver, uri: Uri, mime: String?): String {
    val shown = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
      if (it.moveToFirst()) it.getString(0) else null
    }
    // The other app chose the name: only its last part, so it stays in the folder.
    val name = shown?.substringAfterLast('/')
    if (!name.isNullOrBlank() && name != "." && name != "..") return name
    val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)
    return if (extension == null) "file" else "file.$extension"
  }

  private companion object {
    /** Every type there is: the listener takes no bare wildcard. */
    val FILE_TYPES = arrayOf(
      "application/*", "audio/*", "chemical/*", "font/*", "image/*", "message/*", "model/*",
      "multipart/*", "text/*", "video/*", "x-conference/*", "x-epoc/*", "x-world/*",
    )
  }
}
