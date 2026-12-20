import { detachedEngine } from '@better-matrix/matrix-native/client';
import type { Activity, ActivityKind } from '@better-matrix/matrix-native/types';

import { ADA, summary } from '../../test/fixtures';
import { seeActivity } from '../actions/activity';
import { setIgnored } from '../actions/safety';
import {
  activityCount,
  activityItems,
  type ActivityFilter,
  markNew,
  seenUpTo,
  unseenThreads,
} from '../activity';
import { Store } from '../store';
import type { AccountData } from '../types';

function entry(id: string, kind: ActivityKind, timestamp_ms: number, unseen = false): Activity {
  return {
    kind,
    room_id: '!room:x',
    event_id: id,
    message_id: id,
    thread: null,
    person: { id: '@grace:x', name: 'Grace', avatar: null },
    message: 'Text',
    body: 'hello',
    timestamp_ms,
    unseen,
  };
}

const FEED = [
  entry('$call', { MissedCall: { video: false } }, 4),
  entry('$thread', 'Thread', 3, true),
  entry('$mention', 'Mention', 2, true),
  entry('$reaction', { Reaction: { key: '👍' } }, 1),
];

function setUp(hideStrangers = false) {
  const { engine, sent } = detachedEngine();
  const store = new Store(engine);
  engine.emit({ type: 'AccountAdded', data: summary(ADA) });
  engine.emit({ type: 'Activity', data: { account: ADA, entries: FEED } });
  engine.emit({
    type: 'RoomsUpdated',
    data: {
      account: ADA,
      list: {
        rooms: [],
        spaces: [],
        invitations: [
          {
            room_id: '!invited:x',
            name: 'Invited',
            avatar: null,
            topic: null,
            kind: 'Group',
            space: false,
            inviter: { id: '@stranger:x', name: 'Stranger', avatar: null },
            stranger: true,
          },
        ],
      },
    },
  });

  if (hideStrangers)
    engine.emit({
      type: 'Safety',
      data: {
        account: ADA,
        safety: {
          ignored: [],
          media: 'Always',
          invite_pictures: true,
          hide_stranger_invites: true,
          send_read_receipts: true,
        },
      },
    });

  return { engine, store, sent };
}

function accountOf(store: Store): AccountData {
  const [account] = store.getState().accounts;

  if (!account) throw new Error('no account');

  return account;
}

function listed(store: Store, filter: ActivityFilter): string[] {
  return activityItems(accountOf(store), filter).map((item) =>
    item.type === 'entry' ? item.entry.event_id : item.invitation.room_id,
  );
}

describe('activityItems', () => {
  it('should list the invitations, then the feed as the engine orders it', () => {
    expect(listed(setUp().store, 'all')).toEqual([
      '!invited:x',
      '$call',
      '$thread',
      '$mention',
      '$reaction',
    ]);
  });

  it.each<[ActivityFilter, string]>([
    ['mentions', '$mention'],
    ['threads', '$thread'],
    ['reactions', '$reaction'],
    ['calls', '$call'],
    ['invitations', '!invited:x'],
  ])('filtered by %s should leave those alone', (filter, id) => {
    expect(listed(setUp().store, filter)).toEqual([id]);
  });
});

describe('the counts', () => {
  it('the badge should count what is unseen and the invitations', () => {
    expect(activityCount(accountOf(setUp().store))).toBe(3);
  });

  it('an answer that mentions the user should count in its thread and among the mentions', () => {
    const { engine, store } = setUp();
    const answer = { ...entry('$answer', 'Mention', 5, true), thread: '$root' };
    engine.emit({ type: 'Activity', data: { account: ADA, entries: [answer, ...FEED] } });
    expect(listed(store, 'threads')).toEqual(['$answer', '$thread']);
    expect(listed(store, 'mentions')).toEqual(['$answer', '$mention']);
    expect([unseenThreads(accountOf(store)), activityCount(accountOf(store))]).toEqual([2, 4]);
    // Looking at the threads sees it too, short of the mention they hide.
    expect(seenUpTo([answer, ...FEED.slice(0, 2)], 'threads')).toBe(5);
  });

  it('a hidden invitation should be neither listed nor counted', () => {
    const { store } = setUp(true);
    expect([activityCount(accountOf(store)), listed(store, 'invitations')]).toEqual([2, []]);
  });

  it('the threads tile should count unseen replies alone', () => {
    expect(unseenThreads(accountOf(setUp().store))).toBe(1);
  });
});

it('someone being ignored should leave the feed at once', () => {
  const { store } = setUp();
  void setIgnored(store, ADA, '@grace:x', true);
  expect([activityCount(accountOf(store)), listed(store, 'mentions')]).toEqual([1, []]);
});

describe('markNew', () => {
  it('should mark what is unseen, and keep what was marked once it is seen', () => {
    const marked = markNew(new Set(['$call']), FEED, 'all');
    expect([...marked]).toEqual(['$call', '$thread', '$mention']);
  });

  it('should leave what the filter hides for later', () => {
    expect([...markNew(new Set(), FEED, 'threads')]).toEqual(['$thread']);
  });

  it('should keep the set when nothing is new', () => {
    const marked = new Set(['$thread', '$mention']);
    expect(markNew(marked, FEED, 'all')).toBe(marked);
  });
});

describe('seenUpTo', () => {
  it('should reach the newest unseen entry', () => {
    expect(seenUpTo(FEED, 'all')).toBe(3);
  });

  it('should stop short of an unseen entry the filter hides', () => {
    expect([seenUpTo(FEED, 'threads'), seenUpTo(FEED, 'mentions')]).toEqual([null, 2]);
  });

  it('should have nothing to see once everything is', () => {
    const seen = FEED.map((item) => ({ ...item, unseen: false }));
    expect(seenUpTo(seen, 'all')).toBeNull();
  });
});

it('seeing the feed should tell the engine how far, without a notice if that fails', () => {
  const { store, engine, sent } = setUp();
  seeActivity(store, ADA, 3);
  const { request, command } = sent.at(-1)!;
  engine.emit({ type: 'Finished', data: { request, result: { Err: 'offline' } } });
  expect([command, store.getState().notices]).toEqual([
    { type: 'SeeActivity', data: { account: ADA, up_to_ms: 3 } },
    [],
  ]);
});
