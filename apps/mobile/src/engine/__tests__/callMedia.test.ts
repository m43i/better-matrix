import { detachedEngine } from '@better-matrix/matrix-native/client';
import type { CallInfo } from '@better-matrix/matrix-native/types';

import { Store } from '../../state/store';
import { ADA } from '../../test/fixtures';
import type { AudioRoute } from '../../../modules/call-media';
import * as native from '../../../modules/call-media';
import { installCallAudio, sameRoutes, setCallAudio, startRoute } from '../callMedia';

function call(change: Partial<CallInfo> = {}): CallInfo {
  return {
    call: 1,
    account: ADA,
    room_id: '!r',
    via: 'Rtc',
    phase: 'Connected',
    video: false,
    microphone: true,
    camera: null,
    screen: null,
    participants: [],
    ...change,
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup() {
  const { engine } = detachedEngine();
  const store = new Store(engine);
  const routes: string[] = [];
  installCallAudio(store, (active, video) => routes.push(`${active} ${video}`));

  return { engine, routes };
}

describe('installCallAudio', () => {
  it('a video call answered with no screen up should start on the loudspeaker', async () => {
    const { engine, routes } = setup();
    engine.emit({ type: 'CallUpdated', data: call({ video: true }) });
    await flush();
    expect(routes).toEqual(['false false', 'true true']);
  });

  it("a call's camera changing should leave the route alone", async () => {
    const { engine, routes } = setup();
    engine.emit({ type: 'CallUpdated', data: call() });
    await flush();
    engine.emit({ type: 'CallUpdated', data: call({ camera: 3 }) });
    await flush();
    expect(routes).toEqual(['false false', 'true false']);
  });

  it('a replacement call should get its own default even without a gap', async () => {
    const { engine, routes } = setup();
    engine.emit({ type: 'CallUpdated', data: call() });
    await flush();
    engine.emit({ type: 'CallUpdated', data: call({ call: 2, video: true }) });
    await flush();
    expect(routes).toEqual(['false false', 'true false', 'true true']);
  });

  it('an upgrade to video should preserve the current route', async () => {
    const { engine, routes } = setup();
    engine.emit({ type: 'CallUpdated', data: call() });
    await flush();
    engine.emit({ type: 'CallUpdated', data: call({ video: true, camera: 4 }) });
    await flush();
    expect(routes).toEqual(['false false', 'true false']);
  });

  it("a call's end should end the phone's call audio", async () => {
    const { engine, routes } = setup();
    engine.emit({ type: 'CallUpdated', data: call() });
    await flush();
    engine.emit({
      type: 'CallEnded',
      data: { account: ADA, room_id: '!r', call: 1, reason: { type: 'Declined' } },
    });
    await flush();
    expect(routes.at(-1)).toBe('false false');
  });
});

const PHONE: AudioRoute = { id: 'phone', kind: 'phone', name: null };

const SPEAKER: AudioRoute = { id: 'speaker', kind: 'speaker', name: null };

const AIRPODS: AudioRoute = { id: 'bt-1', kind: 'headset', name: 'AirPods' };

it('a video call should apply the speaker override even when the previous route reads speaker', () => {
  const setAudioRoute = jest.fn();

  const fake = {
    setAudioActive: jest.fn(),
    addListener: () => ({ remove: jest.fn() }),
    audioRoute: () => 'speaker',
    audioRoutes: () => [PHONE, SPEAKER],
    setAudioRoute,
    cameras: () => [],
    startCamera: jest.fn(),
    stopCamera: jest.fn(),
    prepare: () => true,
    playCallCue: jest.fn(),
  };

  const replaced = jest.replaceProperty(native, 'CallMedia', fake);

  try {
    setCallAudio(true, true);
    expect(setAudioRoute).toHaveBeenCalledWith('speaker');
  } finally {
    setCallAudio(false, false);
    replaced.restore();
  }
});

describe('startRoute', () => {
  it('a video call should start on the loudspeaker', () => {
    expect(startRoute([PHONE, SPEAKER], true)).toBe('speaker');
  });

  it('a voice call should start on the earpiece', () => {
    expect(startRoute([PHONE, SPEAKER], false)).toBe('phone');
  });

  it('a call should stay on a connected headset', () => {
    expect(startRoute([PHONE, SPEAKER, AIRPODS], true, 'phone')).toBe(AIRPODS.id);
  });

  it('a voice call should keep the active headset when several are paired', () => {
    const wired = { ...AIRPODS, id: 'wired' };
    expect(startRoute([PHONE, SPEAKER, wired, AIRPODS], false, AIRPODS.id)).toBe(AIRPODS.id);
  });

  it('voice on a tablet without an earpiece should use the speaker', () => {
    expect(startRoute([SPEAKER], false)).toBe('speaker');
  });
});

describe('sameRoutes', () => {
  const phone: AudioRoute = { id: 'phone', kind: 'phone', name: null };
  const speaker: AudioRoute = { id: 'speaker', kind: 'speaker', name: null };

  it('a second reading of the same routes should count as the same', () => {
    expect(
      sameRoutes(
        { routes: [phone, speaker], current: 'phone' },
        { routes: [{ ...phone }, { ...speaker }], current: 'phone' },
      ),
    ).toBe(true);
  });

  it('another route playing should count as a change', () => {
    expect(
      sameRoutes(
        { routes: [phone, speaker], current: 'phone' },
        { routes: [phone, speaker], current: 'speaker' },
      ),
    ).toBe(false);
  });

  it('a headset coming should count as a change', () => {
    const headset: AudioRoute = { id: '7', kind: 'headset', name: 'AirPods' };
    expect(
      sameRoutes(
        { routes: [phone, speaker], current: 'phone' },
        { routes: [phone, speaker, headset], current: 'phone' },
      ),
    ).toBe(false);
  });
});

describe('call sounds', () => {
  const grace = {
    key: 'grace',
    person: { id: '@grace:x', name: 'Grace', avatar: null },
    camera: null,
    screen: null,
    muted: false,
  };

  function listen() {
    const { engine } = detachedEngine();
    const store = new Store(engine);
    const set = jest.fn();
    const play = jest.fn();
    const stop = installCallAudio(store, set, play);

    const update = (change: Partial<CallInfo>) => {
      engine.emit({ type: 'CallUpdated', data: call(change) });
      jest.runAllTicks();
    };

    const end = () => {
      engine.emit({
        type: 'CallEnded',
        data: { account: ADA, room_id: '!r', call: 1, reason: { type: 'Declined' } },
      });
      jest.runAllTicks();
    };

    return { store, set, play, stop, update, end };
  }

  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('should stop the outgoing pulse as soon as the peer answers', () => {
    const { update, play, stop } = listen();
    update({ via: 'Direct', phase: 'Calling', participants: [grace] });
    jest.advanceTimersByTime(4000);
    update({ via: 'Direct', phase: 'Connecting', participants: [grace] });
    jest.advanceTimersByTime(8000);
    expect(play.mock.calls).toEqual([['calling'], ['calling'], [null]]);
    stop();
  });

  it('should play pickup only once when another person connects, including after a reconnect or camera change', () => {
    const { update, play, stop } = listen();
    update({});
    expect(play).not.toHaveBeenCalled();
    update({ participants: [grace] });
    update({ phase: 'Reconnecting' });
    update({ participants: [grace], camera: 2 });
    update({});
    update({ participants: [grace] });
    expect(play.mock.calls).toEqual([['pickup']]);
    stop();
  });

  it('should hand hangup and release to the phone without a background JavaScript timer', () => {
    const { update, play, set, end, stop } = listen();
    update({ phase: 'Calling' });
    end();
    expect(play).toHaveBeenLastCalledWith('hangup');
    expect(play.mock.invocationCallOrder.at(-1)).toBeLessThan(set.mock.invocationCallOrder.at(-1)!);
    expect(set).toHaveBeenLastCalledWith(false, false);
    expect(jest.getTimerCount()).toBe(0);
    stop();
  });

  it('another device on this account should not answer an outgoing call', () => {
    const { store, update, play, stop } = listen();
    store.update((s) => ({
      ...s,
      call: { ...s.call, dialing: { call: null, account: ADA, roomId: '!r' } },
    }));
    update({ phase: 'Connecting' });
    const ownDevice = { ...grace, key: 'other-device', person: { ...grace.person, id: ADA } };
    update({ participants: [ownDevice] });
    expect(store.getState().call.dialing?.call).toBe(1);
    expect(play.mock.calls).toEqual([['calling']]);
    update({ participants: [ownDevice, grace] });
    expect(play.mock.calls).toEqual([['calling'], [null], ['pickup']]);
    expect(jest.getTimerCount()).toBe(0);
    stop();
  });

  it('a delayed release should never reset the next call’s route', () => {
    const { update, set, end, stop } = listen();
    update({});
    end();
    update({ call: 2, video: true });
    jest.advanceTimersByTime(500);
    expect(set).toHaveBeenLastCalledWith(true, true);
    stop();
  });

  it('a MatrixRTC invitation should turn into quiet waiting after thirty seconds', () => {
    const { store, update, play, stop } = listen();
    store.update((s) => ({
      ...s,
      call: { ...s.call, dialing: { call: null, account: ADA, roomId: '!r' } },
    }));
    update({ phase: 'Connecting' });
    update({});
    expect(play.mock.calls).toEqual([['calling']]);
    jest.advanceTimersByTime(30_000);
    expect(store.getState().call.dialing).toBeNull();
    expect(store.getState().call.current).not.toBeNull();
    expect(play).toHaveBeenLastCalledWith(null);
    expect(jest.getTimerCount()).toBe(0);
    stop();
  });

  it('turning off ring sounds should stop the pulse and silence subsequent cues', () => {
    const { store, update, play, end, stop } = listen();
    update({ phase: 'Calling' });
    store.update((s) => ({ ...s, settings: { ...s.settings, ringSound: false } }));
    jest.advanceTimersByTime(9000);
    update({ participants: [grace] });
    end();
    expect(play.mock.calls).toEqual([['calling'], [null]]);
    stop();
  });
});
