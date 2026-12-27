// The room or thread on screen keeps notifications quiet and its composer out of Drafts.

import type { AccountId, TimelineKey } from '@better-matrix/matrix-native/types';

import type { Store } from './store';
import type { State } from './types';

/** A newer screen may already have taken focus by the time the previous one leaves. */
export function focusTimeline(store: Store, account: AccountId, key: TimelineKey): () => void {
  const focusedTimeline = { account, key };
  store.update((s) => ({ ...s, focusedTimeline }));

  return () =>
    store.update((s) =>
      s.focusedTimeline === focusedTimeline ? { ...s, focusedTimeline: null } : s,
    );
}

export function timelineOnScreen(
  focused: State['focusedTimeline'],
  account: AccountId,
  key: TimelineKey,
): boolean {
  return (
    focused?.account === account &&
    focused.key.room_id === key.room_id &&
    focused.key.thread === key.thread
  );
}

/** Whether the room or any of its threads is on screen. */
export function roomOnScreen(
  focused: State['focusedTimeline'],
  account: AccountId,
  roomId: string,
): boolean {
  return focused?.account === account && focused.key.room_id === roomId;
}
