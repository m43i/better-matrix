// What an activity entry says: who did what and where, and the message it is about.

import type { Activity } from '@better-matrix/matrix-native/types';

import { wordsAlone } from '../../engine/notificationRules';
import { t } from '../../i18n';
import { filterOf, missedCallOf, reactionOf } from '../../state/activity';

/** Who did what: `name` as shown, `room` by name, `null` in a chat with that person alone. */
export function activityTitle(entry: Activity, name: string, room: string | null): string {
  const key = (
    {
      mentions: 'activity.mention',
      threads: 'activity.thread',
      reactions: 'activity.reaction',
      calls: 'activity.missed_call',
    } as const
  )[filterOf(entry)];

  return room === null ? t(key, { name }) : t(`${key}_in`, { name, room });
}

/** The message's words, or which kind of call it was. */
export function activityWords(entry: Activity, name: string): string {
  const call = missedCallOf(entry);

  if (call) return t(call.video ? 'call.card.video' : 'call.card.voice');

  // A reaction is to the user's own message, the others are that person's.
  return wordsAlone(entry.message, reactionOf(entry) ? t('overview.you') : name, entry.body);
}
