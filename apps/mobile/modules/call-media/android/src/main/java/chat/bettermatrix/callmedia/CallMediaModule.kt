package chat.bettermatrix.callmedia

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CameraException(message: String) : CodedException(message)

/** Calls' native side on Android: see modules/call-media/index.ts. */
class CallMediaModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw CameraException("no context")

  private val camera by lazy { CallCamera(context) }
  private val audio by lazy { CallAudio(context) }
  private var cue: AudioTrack? = null
  private var stopWatching: (() -> Unit)? = null

  private fun stopObserving() {
    stopWatching?.invoke()
    stopWatching = null
  }

  override fun definition() = ModuleDefinition {
    Name("CallMedia")

    // A headset connecting or going, or the route chosen: the stage's audio button follows.
    Events("onAudioRoute")

    OnStartObserving {
      stopWatching = audio.watch { sendEvent("onAudioRoute", emptyMap<String, Any?>()) }
    }

    OnStopObserving {
      stopObserving()
    }

    OnCreate {
      appContext.reactContext?.applicationContext?.let { CallMediaNative.initialize(it) }
    }

    OnDestroy {
      camera.stop()
      cue?.release()
      stopObserving()
    }

    // Use call volume and the chosen communication device without requesting media focus.
    Function("playCallCue") { wave: ByteArray? ->
      cue?.release()
      cue = null
      if (wave != null) {
        // callSounds.ts writes a canonical PCM WAV header before the samples.
        val offset = 44
        val size = wave.size - offset
        runCatching {
          val track = AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder()
              .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
              .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
            .setAudioFormat(AudioFormat.Builder().setSampleRate(16000)
              .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
              .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setBufferSizeInBytes(size)
            .build()
          cue = track
          if (track.write(wave, offset, size) == size) track.play()
        }.onFailure {
          cue?.release()
          cue = null
        }
      }
      Unit
    }

    Function("prepare") {
      CallMediaNative.initialize(context)
    }

    Function("cameras") {
      camera.names()
    }

    Function("startCamera") { device: String? ->
      camera.start(device)
    }

    Function("stopCamera") {
      camera.stop()
    }

    Function("setAudioActive") { active: Boolean ->
      audio.setActive(active)
    }

    Function("audioRoutes") {
      audio.routes()
    }

    Function("audioRoute") {
      audio.current()
    }

    Function("setAudioRoute") { id: String ->
      audio.choose(id)
    }

    View(CallVideoView::class) {
      Prop("video") { view: CallVideoView, video: Long ->
        view.setVideo(video)
      }
      Prop("contain") { view: CallVideoView, contain: Boolean? ->
        view.setContain(contain ?: false)
      }
      Prop("mirror") { view: CallVideoView, mirror: Boolean? ->
        view.setMirror(mirror ?: false)
      }
    }
  }
}
