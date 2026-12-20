import type { Activity } from '@better-matrix/matrix-native/types';

import { activityTitle, activityWords } from '../words';

const MENTION: Activity = {
  kind: 'Mention',
  room_id: '!room:x',
  event_id: '$1',
  message_id: '$1',
  thread: null,
  person: { id: '@grace:x', name: 'Grace', avatar: null },
  message: 'Text',
  body: 'look at this',
  timestamp_ms: 1,
  unseen: false,
};

const REACTION: Activity = { ...MENTION, kind: { Reaction: { key: '👍' } } };

it('an entry should say who did what, and where unless it is their own chat', () => {
  expect([
    activityTitle(MENTION, 'Grace', 'design'),
    activityTitle(MENTION, 'Grace', null),
    activityTitle({ ...MENTION, kind: 'Thread' }, 'Grace', 'design'),
    activityTitle(REACTION, 'Grace', 'design'),
    activityTitle({ ...MENTION, kind: { MissedCall: { video: true } } }, 'Grace', null),
  ]).toEqual([
    'Grace mentioned you in design',
    'Grace mentioned you',
    'Grace replied in a thread in design',
    'Grace reacted to your message in design',
    'Missed call from Grace',
  ]);
});

it('an entry should say its message, or what media it is', () => {
  expect([
    activityWords(MENTION, 'Grace'),
    activityWords({ ...MENTION, message: 'Image', body: '' }, 'Grace'),
    activityWords({ ...MENTION, kind: { MissedCall: { video: true } } }, 'Grace'),
  ]).toEqual(['look at this', 'Sent an image', 'Video call']);
});

it('an emote reacted to should be the user’s own', () => {
  expect(activityWords({ ...REACTION, message: 'Emote', body: 'waves' }, 'Grace')).toBe(
    'You waves',
  );
});
