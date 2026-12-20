// Looking at the Activity tab sees what it lists: while it is on show and the app in front, its
// unseen entries are marked seen, and stay highlighted until the user leaves the tab.

import type { AccountId, Activity } from '@better-matrix/matrix-native/types';
import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { seeActivity } from '../../state/actions/activity';
import { type ActivityFilter, seenUpTo } from '../../state/activity';
import { useAppStore } from '../../state/react';

const NONE: ReadonlySet<string> = new Set();

/** The entries that were new when the user came to the tab, by event ID. */
export function useSeen(
  account: AccountId,
  entries: readonly Activity[],
  filter: ActivityFilter,
): ReadonlySet<string> {
  const store = useAppStore();
  const focused = useIsFocused();
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [fresh, setFresh] = useState(NONE);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setActive(state === 'active'),
    );

    return () => subscription.remove();
  }, []);

  const unseen = entries.flatMap((entry) => (entry.unseen ? [entry.event_id] : []));
  const onShow = focused && active;

  if (onShow && unseen.some((id) => !fresh.has(id))) setFresh(new Set([...fresh, ...unseen]));

  if (!focused && fresh.size > 0) setFresh(NONE);

  const upTo = seenUpTo(entries, filter);
  useEffect(() => {
    if (onShow && upTo !== null) seeActivity(store, account, upTo);
  }, [onShow, upTo, store, account]);

  return fresh;
}
