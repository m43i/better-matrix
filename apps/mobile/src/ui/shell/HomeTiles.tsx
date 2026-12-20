// The tiles at the top of Home: the account's own places that are no conversation, catching up (and
// on how many conversations), the threads it takes part in (and how many new replies), its drafts
// (and how many) and the messages it saved.
// They belong to the account, so every scope shows them.

import type { AccountId } from '@better-matrix/matrix-native/types';
import { useEffect, useMemo } from 'react';

import { t } from '../../i18n';
import { routes } from '../../routes';
import { listDrafts } from '../../state/actions/drafts';
import { unseenThreads } from '../../state/activity';
import { listedDrafts } from '../../state/drafts';
import { useAppStore, useStore } from '../../state/react';
import { unreadOf } from '../../state/sections';
import { account as accountOf } from '../../state/selectors';
import { Tile, Tiles } from '../Tiles';

export function HomeTiles({ account }: { account: AccountId }) {
  const store = useAppStore();
  const rooms = useStore((s) => accountOf(s, account)?.rooms);
  const unread = useMemo(() => unreadOf(rooms ?? []).length, [rooms]);

  const drafts = useStore((s) => {
    const data = accountOf(s, account);

    return data ? listedDrafts(data).length : 0;
  });

  const threads = useStore((s) => {
    const data = accountOf(s, account);

    return data ? unseenThreads(data) : 0;
  });

  useEffect(() => listDrafts(store, account), [store, account]);

  return (
    <Tiles>
      <Tile
        testID="home-catch-up"
        icon="cards"
        title={t('mobile.shell.catch_up')}
        count={unread}
        href={routes.catchUp(account)}
      />
      <Tile
        testID="home-threads"
        icon="thread"
        title={t('info.threads')}
        count={threads}
        href={routes.activity('threads')}
      />
      <Tile
        testID="home-drafts"
        icon="pencil"
        title={t('drafts.title')}
        count={drafts}
        href={routes.drafts(account)}
      />
      <Tile
        testID="home-saved"
        icon="bookmark"
        title={t('mobile.shell.saved')}
        href={routes.saved(account)}
      />
    </Tiles>
  );
}
