import { detachedEngine } from '@better-matrix/matrix-native/client';

import { ADA } from '../../test/fixtures';
import { focusTimeline, roomOnScreen, timelineOnScreen } from '../focus';
import { Store } from '../store';
import { roomKey, threadKey } from '../timeline';

it('leaving a room should preserve focus on the thread opened from it', () => {
  const store = new Store(detachedEngine().engine);
  const room = roomKey('!r:x');
  const thread = threadKey(room.room_id, '$root');
  const leaveRoom = focusTimeline(store, ADA, room);
  const leaveThread = focusTimeline(store, ADA, thread);
  leaveRoom();
  const focused = store.getState().focusedTimeline;

  expect(roomOnScreen(focused, ADA, room.room_id)).toBe(true);
  expect(timelineOnScreen(focused, ADA, room)).toBe(false);
  expect(timelineOnScreen(focused, ADA, thread)).toBe(true);
  leaveThread();
  expect(store.getState().focusedTimeline).toBeNull();
});
