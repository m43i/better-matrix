// What the header's two menus choose between. The switcher, behind Home's title: the account on
// screen's Home and spaces. And the account menu's list: the signed-in accounts, the only place
// that names another one. Each says how many conversations want attention.

import type { AccountSummary, MediaRef } from '@better-matrix/matrix-native/types';

import { accountUnread, orderedSpaces, sameScope, unreadCount } from './sections';
import { activeAccount } from './selectors';
import type { Scope, State } from './types';

/** Home or a space of the account on screen. (Types, not interfaces, so views compare them with `sameJson`.) */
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

export type AccountChoice = {
  summary: AccountSummary;
  /** It is the account on screen. */
  active: boolean;
  /** How many of its conversations want attention, each once. */
  unread: number;
};

/** The name an account goes by beside its Matrix ID; `null` without one (the engine gives the ID). */
export function accountName(summary: AccountSummary): string | null {
  return summary.display_name && summary.display_name !== summary.id ? summary.display_name : null;
}

/** The scope a switcher entry stands for. */
export function scopeOf(space: string | null): Scope {
  return space === null ? 'home' : { space };
}

/** Home and the spaces of the account on screen, in the sidebar's order. */
export function switcherScopes(state: State): SwitcherScope[] {
  const account = activeAccount(state);

  if (!account) return [];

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
      selected: sameScope(account.scope, scope),
      unread: unreadCount(account, scope),
    };
  };

  return [
    entry(null, null, null),
    ...orderedSpaces(account.spaces, account.sidebar).map((space) =>
      entry(space.room_id, space.name, space.avatar),
    ),
  ];
}

/** Every signed-in account, in the order they were added. */
export function accountChoices(state: State): AccountChoice[] {
  return state.accounts.map((account) => ({
    summary: account.summary,
    active: account.summary.id === state.active,
    unread: accountUnread(account),
  }));
}

/** Whether an account not on screen has something new. */
export function othersUnread(state: State): boolean {
  return accountChoices(state).some((choice) => !choice.active && choice.unread > 0);
}
