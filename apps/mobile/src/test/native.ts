// The native halves Jest doesn't have, put where React Native and Expo look for them, so that
// screens run on the packages as they are. Import before any screen.

import 'expo-router/testing-library';

import { useState } from 'react';
import { NativeModules } from 'react-native';
import * as Reanimated from 'react-native-reanimated';

const nothing = () => undefined;

const listeners = { addListener: nothing, removeListeners: nothing };

class AudioPlayer extends globalThis.expo.SharedObject {
  playing = false;
  duration = 0;
  currentStatus = { playing: false, isLoaded: true, currentTime: 0, duration: 0 };
  play() {}
  pause() {}
  replace() {}
  async seekTo() {}
  setPlaybackRate() {}
}

class AudioRecorder extends globalThis.expo.SharedObject {
  async prepareToRecordAsync() {}
  record() {}
  async stop() {}
  getStatus() {
    return {};
  }
}

Object.assign(globalThis.expo.modules, { ExpoAudio: { AudioPlayer, AudioRecorder } });

Object.assign(NativeModules, {
  KeyboardController: {
    ...listeners,
    getConstants: () => ({ keyboardBorderRadius: 0 }),
    preload: nothing,
    setDefaultMode: nothing,
    setInputMode: nothing,
    viewPositionInWindow: async () => ({ x: 0, y: 0, width: 390, height: 844 }),
  },
  RNCWebViewModule: listeners,
  MLRNCameraModule: { easeTo: async () => undefined, setStop: async () => undefined },
  MLRNGeoJSONSourceModule: {},
  MLRNImagesModule: {},
  MLRNLocationModule: listeners,
  MLRNLogModule: {
    onLog: () => ({ remove: nothing }),
    setLogLevel: nothing,
    start: nothing,
    stop: nothing,
  },
  MLRNMapViewModule: {},
  MLRNNetworkModule: {},
  MLRNOfflineModule: listeners,
  MLRNStaticMapModule: {},
  MLRNTransformRequestModule: {},
  MLRNVectorSourceModule: {},
});

/** The router's test setup brings Reanimated's shared values without what Gesture Handler asks. */
function useSharedValue<T>(first: T) {
  const [shared] = useState(() => {
    let value = first;

    return {
      get value() {
        return value;
      },
      set value(next: T) {
        value = next;
      },
      get: () => value,
      set: (next: T) => {
        value = next;
      },
      addListener: nothing,
      removeListener: nothing,
      modify: nothing,
    };
  });

  return shared;
}

jest.spyOn(Reanimated, 'useSharedValue').mockImplementation(useSharedValue);
