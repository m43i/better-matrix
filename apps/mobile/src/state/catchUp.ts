// Catch up: an account's unread conversations as a deck of cards the user goes through once,
// deciding for each whether it is read. The deck keeps its order while it is open, so the card
// under the user's finger never changes: conversations newly unread go to its end, ones read
// elsewhere leave it.

import type { Message, TimelineEntry } from '@better-matrix/matrix-native/types';

/** What the user decides about a card: swiped right it is read, left it stays unread. */
export type Choice = 'read' | 'keep';

export interface Deck {
  /** The conversations left to look at, by room ID, the one on top first. */
  left: readonly string[];
  /** Those decided this visit and still unread: they don't come back. */
  decided: Readonly<Record<string, Choice>>;
  /** How often marking each read failed: its card comes back as a new one. */
  failed: Readonly<Record<string, number>>;
}

export const NEW_DECK: Deck = { left: [], decided: {}, failed: {} };

/** The deck once `unread` are the conversations to catch up on; the same one when nothing changed. */
export function dealt(deck: Deck, unread: readonly string[]): Deck {
  const decided = Object.entries(deck.decided).filter(([id]) => unread.includes(id));
  const left = deck.left.filter((id) => unread.includes(id));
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
  };
}

/** A conversation that couldn't be marked read is undecided again: it is dealt once more. */
export function undecide(deck: Deck, roomId: string): Deck {
  const { [roomId]: _, ...decided } = deck.decided;

  return {
    ...deck,
    decided,
    failed: { ...deck.failed, [roomId]: (deck.failed[roomId] ?? 0) + 1 },
  };
}

/** How many conversations the user chose to keep unread. */
export function keptUnread(deck: Deck): number {
  return Object.values(deck.decided).filter((choice) => choice === 'keep').length;
}

/**
 * The messages a card shows, oldest first: those after the "New" marker, or the newest `unread`
 * while the marker isn't loaded, at least the newest one (a conversation the user marked unread)
 * unless the unread ones are in `threads`, which the card shows apart.
 */
export function cardMessages(
  entries: readonly TimelineEntry[],
  unread: number,
  threads = 0,
): Message[] {
  const messages = (from: readonly TimelineEntry[]) =>
    from.flatMap((entry) => (entry.kind.type === 'Message' ? [entry.kind.data] : []));

  const marker = entries.findIndex((entry) => entry.kind.type === 'ReadMarker');
  const since = marker < 0 ? [] : messages(entries.slice(marker + 1));

  if (since.length > 0) return since;
  // At least one message is unread in each of the threads.
  const newest = Math.max(unread - threads, threads > 0 ? 0 : 1);

  return newest > 0 ? messages(entries).slice(-newest) : [];
}
