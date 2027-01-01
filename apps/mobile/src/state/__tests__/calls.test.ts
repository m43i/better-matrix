import { detachedEngine } from '@better-matrix/matrix-native/client';
import type { CallInfo, Command, IncomingCall } from '@better-matrix/matrix-native/types';

import { type CallPermissions, installCallAudio } from '../../engine/callMedia';
import {
  answerCall,
  callEffect,
  declineCall,
  hangUp,
  moveSelfView,
  pinCallTile,
  setCallLayout,
  setCallStrip,
  showCallChat,
  startCall,
  toggleCallFit,
  toggleCallSelf,
  toggleCamera,
  toggleMicrophone,
} from '../actions/calls';
import { roomSummary, summary, GRACE } from '../../test/fixtures';
import { isCalling } from '../callView';
import { camera } from '../callLayout';
import { Store } from '../store';

const ADA = '@ada:example.org';

// The phone's permissions, as each test sets them: `null` means the system has to be asked.
let known: CallPermissions | null = { microphone: true, camera: true };

let asked: CallPermissions = { microphone: true, camera: true };

const access = {
  prepare: () => undefined,
  known: () => known,
  ask: () => Promise.resolve(asked),
};

function setup() {
  const { engine, sent } = detachedEngine();
  const store = new Store(engine);
  store.addEffect(callEffect);
  const commands = () => sent.map((s) => s.command);

  const finish = (request: number, error?: string) =>
    engine.emit({
      type: 'Finished',
      data: { request, result: error === undefined ? { Ok: null } : { Err: error } },
    });

  return { engine, store, sent, commands, finish };
}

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

const ring: IncomingCall = {
  account: ADA,
  room_id: '!r',
  caller: { id: '@g:x', name: 'Grace', avatar: null },
  video: true,
  via: 'Rtc',
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  known = { microphone: true, camera: true };
  asked = { microphone: true, camera: true };
});

describe('outgoing calls', () => {
  function chat(participants: string[] = [], via: CallInfo['via'] = 'Rtc') {
    const data = setup();

    const room = {
      ...roomSummary('!r', 'Grace', 'Direct'),
      dm_users: [GRACE],
      call: { via, participants },
    };

    data.engine.emit({ type: 'AccountAdded', data: summary(ADA) });
    data.engine.emit({
      type: 'RoomsUpdated',
      data: { account: ADA, list: { rooms: [room], spaces: [], invitations: [] } },
    });

    return data;
  }

  it('should wait for a person after joining the server, only until they first arrive', () => {
    const { store, engine } = chat();
    void startCall(store, ADA, '!r', true, access);
    engine.emit({ type: 'CallUpdated', data: call({ phase: 'Connecting' }) });
    expect(isCalling(store.getState().call)).toBe(true);
    engine.emit({ type: 'CallUpdated', data: call() });
    expect(isCalling(store.getState().call)).toBe(true);

    const participant = {
      key: GRACE,
      person: ring.caller,
      camera: null,
      screen: null,
      muted: false,
    };

    engine.emit({ type: 'CallUpdated', data: call({ participants: [participant] }) });
    expect(isCalling(store.getState().call)).toBe(false);
    engine.emit({ type: 'CallUpdated', data: call() });
    expect(isCalling(store.getState().call)).toBe(false);
  });

  it('should show and sound the outgoing call when startup discovery switches Direct to MatrixRTC', async () => {
    const { store, engine } = chat([], 'Direct');
    const play = jest.fn();
    const stop = installCallAudio(store, jest.fn(), play);

    try {
      void startCall(store, ADA, '!r', true, access);
      engine.emit({ type: 'CallUpdated', data: call({ phase: 'Connecting' }) });
      await flush();
      expect(isCalling(store.getState().call)).toBe(true);
      engine.emit({ type: 'CallUpdated', data: call() });
      await flush();
      expect(isCalling(store.getState().call)).toBe(true);
      expect(play.mock.calls).toEqual([['calling']]);
    } finally {
      stop();
    }
  });

  it('two taps during discovery should start one invitation and keep its calling tone', async () => {
    const { store, engine, sent, finish } = chat([], 'Direct');
    const play = jest.fn();
    const stop = installCallAudio(store, jest.fn(), play);

    try {
      const first = startCall(store, ADA, '!r', true, access);
      finish(sent[0]!.request);
      await first;
      void startCall(store, ADA, '!r', true, access);
      expect(sent).toHaveLength(1);
      engine.emit({ type: 'CallUpdated', data: call({ phase: 'Connecting' }) });
      await flush();
      engine.emit({ type: 'CallUpdated', data: call() });
      await flush();
      expect(isCalling(store.getState().call)).toBe(true);
      expect(play.mock.calls).toEqual([['calling']]);
    } finally {
      stop();
    }
  });

  it('a call ending before its first update should allow an immediate retry', () => {
    const { store, engine, sent } = chat();
    void startCall(store, ADA, '!r', true, access);
    engine.emit({
      type: 'CallEnded',
      data: {
        account: ADA,
        room_id: '!r',
        call: 1,
        reason: { type: 'Failed', data: 'unavailable' },
      },
    });
    expect(store.getState().call.dialing).toBeNull();
    void startCall(store, ADA, '!r', true, access);
    expect(sent).toHaveLength(2);
    engine.emit({ type: 'CallUpdated', data: call({ call: 2, phase: 'Connecting' }) });
    expect(isCalling(store.getState().call)).toBe(true);
  });

  it('a previous call ending in another room should leave a pending invitation intact', () => {
    const { store, engine } = chat();
    void startCall(store, ADA, '!r', true, access);
    engine.emit({ type: 'CallUpdated', data: call({ room_id: '!previous', phase: 'Connecting' }) });
    engine.emit({
      type: 'CallEnded',
      data: { account: ADA, room_id: '!previous', call: 1, reason: { type: 'HungUp' } },
    });
    engine.emit({ type: 'CallUpdated', data: call({ call: 2, phase: 'Connecting' }) });
    expect(isCalling(store.getState().call)).toBe(true);
  });

  it('joining an existing call should not start a new outgoing ring', () => {
    const { store, engine } = chat([GRACE]);
    void startCall(store, ADA, '!r', true, access);
    engine.emit({ type: 'CallUpdated', data: call({ phase: 'Connecting' }) });
    expect(isCalling(store.getState().call)).toBe(false);
  });

  it('a failed start should leave no outgoing invite for a later call', async () => {
    const { store, finish, sent } = chat();
    const done = startCall(store, ADA, '!r', true, access);
    finish(sent[0]!.request, 'failed');
    await done;
    expect(store.getState().call.dialing).toBeNull();
  });
});

describe('starting a call', () => {
  it('should start a video call at once when the camera is allowed', () => {
    const { store, commands } = setup();
    void startCall(store, ADA, '!r', true, access);
    expect(commands()).toEqual<Command[]>([
      { type: 'StartCall', data: { account: ADA, room_id: '!r', video: true } },
    ]);
  });

  it('should ask first and start once the microphone is allowed', async () => {
    known = null;
    const { store, commands } = setup();
    const done = startCall(store, ADA, '!r', false, access);
    expect(commands()).toEqual([]);
    await flush();
    expect(commands()).toEqual<Command[]>([
      { type: 'StartCall', data: { account: ADA, room_id: '!r', video: false } },
    ]);
    void done;
  });

  it('should not start without the microphone and say why', async () => {
    known = null;
    asked = { microphone: false, camera: false };
    const { store, commands } = setup();
    await startCall(store, ADA, '!r', false, access);
    expect(commands()).toEqual([]);
    expect(store.getState().notices.map((n) => n.message)).toEqual([
      'Calls need the microphone. Allow it in the system settings.',
    ]);
  });

  it('should start without video when the camera is refused', async () => {
    known = null;
    asked = { microphone: true, camera: false };
    const { store, commands } = setup();
    void startCall(store, ADA, '!r', true, access);
    await flush();
    expect(commands()).toEqual<Command[]>([
      { type: 'StartCall', data: { account: ADA, room_id: '!r', video: false } },
    ]);
  });

  it('should word a failed start as the desktop does', async () => {
    const { store, sent, finish } = setup();
    const done = startCall(store, ADA, '!r', false, access);
    finish(sent[0]!.request, 'no call service');
    await done;
    expect(store.getState().notices.map((n) => n.message)).toEqual([
      'The call failed: no call service',
    ]);
  });
});

describe('rings', () => {
  it('should answer a ring with video and take its card away', () => {
    const { engine, store, commands } = setup();
    engine.emit({ type: 'IncomingCall', data: ring });
    void answerCall(store, ADA, '!r', true, access);
    expect(store.getState().call.rings).toEqual([]);
    expect(commands()).toEqual<Command[]>([
      { type: 'AnswerCall', data: { account: ADA, room_id: '!r', video: true } },
    ]);
  });

  it('should decline a ring it cannot answer without the microphone', async () => {
    known = null;
    asked = { microphone: false, camera: false };
    const { store, commands } = setup();
    void answerCall(store, ADA, '!r', false, access);
    await flush();
    expect(commands()).toEqual<Command[]>([
      { type: 'DeclineCall', data: { account: ADA, room_id: '!r' } },
    ]);
  });

  it('should decline a ring and take its card away', () => {
    const { engine, store, commands } = setup();
    engine.emit({ type: 'IncomingCall', data: ring });
    void declineCall(store, ADA, '!r');
    expect(store.getState().call.rings).toEqual([]);
    expect(commands()).toEqual<Command[]>([
      { type: 'DeclineCall', data: { account: ADA, room_id: '!r' } },
    ]);
  });
});

describe('the call under way', () => {
  it('should mute an open microphone', () => {
    const { engine, store, commands } = setup();
    engine.emit({ type: 'CallUpdated', data: call() });
    void toggleMicrophone(store);
    expect(commands()).toEqual<Command[]>([
      { type: 'SetCallMedia', data: { type: 'Microphone', data: false } },
    ]);
  });

  it('should turn the camera on when it is off', () => {
    const { engine, store, commands } = setup();
    engine.emit({ type: 'CallUpdated', data: call() });
    void toggleCamera(store, access);
    expect(commands()).toEqual<Command[]>([
      { type: 'SetCallMedia', data: { type: 'Camera', data: true } },
    ]);
  });

  it('should turn a filming camera off without asking for anything', () => {
    known = null;
    const { engine, store, commands } = setup();
    engine.emit({ type: 'CallUpdated', data: call({ camera: 3 }) });
    void toggleCamera(store, access);
    expect(commands()).toEqual<Command[]>([
      { type: 'SetCallMedia', data: { type: 'Camera', data: false } },
    ]);
  });

  it('should hang up', () => {
    const { store, commands } = setup();
    void hangUp(store);
    expect(commands()).toEqual<Command[]>([{ type: 'HangUp' }]);
  });
});

describe('notices', () => {
  it('should say a call was declined when it ends that way', () => {
    const { engine, store } = setup();
    engine.emit({ type: 'CallUpdated', data: call() });
    engine.emit({
      type: 'CallEnded',
      data: { account: ADA, room_id: '!r', call: 1, reason: { type: 'Declined' } },
    });
    expect(store.getState().notices.map((n) => n.message)).toEqual(['The call was declined.']);
  });

  it('should say nothing when a replaced call ends', () => {
    const { engine, store } = setup();
    engine.emit({ type: 'CallUpdated', data: call({ call: 2 }) });
    engine.emit({
      type: 'CallEnded',
      data: { account: ADA, room_id: '!r', call: 1, reason: { type: 'Declined' } },
    });
    expect(store.getState().notices).toEqual([]);
  });

  it('should show why the camera failed to turn on', () => {
    const { engine, store } = setup();
    engine.emit({ type: 'CallMediaFailed', data: 'camera busy' });
    expect(store.getState().notices.map((n) => n.message)).toEqual([
      "Couldn't turn that on: camera busy",
    ]);
  });
});

describe('the call view', () => {
  const grace = {
    key: 'grace',
    person: { id: '@g:x', name: 'Grace', avatar: null },
    muted: false,
    camera: 1,
    screen: null,
  };

  it('should start a call with the automatic layout and self-view', () => {
    const { store, engine } = setup();
    engine.emit({ type: 'CallUpdated', data: call({ participants: [grace] }) });
    expect(store.getState().call.view).toMatchObject({
      layout: { type: 'Auto' },
      showSelf: true,
      chat: false,
      page: 0,
    });
  });

  it('choosing a layout should start at its first page', () => {
    const { store, engine } = setup();
    engine.emit({ type: 'CallUpdated', data: call({ participants: [grace] }) });
    store.update((s) => ({ ...s, call: { ...s.call, view: { ...s.call.view, page: 3 } } }));
    setCallLayout(store, { type: 'Grid' });
    expect([store.getState().call.view.layout, store.getState().call.view.page]).toEqual([
      { type: 'Grid' },
      0,
    ]);
  });

  it('selecting a tile should pin that surface', () => {
    const { store, engine } = setup();
    engine.emit({ type: 'CallUpdated', data: call({ participants: [grace] }) });
    pinCallTile(store, camera('grace'));
    expect(store.getState().call.view.layout).toEqual({ type: 'Focus', pin: camera('grace') });
  });

  it('a pinned participant leaving should restore the automatic layout', () => {
    const { store, engine } = setup();
    engine.emit({ type: 'CallUpdated', data: call({ participants: [grace] }) });
    pinCallTile(store, camera('grace'));
    engine.emit({ type: 'CallUpdated', data: call() });
    expect(store.getState().call.view.layout).toEqual({ type: 'Auto' });
  });

  it('the same call should keep the view through updates', () => {
    const { store, engine } = setup();
    engine.emit({ type: 'CallUpdated', data: call({ participants: [grace] }) });
    toggleCallSelf(store);
    showCallChat(store, true);
    engine.emit({ type: 'CallUpdated', data: call({ participants: [grace], microphone: false }) });
    expect(store.getState().call.view).toMatchObject({ showSelf: false, chat: true });
  });

  it('another call should start from the default view', () => {
    const { store, engine } = setup();
    engine.emit({ type: 'CallUpdated', data: call({ participants: [grace] }) });
    showCallChat(store, true);
    engine.emit({ type: 'CallUpdated', data: call({ call: 2, participants: [grace] }) });
    expect(store.getState().call.view.chat).toBe(false);
  });

  it('the end of a call should forget its view', () => {
    const { store, engine } = setup();
    engine.emit({ type: 'CallUpdated', data: call({ participants: [grace] }) });
    setCallLayout(store, { type: 'Grid' });
    engine.emit({
      type: 'CallEnded',
      data: { account: ADA, room_id: '!r', call: 1, reason: { type: 'HungUp' } },
    });
    expect(store.getState().call.view.layout).toEqual({ type: 'Auto' });
  });

  it('should change no view without a call', () => {
    const { store } = setup();
    const before = store.getState();
    showCallChat(store, true);
    expect(store.getState()).toBe(before);
  });

  it('dragging the divider should keep the strip within its bounds', () => {
    const { store, engine } = setup();
    engine.emit({ type: 'CallUpdated', data: call({ participants: [grace] }) });
    setCallStrip(store, 0.9);
    expect(store.getState().call.view.strip).toBe(0.4);
  });

  it('dropping the self-view should move it to that corner for the call', () => {
    const { store, engine } = setup();
    engine.emit({ type: 'CallUpdated', data: call({ participants: [grace] }) });
    moveSelfView(store, 'topLeft');
    expect(store.getState().call.view.selfCorner).toBe('topLeft');
  });

  it('a camera on a phone’s stage should switch from filling its tile to its full image', () => {
    const { store, engine } = setup();
    engine.emit({ type: 'CallUpdated', data: call({ video: true, participants: [grace] }) });
    toggleCallFit(store, camera('grace'), true);
    expect(store.getState().call.view.fullVideo).toEqual({ 'camera:grace': true });
  });
});
