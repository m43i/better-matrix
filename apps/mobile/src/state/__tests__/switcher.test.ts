import type { RoomSummary, SpaceSummary } from '@better-matrix/matrix-native/types';

import { ADA, roomSummary, spaceSummary, summary } from '../../test/fixtures';
import { apply, initialState } from '../reducer';
import { accountChoices, accountName, othersUnread, switcherScopes } from '../switcher';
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

const state = signedIn({
  [ADA]: {
    rooms: [{ ...roomSummary('!a'), unread: 5 }],
    spaces: [spaceSummary('!work', ['!a'])],
  },
  [HOBBY]: { rooms: [{ ...roomSummary('!b'), unread: 1 }], spaces: [] },
});

describe('switcherScopes', () => {
  it('should list Home and the spaces of the account on screen alone, and how many are unread', () => {
    expect(switcherScopes(state).map((s) => [s.space, s.unread])).toEqual([
      [null, 0],
      ['!work', 1],
    ]);
  });

  it('should select the scope on screen', () => {
    const selected = switcherScopes(state).filter((s) => s.selected);

    expect(selected.map((s) => s.space)).toEqual([null]);
  });
});

describe('accountChoices', () => {
  it('should list every account, the one on screen marked, and how many are unread', () => {
    expect(accountChoices(state).map((a) => [a.summary.id, a.active, a.unread])).toEqual([
      [ADA, true, 1],
      [HOBBY, false, 1],
    ]);
  });
});

describe('othersUnread', () => {
  it('should say only whether an account not on screen has something new', () => {
    const read = signedIn({
      [ADA]: { rooms: [{ ...roomSummary('!a'), unread: 5 }], spaces: [] },
      [HOBBY]: { rooms: [], spaces: [] },
    });

    expect([othersUnread(state), othersUnread(read)]).toEqual([true, false]);
  });
});
