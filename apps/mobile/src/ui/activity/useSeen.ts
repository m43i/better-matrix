// Looking at the Activity tab sees what it lists: while it is on show and the app in front, its
// unseen entries are marked seen, and stay highlighted until the user leaves the tab.

import type { AccountId, Activity } from '@better-matrix/matrix-native/types';
import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { seeActivity } from '../../state/actions/activity';
import { type ActivityFilter, markNew, seenUpTo } from '../../state/activity';
import { useAppStore } from '../../state/react';

const NONE: ReadonlySet<string> = new Set();

/** The entries that were new when the user came to the tab, or came since, by event ID. */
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

  const onShow = focused && active;
  const marked = onShow ? markNew(fresh, entries, filter) : fresh;

  if (marked !== fresh) setFresh(marked);

  if (!focused && fresh.size > 0) setFresh(NONE);

  const upTo = seenUpTo(entries, filter);
  useEffect(() => {
    if (onShow && upTo !== null) seeActivity(store, account, upTo);
  }, [onShow, upTo, store, account]);

  return fresh;
}
