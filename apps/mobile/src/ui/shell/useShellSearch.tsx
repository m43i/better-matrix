// The Search tab's search, wired for its screen: the bar, the term typed, and the results to show
// in the tab's place while there is one. The search key opens a typed link at once.

import type { AccountId } from '@better-matrix/matrix-native/types';
import { router } from 'expo-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { t } from '../../i18n';
import { routes } from '../../routes';
import { type Permalink, parseTyped } from '../../state/permalinks';
import { useAppStore, useStore } from '../../state/react';
import { account as accountOf } from '../../state/selectors';
import { beginJump } from '../links/open';
import { useShown } from '../useShown';
import { SearchResults } from './SearchResults';
import { openSearchLink } from './searchLink';
import { ShellSearch, type ShellSearchHandle } from './ShellSearch';

export interface ShellSearchView {
  /** The bar: the header's on iOS, a field to put above the tab's content on Android. */
  bar: ReactNode;
  /** The results while something is typed, to show in place of the tab's content. */
  results: ReactNode | null;
}

/** The results for an account, which follow all of it, so the tab itself needn't. */
function AccountSearchResults({
  id,
  term,
  onPicked,
  onChat,
  onLink,
}: {
  id: AccountId;
  term: string;
  onPicked: () => void;
  onChat: (opening: Promise<string>) => void;
  onLink: (link: Permalink) => void;
}) {
  const account = useStore((s) => accountOf(s, id));

  return account ? (
    <SearchResults
      account={account}
      term={term}
      onPicked={onPicked}
      onChat={onChat}
      onLink={onLink}
    />
  ) : null;
}

export function useShellSearch(account: AccountId | undefined): ShellSearchView {
  const store = useAppStore();
  const handle = useRef<ShellSearchHandle>(null);
  // What was typed belongs to the account it was typed for: another one's homeserver never
  // hears it.
  const [typed, setTyped] = useState({ account, term: '' });
  const term = typed.account === account ? typed.term : '';
  const clear = () => handle.current?.clear();
  useEffect(() => () => handle.current?.clear(), [account]);
  // This screen's, not the results list's: the list goes away as the search empties.
  const shown = useShown();
  const here = () => shown.current && store.getState().active === account;

  const openLink = (link: Permalink) => openSearchLink(store, link, account ?? null, here, clear);

  const openChat = (opening: Promise<string>) => {
    if (account === undefined) return;
    const wanted = beginJump(here);
    clear();
    opening.then(
      (roomId) => {
        if (wanted()) router.push(routes.room(account, roomId));
      },
      // The notice says why.
      () => undefined,
    );
  };

  const submit = (text: string) => {
    const link = parseTyped(text);

    if (link !== null) openLink(link);
  };

  const bar = (
    <ShellSearch
      ref={handle}
      placeholder={t('mobile.shell.search')}
      onChange={(text) => setTyped({ account, term: text })}
      onSubmit={submit}
    />
  );

  return {
    bar,
    results:
      account !== undefined && term.trim() !== '' ? (
        // One search per account: switching accounts starts its directory search afresh.
        <AccountSearchResults
          key={account}
          id={account}
          term={term}
          onPicked={clear}
          onChat={openChat}
          onLink={openLink}
        />
      ) : null,
  };
}
