// Catch up: an account's unread conversations as a deck of cards the user goes through once,
// deciding for each whether it is read. The deck keeps its order while it is open, so the card
// under the user's finger never changes: conversations newly unread go to its end, ones read
// elsewhere leave it.

import type { Message, RoomSummary, TimelineEntry } from '@better-matrix/matrix-native/types';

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
      /** More is unread than shows: which messages those are can't be told. */
      more: boolean;
    };

/** How much of a conversation is unread. */
type News = Pick<RoomSummary, 'unread' | 'mentions'>;

/**
 * What is new in a conversation. Not from a timeline still opening, or that couldn't be: it keeps
 * what it had when it was last open, which the user may have read.
 */
export function cardContent(
  timeline: Timeline,
  news: News,
  ignored: readonly string[],
  latest?: Message,
): CardContent {
  if (timeline.openFailed) return { kind: 'failed' };

  if (timeline.opening) return { kind: 'loading' };
  const threads = unreadThreads(timeline.entries, ignored, latest);
  const messages = newMessages(timeline, news, threads !== null);

  if (!threads && messages.length === 0) {
    if (timeline.historyError !== null) return { kind: 'failed' };

    // A page of history may hold no messages: the card asks for the next one.
    if (!timeline.reachedStart && !timeline.entries.some(({ kind }) => kind.type === 'Message'))
      return { kind: 'loading' };
  }

  const more = Math.max(news.unread, news.mentions) > messages.length + (threads?.count ?? 0);

  return { kind: 'shown', threads, messages, more };
}

/**
 * The messages to show, oldest first: those after where the user read to, or the newest `unread`
 * while that isn't loaded. With something unread `inThreads` the count doesn't say how many: the
 * replies are in it. A conversation the user only marked unread shows its last message.
 */
function newMessages(
  { entries, readBoundary }: Timeline,
  { unread, mentions }: News,
  inThreads: boolean,
): Message[] {
  const messages = (from: readonly TimelineEntry[]) =>
    from.flatMap((entry) => (entry.kind.type === 'Message' ? [entry.kind.data] : []));

  // The marker isn't there when nothing follows what was read.
  const marker = entries.findIndex((entry) => entry.kind.type === 'ReadMarker');

  const read =
    marker >= 0 || readBoundary.kind !== 'loaded'
      ? marker
      : entries.findIndex(
          ({ kind }) =>
            (kind.type === 'Message' || kind.type === 'Hidden') &&
            kind.data.event_id === readBoundary.eventId,
        );

  const since = read < 0 ? [] : messages(entries.slice(read + 1));

  if (since.length > 0 || inThreads) return since;

  if (unread === 0 && mentions === 0) return messages(entries).slice(-1);

  // What is new came before (an edit may mention the user), or isn't loaded.
  return read >= 0 || unread === 0 ? [] : messages(entries).slice(-unread);
}
