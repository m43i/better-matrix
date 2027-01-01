package chat.bettermatrix.callmedia

import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper

/**
 * The phone's audio during a call: communication mode (the platform's echo cancellation and the
 * call volume), and where the call plays: the earpiece, the loudspeaker or a headset. libwebrtc's audio
 * device module plays and records; local cues use the same output.
 */
class CallAudio(private val context: Context) {
  private val manager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private var active = false
  private var scoRequested = false

  private val handler = Handler(Looper.getMainLooper())
  private var cue: AudioTrack? = null
  private var ending = false

  // JS timers pause in the background. Let the native audio owner release the route.
  @Synchronized
  fun setActive(on: Boolean) {
    ending = !on && cue != null
    if (ending) return
    if (on) playCue(null)
    changeMode(on)
  }

  @Synchronized
  fun close() {
    playCue(null)
    changeMode(false)
  }

  @Synchronized
  private fun finishCue(track: AudioTrack) {
    if (cue !== track) return
    playCue(null)
  }

  @Synchronized
  fun playCue(wave: ByteArray?) {
    cue?.release()
    cue = null
    if (ending) {
      ending = false
      changeMode(false)
    }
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
        check(track.write(wave, offset, size) == size)
        track.play()
        // Allow for output latency. A replacement cue or call invalidates this callback.
        handler.postDelayed({ finishCue(track) }, size * 1000L / (16000 * 2) + 80)
      }.onFailure {
        cue?.release()
        cue = null
      }
    }
  }

  private fun changeMode(on: Boolean) {
    if (on == active) return
    active = on
    if (on) {
      manager.mode = AudioManager.MODE_IN_COMMUNICATION
    } else {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        manager.clearCommunicationDevice()
      } else {
        stopBluetooth()
        @Suppress("DEPRECATION")
        manager.isSpeakerphoneOn = false
      }
      manager.mode = AudioManager.MODE_NORMAL
    }
  }

  /**
   * The routes there are now: `id`, `kind` ("phone", "speaker" or "headset") and the headset's
   * name. Every device the platform offers for calls is one (a hearing aid too), so the one
   * playing is always among them. Before Android 12 the platform routes a wired headset itself,
   * in the earpiece's place: it is offered with the loudspeaker, else the earpiece is.
   */
  fun routes(): List<Map<String, Any?>> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      val wired = wiredHeadset()
      val first = if (wired != null) route(WIRED, "headset", wired.productName.toString()) else route(PHONE, "phone", null)
      val routes = mutableListOf(first, route(SPEAKER, "speaker", null))
      if (hasBluetooth()) routes.add(route(BLUETOOTH, "headset", null))
      return routes
    }
    return manager.availableCommunicationDevices.map { device ->
      when (device.type) {
        AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> route(PHONE, "phone", null)
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> route(SPEAKER, "speaker", null)
        else -> route(device.id.toString(), "headset", device.productName.toString())
      }
    }.distinctBy { it["id"] }
  }

  /** The route playing now, by its `id`. */
  fun current(): String? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      @Suppress("DEPRECATION")
      return when {
        manager.isBluetoothScoOn -> BLUETOOTH
        manager.isSpeakerphoneOn -> SPEAKER
        wiredHeadset() != null -> WIRED
        else -> PHONE
      }
    }
    val device = manager.communicationDevice ?: return null
    return when (device.type) {
      AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> PHONE
      AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> SPEAKER
      else -> device.id.toString()
    }
  }

  fun choose(id: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      chooseLegacy(id)
      return
    }
    val device = manager.availableCommunicationDevices.firstOrNull {
      when (id) {
        PHONE -> it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
        SPEAKER -> it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
        else -> it.id.toString() == id
      }
    }
    if (device != null) manager.setCommunicationDevice(device) else manager.clearCommunicationDevice()
  }

  // Android 8–11: the hands-free profile can be connected before an SCO audio
  // device appears in getDevices(). No scanning or pairing is needed.
  @Suppress("DEPRECATION", "MissingPermission")
  private fun hasBluetooth(): Boolean {
    val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter ?: return false
    return manager.isBluetoothScoAvailableOffCall &&
      adapter.getProfileConnectionState(BluetoothProfile.HEADSET) == BluetoothProfile.STATE_CONNECTED
  }

  @Suppress("DEPRECATION")
  @Synchronized
  private fun chooseLegacy(id: String) {
    if (id != BLUETOOTH) stopBluetooth()
    manager.isSpeakerphoneOn = id == SPEAKER
    if (id == BLUETOOTH && !scoRequested && hasBluetooth()) {
      scoRequested = true
      manager.startBluetoothSco()
    }
  }

  @Suppress("DEPRECATION")
  @Synchronized
  private fun stopBluetooth() {
    if (!scoRequested) return
    scoRequested = false
    manager.isBluetoothScoOn = false
    manager.stopBluetoothSco()
  }

  @Suppress("DEPRECATION")
  @Synchronized
  private fun bluetoothChanged(state: Int) {
    if (!scoRequested) return
    when (state) {
      AudioManager.SCO_AUDIO_STATE_CONNECTED -> manager.isBluetoothScoOn = true
      AudioManager.SCO_AUDIO_STATE_DISCONNECTED, AudioManager.SCO_AUDIO_STATE_ERROR -> stopBluetooth()
    }
  }

  /** Calls `changed` whenever a route comes, goes or is chosen, until the returned stop runs. */
  fun watch(changed: () -> Unit): () -> Unit {
    val devices = object : AudioDeviceCallback() {
      override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) = changed()

      override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) = changed()
    }
    manager.registerAudioDeviceCallback(devices, Handler(Looper.getMainLooper()))
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
          if (intent.action == AudioManager.ACTION_SCO_AUDIO_STATE_UPDATED && !isInitialStickyBroadcast) {
            bluetoothChanged(intent.getIntExtra(AudioManager.EXTRA_SCO_AUDIO_STATE, AudioManager.SCO_AUDIO_STATE_ERROR))
          }
          changed()
        }
      }
      val filter = IntentFilter(AudioManager.ACTION_SCO_AUDIO_STATE_UPDATED)
      filter.addAction(android.bluetooth.BluetoothHeadset.ACTION_CONNECTION_STATE_CHANGED)
      context.registerReceiver(receiver, filter)
      return {
        context.unregisterReceiver(receiver)
        manager.unregisterAudioDeviceCallback(devices)
      }
    }
    val chosen = AudioManager.OnCommunicationDeviceChangedListener { changed() }
    manager.addOnCommunicationDeviceChangedListener(context.mainExecutor, chosen)
    return {
      manager.unregisterAudioDeviceCallback(devices)
      manager.removeOnCommunicationDeviceChangedListener(chosen)
    }
  }

  /** A wired headset (or USB one) plugged in, which the platform plays a call on by itself. */
  private fun wiredHeadset(): AudioDeviceInfo? =
    manager.getDevices(AudioManager.GET_DEVICES_OUTPUTS).firstOrNull { it.type in WIRED_TYPES }

  private fun route(id: String, kind: String, name: String?) = mapOf("id" to id, "kind" to kind, "name" to name)

  private companion object {
    const val PHONE = "phone"
    const val SPEAKER = "speaker"
    const val WIRED = "wired"
    const val BLUETOOTH = "bluetooth"

    val WIRED_TYPES = setOf(
      AudioDeviceInfo.TYPE_WIRED_HEADSET,
      AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
      AudioDeviceInfo.TYPE_USB_HEADSET,
    )
  }
}
