// Catch up: an account's unread conversations as a deck of cards the user goes through once,
// deciding for each whether it is read. The deck keeps its order while it is open, so the card
// under the user's finger never changes: conversations newly unread go to its end, ones read
// elsewhere leave it.

import type {
  AccountId,
  Message,
  RoomSummary,
  TimelineEntry,
} from '@better-matrix/matrix-native/types';

import type { Timeline } from './types';
import { type UnreadThreads, unreadThreads } from './unreadThreads';

/** What the user decides about a card: swiped right it is read, left it stays unread. */
export type Choice = 'read' | 'keep';

export interface Deck {
  /** The conversations left to look at, by room ID, the one on top first. */
  left: readonly string[];
  /** Those decided this visit and still unread: they don't come back. */
  decided: Readonly<Record<string, Choice>>;
  /** How often each was decided: dealt again, it is a new card. */
  turns: Readonly<Record<string, number>>;
}

export const NEW_DECK: Deck = { left: [], decided: {}, turns: {} };

/** The deck once `unread` are the conversations to catch up on; the same one when nothing changed. */
export function dealt(deck: Deck, unread: readonly string[]): Deck {
  const still = new Set(unread);
  const decided = Object.entries(deck.decided).filter(([id]) => still.has(id));
  const left = deck.left.filter((id) => still.has(id));
  const known = new Set([...left, ...decided.map(([id]) => id)]);
  const added = unread.filter((id) => !known.has(id));

  return added.length === 0 &&
    left.length === deck.left.length &&
    decided.length === Object.keys(deck.decided).length
    ? deck
    : { ...deck, left: [...left, ...added], decided: Object.fromEntries(decided) };
}

/** Takes a card off the deck with what the user chose for it. */
export function decide(deck: Deck, roomId: string, choice: Choice): Deck {
  return {
    ...deck,
    left: deck.left.filter((id) => id !== roomId),
    decided: { ...deck.decided, [roomId]: choice },
    turns: { ...deck.turns, [roomId]: (deck.turns[roomId] ?? 0) + 1 },
  };
}

/**
 * A conversation that couldn't be marked read is undecided again: it is dealt once more. Not if it
 * came back meanwhile and the user decided to keep it unread.
 */
export function undecide(deck: Deck, roomId: string): Deck {
  if (deck.decided[roomId] !== 'read') return deck;
  const { [roomId]: _, ...decided } = deck.decided;

  return { ...deck, decided };
}

/** How many conversations the user chose to keep unread. */
export function keptUnread(deck: Deck): number {
  return Object.values(deck.decided).filter((choice) => choice === 'keep').length;
}

/** What a card holds under its conversation's name. */
export type CardContent =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | {
      kind: 'shown';
      threads: UnreadThreads | null;
      messages: Message[];
      /** Something unread may not be among `messages`. */
      more: boolean;
    };

/** How much of a conversation is unread, and when its latest event came. */
type News = Pick<RoomSummary, 'unread' | 'mentions' | 'activity_ms'>;

/**
 * What is new in a conversation. Not from a timeline still opening, or that couldn't be: it keeps
 * what it had when it was last open, which the user may have read.
 */
export function cardContent(
  account: AccountId,
  timeline: Timeline,
  news: News,
  ignored: readonly string[],
  latest?: Message,
): CardContent {
  if (timeline.openFailed) return { kind: 'failed' };

  if (timeline.opening) return { kind: 'loading' };
  const threads = unreadThreads(timeline.entries, ignored, latest);
  const messages = newMessages(account, timeline, news, threads !== null);

  if (!threads && messages.length === 0) {
    if (timeline.historyError !== null) return { kind: 'failed' };

    // A page of history may hold no messages: the card asks for the next one.
    if (!timeline.reachedStart && !timeline.entries.some(({ kind }) => kind.type === 'Message'))
      return { kind: 'loading' };
  }

  // Off only when the messages are just those counted. The replies of unread threads aren't among
  // them, and more messages than unread ones may hide a reply: some of them were read.
  const more =
    (news.unread > 0 && news.unread !== unreadAmong(account, messages).length) ||
    news.mentions > messages.filter((message) => message.highlighted).length;

  return { kind: 'shown', threads, messages, more };
}

/** Those of `messages` that count as unread: not the user's own, calls, deleted ones or live places. */
const unreadAmong = (account: AccountId, messages: readonly Message[]): Message[] =>
  messages.filter(
    ({ sender_id: sender, content }) =>
      sender !== account &&
      content.type !== 'Call' &&
      content.type !== 'Redacted' &&
      !(content.type === 'Location' && content.data.live_until != null),
  );

/**
 * The messages to show, oldest first: those after where the user read to, or the newest `unread`
 * while that isn't known. With something unread `inThreads` the count doesn't say how many: the
 * replies are in it. A conversation the user only marked unread shows its last message.
 */
function newMessages(
  account: AccountId,
  { entries, readBoundary }: Timeline,
  { unread, mentions, activity_ms: activity }: News,
  inThreads: boolean,
): Message[] {
  const messages = (from: readonly TimelineEntry[]) =>
    from.flatMap((entry) => (entry.kind.type === 'Message' ? [entry.kind.data] : []));

  const marker = entries.findIndex((entry) => entry.kind.type === 'ReadMarker');
  const since = marker < 0 ? [] : messages(entries.slice(marker + 1));

  if (since.length > 0 || inThreads) return since;

  const all = messages(entries);

  if (unread === 0 && mentions === 0) return all.slice(-1);

  // The marker isn't there when nothing follows what was read: what is new is in a thread not
  // loaded, or an edit of an older message that mentions the user.
  if (marker >= 0 || readBoundary.kind === 'loaded' || unread === 0) return [];

  const counted = unreadAmong(account, all);

  // Read to before all of these, or to a reply in a thread. Unless more is unread than is here,
  // only the room's latest event is sure to be new.
  if (readBoundary.kind === 'unresolved' && unread <= counted.length) {
    const newest = all.slice(-1);

    return newest[0] === counted.at(-1) && activity === newest[0]?.timestamp_ms ? newest : [];
  }

  const first = counted.slice(-unread)[0];

  return first ? all.slice(all.indexOf(first)) : [];
}
