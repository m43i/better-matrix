// The phone's side of calls: permissions, libwebrtc's start-up, the camera the engine films with,
// and the audio route. The native half is the local module `modules/call-media`; without it
// (Expo Go, tests) calls still go through, as voice, and the stage shows faces.

import { useSyncExternalStore } from 'react';

import type { EventSubscription } from 'expo';
import { type AudioRoute, CallMedia } from '../../modules/call-media';
import { type CallCue, callWave, HANGUP_MS } from './callSounds';
import { callVideo, isCalling } from '../state/callView';
import type { Store } from '../state/store';

/** What the user allowed for a call. */
export interface CallPermissions {
  microphone: boolean;
  camera: boolean;
}

/** What the user allowed so far this run (Android restarts the app when one is taken back). */
const allowed: CallPermissions = { microphone: false, camera: false };

/**
 * The permissions a call needs, when no question has to be asked: all granted already, or no
 * native call media to ask for (the engine then tries on its own). `null` means ask first.
 */
export function knownPermissions(video: boolean): CallPermissions | null {
  if (!CallMedia) return { microphone: true, camera: video };

  if (allowed.microphone && (!video || allowed.camera)) return { microphone: true, camera: video };

  return null;
}

/** Asks for the microphone, and the camera when `video`; the system asks only the first time. */
export async function askCallPermissions(video: boolean): Promise<CallPermissions> {
  // Loaded here: neither module loads without its native half (tests).
  // SAFETY: this literal require resolves the installed expo-audio module; it is lazy for native-free tests.
  const { requestRecordingPermissionsAsync } = require('expo-audio') as typeof import('expo-audio');

  // SAFETY: this literal require resolves the installed expo-image-picker module.
  const { requestCameraPermissionsAsync } =
    require('expo-image-picker') as typeof import('expo-image-picker');

  allowed.microphone = (await requestRecordingPermissionsAsync()).granted;

  if (video) allowed.camera = (await requestCameraPermissionsAsync()).granted;

  return { microphone: allowed.microphone, camera: video && allowed.camera };
}

let prepared = false;

/** Gets the native side ready before the first call: libwebrtc's context, the engine's camera. */
export function prepareCallMedia(): void {
  const media = CallMedia;

  if (prepared || !media) return;
  prepared = true;
  media.prepare();

  // The engine's native half, loaded only where the native module is (not in tests).
  // SAFETY: this literal require resolves our typed native entry point, after the native module was found.
  const { registerCamera } =
    require('@better-matrix/matrix-native/native') as typeof import('@better-matrix/matrix-native/native');

  registerCamera({
    cameras: () => media.cameras(),
    start: (device) => {
      const names = media.cameras();
      media.startCamera(device);
      camera = device && names.includes(device) ? device : (names[0] ?? null);

      for (const listener of cameraListeners) listener();
    },
    stop: () => media.stopCamera(),
  });
}

/** Whether the app can film and show video (the native module is there). */
export function canShowVideo(): boolean {
  return CallMedia !== null;
}

// ----- the audio route -----------------------------------------------------------------------

/** The routes there are and the one playing, as last read from the phone. */
export interface AudioRoutes {
  routes: AudioRoute[];
  current: string | null;
}

let audio: AudioRoutes = { routes: [], current: null };

const listeners = new Set<() => void>();

let watching: EventSubscription | null = null;

/** Pick the initial route once. A headset already playing takes precedence over other
 * connected headsets. A tablet may only have a loudspeaker. */
export function startRoute(
  routes: readonly AudioRoute[],
  video: boolean,
  current: string | null = null,
): string | null {
  const headset =
    routes.find((route) => route.kind === 'headset' && route.id === current) ??
    routes.find((route) => route.kind === 'headset');

  const builtin = routes.find((route) => route.kind === (video ? 'speaker' : 'phone'));

  return headset?.id ?? builtin?.id ?? routes[0]?.id ?? null;
}

/** Whether two readings of the routes are the same, so the stage needn't hear of it. */
export function sameRoutes(a: AudioRoutes, b: AudioRoutes): boolean {
  return (
    a.current === b.current &&
    a.routes.length === b.routes.length &&
    a.routes.every((route, index) => {
      const other = b.routes[index];

      return other?.id === route.id && other.kind === route.kind && other.name === route.name;
    })
  );
}

/** Reads the routes again and tells the stage's button when they changed. */
function refreshRoutes(): void {
  const now = { routes: CallMedia?.audioRoutes() ?? [], current: CallMedia?.audioRoute() ?? null };

  if (sameRoutes(audio, now)) return;
  audio = now;

  for (const listener of listeners) listener();
}

/**
 * Starts (or ends) the phone's call audio: on a headset when one is there, else the loudspeaker
 * for a video call and the earpiece for a voice call.
 */
export function setCallAudio(active: boolean, video: boolean): void {
  CallMedia?.setAudioActive(active);
  watching?.remove();
  watching = null;

  if (!active || !CallMedia) return;

  watching = CallMedia.addListener('onAudioRoute', refreshRoutes);
  const current = CallMedia.audioRoute();
  const start = startRoute(CallMedia.audioRoutes(), video, current);

  if (start !== null && start !== current) CallMedia.setAudioRoute(start);
  refreshRoutes();
}

/** Choose an output only when a new call starts. Cues follow the call even over chat or
 * with the stage closed and never reselect the device. */
export function installCallAudio(
  store: Pick<Store, 'getState' | 'subscribe' | 'update'>,
  set: (active: boolean, video: boolean) => void = setCallAudio,
  play: ((cue: CallCue | null) => void) | undefined = CallMedia?.playCallCue
    ? (cue) => CallMedia?.playCallCue(cue ? callWave(cue) : null)
    : undefined,
): () => void {
  let call: number | null | undefined;
  let answered = false;
  let pulse: ReturnType<typeof setInterval> | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let release: ReturnType<typeof setTimeout> | undefined;

  const stopCalling = () => {
    if (pulse === undefined) return;
    clearInterval(pulse);
    pulse = undefined;
    play?.(null);
  };

  const close = () => {
    release = undefined;
    play?.(null);
    set(false, false);
  };

  const follow = () => {
    const state = store.getState();
    const { current } = state.call;
    const id = current?.call ?? null;
    const sound = state.settings.ringSound ? play : undefined;

    if (id !== call) {
      const ending = call != null && !current;
      stopCalling();
      clearTimeout(expiry);
      expiry = undefined;

      if (release !== undefined) {
        clearTimeout(release);
        release = undefined;
        play?.(null);
      }

      call = id;
      answered = false;

      if (ending && sound) {
        sound('hangup');
        // Keep the call output until the last samples have played.
        release = setTimeout(close, HANGUP_MS + 80);
      } else {
        set(current !== null, current !== null && callVideo(current));
      }
    }

    if (!current) return;

    // A MatrixRTC ring lasts 30 seconds from joining the room. Continue waiting
    // quietly after that, even if the stage was closed or the sounds were muted.
    const calling = isCalling(state.call);

    if (!calling && expiry !== undefined) {
      clearTimeout(expiry);
      expiry = undefined;
    }

    if (calling && current.phase === 'Connected' && expiry === undefined) {
      expiry = setTimeout(() => {
        store.update((s) =>
          s.call.dialing?.call === id ? { ...s, call: { ...s.call, dialing: null } } : s,
        );
      }, 30_000);
    }

    if (sound && calling && !answered) {
      if (pulse === undefined) {
        sound('calling');
        pulse = setInterval(() => sound('calling'), 4000);
      }

      return;
    }

    stopCalling();

    // Joining a MatrixRTC server alone isn't a pickup. Reconnecting isn't another one.
    if (!answered && current.phase === 'Connected' && current.participants.length > 0) {
      answered = true;
      sound?.('pickup');
    }
  };

  follow();
  const unsubscribe = store.subscribe(follow);

  return () => {
    unsubscribe();
    clearTimeout(expiry);
    stopCalling();
    clearTimeout(release);

    if (call != null || release !== undefined) close();
  };
}

/** Plays the call on the route `id`. */
export function setAudioRoute(id: string): void {
  CallMedia?.setAudioRoute(id);
  refreshRoutes();
}

/** One function for every render: React subscribes again whenever it is a new one. */
function subscribeRoutes(listener: () => void): () => void {
  listeners.add(listener);
  // Read now: the button can show before the call's audio starts (a screen opened early).
  refreshRoutes();

  return () => listeners.delete(listener);
}

const routesNow = () => audio;

/** The routes there are and the one playing, kept current while a call runs. */
export function useAudioRoutes(): AudioRoutes {
  return useSyncExternalStore(subscribeRoutes, routesNow);
}

/** Whether the phone can choose where the call plays. */
export function canRouteAudio(): boolean {
  return CallMedia !== null;
}

/** The cameras the phone has, for switching. */
export function cameraNames(): string[] {
  return CallMedia?.cameras() ?? [];
}

/** The last camera the engine opened. Switching can keep the same preview video ID. */
let camera: string | null = null;

const cameraListeners = new Set<() => void>();

export const currentCamera = () => camera;

function watchCamera(listener: () => void): () => void {
  cameraListeners.add(listener);

  return () => cameraListeners.delete(listener);
}

export function useCamera(): string | null {
  return useSyncExternalStore(watchCamera, currentCamera);
}
