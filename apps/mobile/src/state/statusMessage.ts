// Status messages: the emoji one starts with and its words, the account's recorded deadline and the
// durations offered, and the messages saved lately.

import type { AccountId } from '@better-matrix/matrix-native/types';

import { leadingEmoji } from './emojiOnly';
import type { Settings } from './settings';
import type { AccountData } from './types';

export const STATUS_DURATIONS = [
  { id: 'never', label: 'status_message.expiry_never' },
  { id: 'hour', label: 'schedule.hour' },
  { id: 'today', label: 'status_message.expiry_today' },
  { id: 'week', label: 'status_message.expiry_week' },
] as const;

export type StatusExpiry = (typeof STATUS_DURATIONS)[number] | { at: number };

/**
 * A preset counts from Save: an hour later, the next local midnight ("today"), or the local
 * midnight that starts next Monday ("this week", so the end of Sunday). A past deadline is
 * discarded when saving a new message.
 */
export function clearStatusAt(expiry: StatusExpiry, now: number): number | null {
  if ('at' in expiry) return expiry.at > now ? expiry.at : null;

  switch (expiry.id) {
    case 'never':
      return null;
    case 'hour':
      return now + 60 * 60_000;
    case 'today':
      return dayStart(now, 1);
    case 'week':
      // getDay: Sunday is 0. Monday is 7 days off on a Monday, 1 on a Sunday.
      return dayStart(now, 7 - ((new Date(now).getDay() + 6) % 7));
  }
}

/** The local midnight `days` days after the day of `now`. */
function dayStart(now: number, days: number): number {
  const date = new Date(now);

  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime();
}

/** Display the saved deadline only while it belongs to the status message on screen. */
export function statusMessageDeadline(
  {
    statusMessage,
    statusMessageExpiry,
  }: Pick<AccountData, 'statusMessage' | 'statusMessageExpiry'>,
  now: number,
): number | null {
  if (!statusMessageExpiry || statusMessageExpiry.message !== statusMessage) return null;

  return clearStatusAt({ at: statusMessageExpiry.clear_at_ms }, now);
}

/** The status message while its deadline, if it has one, is still to come. */
export function liveStatusMessage(
  account: Pick<AccountData, 'statusMessage' | 'statusMessageExpiry'>,
  now: number,
): string | null {
  const { statusMessage, statusMessageExpiry: expiry } = account;
  const past = expiry?.message === statusMessage && expiry.clear_at_ms <= now;

  return past ? null : statusMessage;
}

/** A status message as its field shows it: the emoji it starts with on a button, then its words. */
export interface StatusDraft {
  emoji: string | null;
  words: string;
}

export function splitStatus(message: string): StatusDraft {
  const text = message.trimStart();
  const emoji = leadingEmoji(text);

  return { emoji, words: emoji ? text.slice(emoji.length).trimStart() : text };
}

export function joinStatus({ emoji, words }: StatusDraft): string {
  return [emoji, words.trim()].filter(Boolean).join(' ');
}

/** A preset's ID: how long a recent message lasted. */
export type DurationId = (typeof STATUS_DURATIONS)[number]['id'];

export interface RecentStatus {
  message: string;
  lasts: DurationId;
}

/** How many status messages each account remembers. */
const RECENT = 5;

/**
 * The settings with `message` first among the account's recent ones, once. A moment picked by hand
 * passes, so only a preset is kept; a message saved again with the deadline it had keeps its own.
 */
export function rememberStatus(
  settings: Settings,
  account: AccountId,
  message: string,
  expiry: StatusExpiry,
): Settings {
  const before = settings.recentStatuses[account] ?? [];

  const lasts =
    'at' in expiry
      ? (before.find((recent) => recent.message === message)?.lasts ?? 'never')
      : expiry.id;

  const others = before.filter((recent) => recent.message !== message);

  return {
    ...settings,
    recentStatuses: {
      ...settings.recentStatuses,
      [account]: [{ message, lasts }, ...others].slice(0, RECENT),
    },
  };
}
