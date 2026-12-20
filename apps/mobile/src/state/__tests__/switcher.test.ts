import type { RoomSummary, SpaceSummary } from '@better-matrix/matrix-native/types';

import { ADA, roomSummary, spaceSummary, summary } from '../../test/fixtures';
import { apply, initialState } from '../reducer';
import { accountName, foldsOthers, switcherAccounts } from '../switcher';
import type { State } from '../types';

const HOBBY = '@ada:hobby.example';

function signedIn(
  accounts: Record<string, { rooms: RoomSummary[]; spaces: SpaceSummary[] }>,
): State {
  let state = initialState();

  for (const [account, { rooms, spaces }] of Object.entries(accounts)) {
    state = apply(state, { type: 'AccountAdded', data: summary(account) });
    state = apply(state, {
      type: 'RoomsUpdated',
      data: { account, list: { rooms, spaces, invitations: [] } },
    });
  }

  return { ...state, active: ADA };
}

describe('accountName', () => {
  it('should be none when the engine gives the Matrix ID for a missing name', () => {
    const names = ['Ada', ADA].map((display_name) =>
      accountName({ ...summary(ADA), display_name }),
    );

    expect(names).toEqual(['Ada', null]);
  });
});

describe('switcherAccounts', () => {
  const state = signedIn({
    [ADA]: {
      rooms: [{ ...roomSummary('!a'), unread: 5 }],
      spaces: [spaceSummary('!work', ['!a'])],
    },
    [HOBBY]: { rooms: [{ ...roomSummary('!b'), unread: 1 }], spaces: [] },
  });

  it('should list each account with its Home and spaces, and how many are unread', () => {
    expect(
      switcherAccounts(state).map((a) => [
        a.summary.id,
        a.unread,
        a.scopes.map((s) => [s.space, s.unread]),
      ]),
    ).toEqual([
      [
        ADA,
        1,
        [
          [null, 0],
          ['!work', 1],
        ],
      ],
      [HOBBY, 1, [[null, 1]]],
    ]);
  });

  it('should select only the scope on screen', () => {
    const selected = switcherAccounts(state).flatMap((a) =>
      a.scopes.filter((s) => s.selected).map((s) => [a.summary.id, s.space]),
    );

    expect(selected).toEqual([[ADA, null]]);
  });
});

describe('foldsOthers', () => {
  const spaces = (count: number) =>
    Array.from({ length: count }, (_, i) => spaceSummary(`!s${i}`, []));

  it('a short list should show every account open', () => {
    const state = signedIn({
      [ADA]: { rooms: [], spaces: spaces(3) },
      [HOBBY]: { rooms: [], spaces: spaces(2) },
    });

    expect(foldsOthers(switcherAccounts(state))).toBe(false);
  });

  it('a long list should fold the other accounts', () => {
    const state = signedIn({
      [ADA]: { rooms: [], spaces: spaces(6) },
      [HOBBY]: { rooms: [], spaces: spaces(3) },
    });

    expect(foldsOthers(switcherAccounts(state))).toBe(true);
  });

  it('a lone account should never fold', () => {
    expect(
      foldsOthers(switcherAccounts(signedIn({ [ADA]: { rooms: [], spaces: spaces(20) } }))),
    ).toBe(false);
  });
});
