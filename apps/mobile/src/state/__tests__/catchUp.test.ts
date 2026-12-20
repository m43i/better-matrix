import type { TimelineEntry } from '@better-matrix/matrix-native/types';

import { message } from '../../test/fixtures';
import { cardMessages, dealt, decide, keptUnread, NEW_DECK, undecide } from '../catchUp';

describe('the deck', () => {
  const deck = dealt(NEW_DECK, ['!a', '!b', '!c']);

  it('should deal every unread conversation, in their order', () => {
    expect(deck.left).toEqual(['!a', '!b', '!c']);
  });

  it('should keep the card on top when others become more pressing', () => {
    expect(dealt(deck, ['!d', '!c', '!b', '!a']).left).toEqual(['!a', '!b', '!c', '!d']);
  });

  it('should stay the same object while nothing changes', () => {
    expect(dealt(deck, ['!c', '!a', '!b'])).toBe(deck);
  });

  it('should drop a conversation read elsewhere', () => {
    expect(dealt(deck, ['!b', '!c']).left).toEqual(['!b', '!c']);
  });

  it('should not deal a decided conversation again while it is still unread', () => {
    const decided = decide(deck, '!a', 'read');
    expect(dealt(decided, ['!a', '!b', '!c']).left).toEqual(['!b', '!c']);
  });

  it('should deal a conversation again when something new came after it was read', () => {
    const read = dealt(decide(deck, '!a', 'read'), ['!b', '!c']);
    expect(dealt(read, ['!a', '!b', '!c']).left).toEqual(['!b', '!c', '!a']);
  });

  it('should deal one again that could not be marked read', () => {
    const failed = dealt(undecide(decide(deck, '!a', 'read'), '!a'), ['!a', '!b', '!c']);
    expect(failed.left).toEqual(['!b', '!c', '!a']);
    // As a new card, the old one being off the screen.
    expect(failed.failed).toEqual({ '!a': 1 });
  });

  it('should count what the user kept unread', () => {
    expect(keptUnread(decide(decide(deck, '!a', 'keep'), '!b', 'read'))).toBe(1);
  });
});

describe('cardMessages', () => {
  const said = (id: string): TimelineEntry => ({
    id,
    kind: { type: 'Message', data: message(id) },
  });

  const marker: TimelineEntry = { id: 'marker', kind: { type: 'ReadMarker' } };

  const shown = (entries: TimelineEntry[], unread: number, threads?: number) =>
    cardMessages(entries, unread, threads).map((m) => m.event_id);

  it('should show what came after the New marker', () => {
    expect(shown([said('$1'), marker, said('$2'), said('$3')], 1)).toEqual(['$2', '$3']);
  });

  it('should show the newest unread messages while the marker is not loaded', () => {
    expect(shown([said('$1'), said('$2'), said('$3')], 2)).toEqual(['$2', '$3']);
  });

  it('should show the last message of a conversation only marked unread', () => {
    expect(shown([said('$1'), said('$2')], 0)).toEqual(['$2']);
  });

  it('should not show a read message for one unread in a thread', () => {
    expect(shown([said('$1'), said('$2')], 1, 1)).toEqual([]);
    expect(shown([said('$1'), said('$2')], 0, 1)).toEqual([]);
    expect(shown([said('$1'), said('$2')], 2, 1)).toEqual(['$2']);
  });

  it('should have nothing to show before anything is loaded', () => {
    expect(shown([], 3)).toEqual([]);
  });
});
