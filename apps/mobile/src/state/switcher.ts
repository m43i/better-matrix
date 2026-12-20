// The switcher: every signed-in account with its own Home and spaces, and how many conversations
// want attention in each, to pick what the tabs show. It is the only place that names another
// account. iOS draws it as the title's menu, Android as a side drawer (`ui/shell/Switcher`).

import type { AccountSummary, MediaRef } from '@better-matrix/matrix-native/types';

import { accountUnread, orderedSpaces, sameScope, unreadCount } from './sections';
import type { Scope, State } from './types';

/** One scope of an account: Home or a space. (Types, not interfaces, so views compare them with `sameJson`.) */
export type SwitcherScope = {
  /** The space's room ID; `null` for Home. */
  space: string | null;
  /** The space's name; `null` for Home, which the view names. */
  name: string | null;
  avatar: MediaRef | null;
  /** It is what the Home tab shows now. */
  selected: boolean;
  /** How many of its conversations want attention. */
  unread: number;
};

export type SwitcherAccount = {
  summary: AccountSummary;
  /** It is the account on screen. */
  active: boolean;
  /** How many of its conversations want attention, each once. */
  unread: number;
  scopes: SwitcherScope[];
};

/** The name an account goes by beside its Matrix ID; `null` without one (the engine gives the ID). */
export function accountName(summary: AccountSummary): string | null {
  return summary.display_name && summary.display_name !== summary.id ? summary.display_name : null;
}

/** The scope a switcher entry stands for. */
export function scopeOf(space: string | null): Scope {
  return space === null ? 'home' : { space };
}

/** Every account with its scopes, in the order the accounts were added. */
export function switcherAccounts(state: State): SwitcherAccount[] {
  return state.accounts.map((account) => {
    const active = account.summary.id === state.active;

    const entry = (
      space: string | null,
      name: string | null,
      avatar: MediaRef | null,
    ): SwitcherScope => {
      const scope = scopeOf(space);

      return {
        space,
        name,
        avatar,
        selected: active && sameScope(account.scope, scope),
        unread: unreadCount(account, scope),
      };
    };

    return {
      summary: account.summary,
      active,
      unread: accountUnread(account),
      scopes: [
        entry(null, null, null),
        ...orderedSpaces(account.spaces, account.sidebar).map((space) =>
          entry(space.room_id, space.name, space.avatar),
        ),
      ],
    };
  });
}

/** The most entries iOS's menu lists before the accounts not on screen fold into submenus. */
export const FOLD_AFTER = 8;

/** Whether the menu folds the accounts not on screen, to stay short enough to read at once. */
export function foldsOthers(accounts: readonly SwitcherAccount[]): boolean {
  return accounts.length > 1 && accounts.reduce((all, a) => all + a.scopes.length, 0) > FOLD_AFTER;
}
