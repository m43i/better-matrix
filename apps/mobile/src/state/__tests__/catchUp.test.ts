import type { RoomSummary, ThreadSummary, TimelineEntry } from '@better-matrix/matrix-native/types';

import { ADA, message, messageEntry } from '../../test/fixtures';
import { cardContent, dealt, decide, keptUnread, NEW_DECK, undecide } from '../catchUp';
import { EMPTY_TIMELINE } from '../reducer';
import type { Timeline } from '../types';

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
    const again = dealt(read, ['!a', '!b', '!c']);
    expect(again.left).toEqual(['!b', '!c', '!a']);
    // As a new card: the old one may still be on its way off the screen.
    expect(again.turns).toEqual({ '!a': 1 });
  });

  it('should deal one again that could not be marked read', () => {
    const failed = dealt(undecide(decide(deck, '!a', 'read'), '!a'), ['!a', '!b', '!c']);
    expect(failed.left).toEqual(['!b', '!c', '!a']);
    // As a new card, the old one being off the screen.
    expect(failed.turns).toEqual({ '!a': 1 });
  });

  it('should leave a newer choice alone when an earlier one fails', () => {
    const back = dealt(dealt(decide(deck, '!a', 'read'), ['!b', '!c']), ['!a', '!b', '!c']);
    expect(undecide(back, '!a')).toBe(back);
    const kept = decide(back, '!a', 'keep');
    expect(undecide(kept, '!a')).toBe(kept);
  });

  it('should count what the user kept unread', () => {
    expect(keptUnread(decide(decide(deck, '!a', 'keep'), '!b', 'read'))).toBe(1);
  });
});

describe('a card', () => {
  const said = (id: string, thread?: Partial<ThreadSummary>): TimelineEntry => ({
    id,
    kind: {
      type: 'Message',
      data: {
        ...message(id),
        thread: thread ? { replies: 2, latest: null, latest_at: 1, unread: true, ...thread } : null,
      },
    },
  });

  const marker: TimelineEntry = { id: 'marker', kind: { type: 'ReadMarker' } };

  const content = (
    entries: TimelineEntry[],
    unread: number,
    timeline?: Partial<Timeline>,
    news?: Partial<RoomSummary>,
  ) => {
    // The room's latest event is the newest message here.
    const { timestamp_ms: activity } = message('$1');
    const all = { unread, mentions: 0, activity_ms: activity, ...news };

    return cardContent(ADA, { ...EMPTY_TIMELINE, entries, ...timeline }, all, []);
  };

  const shown = (entries: TimelineEntry[], unread: number, timeline?: Partial<Timeline>) => {
    const card = content(entries, unread, timeline);

    return card.kind === 'shown' ? card.messages.map((m) => m.event_id) : card.kind;
  };

  const readTo = (eventId: string) => ({ readBoundary: { kind: 'loaded', eventId } as const });

  it('should show what came after the New marker', () => {
    expect(shown([said('$1'), marker, said('$2'), said('$3')], 1)).toEqual(['$2', '$3']);
  });

  it('should show the newest unread messages while the marker is not loaded', () => {
    expect(shown([said('$1'), said('$2'), said('$3')], 2)).toEqual(['$2', '$3']);
  });

  it('should show the last message of a conversation only marked unread', () => {
    expect(shown([said('$1'), said('$2')], 0)).toEqual(['$2']);
    expect(shown([said('$1'), said('$2')], 0, readTo('$2'))).toEqual(['$2']);
  });

  it('should show an unread thread instead of messages already read', () => {
    const entries = [said('$1', {}), said('$2')];
    expect(content(entries, 1)).toMatchObject({ threads: { root: '$1', count: 1 }, messages: [] });
    // Both of its replies unread, and nothing else.
    expect(shown(entries, 2, readTo('$2'))).toEqual([]);
  });

  it('should not show a message already read when what is unread is in a thread not loaded', () => {
    expect(content([said('$1'), said('$2')], 1, readTo('$2'))).toMatchObject({
      messages: [],
      more: true,
    });
  });

  it('should show new messages beside an unread thread', () => {
    const entries = [said('$1', {}), marker, said('$2'), said('$3')];
    const messages = [{ event_id: '$2' }, { event_id: '$3' }];
    expect(content(entries, 2, readTo('$1'))).toMatchObject({ messages, more: false });
    // The room's count may leave this thread out and hold a reply in another, not loaded.
    expect(content(entries, 3, readTo('$1'))).toMatchObject({ messages, more: true });
  });

  it('should not take unread replies of a thread for messages when it was read to is not here', () => {
    const entries = [said('$1', {}), said('$2'), said('$3')];
    const boundary = { kind: 'unresolved', eventId: '$reply' } as const;
    expect(content(entries, 2, { readBoundary: boundary })).toMatchObject({
      threads: { root: '$1' },
      messages: [],
      more: true,
    });
  });

  it('should say when it shows only some of what is unread', () => {
    const entries = [said('$1'), said('$2')];
    expect(content(entries, 60)).toMatchObject({
      messages: [{ event_id: '$1' }, { event_id: '$2' }],
      more: true,
    });
    // A new message, and a reply in a thread not loaded.
    const after = [said('$1'), marker, said('$2')];
    expect(content(after, 2)).toMatchObject({ messages: [{ event_id: '$2' }], more: true });
    expect(content(after, 1)).toMatchObject({ more: false });
  });

  it('should say that something may be missing when more follows the marker than is unread', () => {
    // Read to its end from below, the marker stayed; then a reply in a thread not loaded came, and
    // one message.
    const entries = [said('$1'), marker, said('$2'), said('$3'), said('$4')];
    expect(content(entries, 2)).toMatchObject({ messages: { length: 3 }, more: true });
  });

  it('should show only the newest message for sure when the room was read to a reply in a thread', () => {
    const boundary = { readBoundary: { kind: 'unresolved', eventId: '$reply' } as const };
    const entries = [said('$1'), said('$2'), said('$3')];
    // Another reply in a thread not loaded, then one message.
    expect(content(entries, 2, boundary)).toMatchObject({
      messages: [{ event_id: '$3' }],
      more: true,
    });
    expect(content(entries, 1, boundary)).toMatchObject({ more: false });
    // Two more replies and one message, as likely as three messages.
    expect(content(entries, 3, boundary)).toMatchObject({
      messages: [{ event_id: '$3' }],
      more: true,
    });
  });

  it('should show no message as new when the latest event of the room is not among them', () => {
    const boundary = { readBoundary: { kind: 'unresolved', eventId: '$reply' } as const };
    const later = { activity_ms: message('$1').timestamp_ms + 1 };
    // A sticker in a thread not loaded, which no preview tells of.
    expect(content([said('$1'), said('$2')], 1, boundary, later)).toMatchObject({
      messages: [],
      more: true,
    });
  });

  it('should show all it has of a long unread history, and say there is more', () => {
    const boundary = { readBoundary: { kind: 'unresolved', eventId: '$old' } as const };
    const card = content([said('$1'), said('$2'), said('$3')], 60, boundary);
    expect(card).toMatchObject({ messages: { length: 3 }, more: true });
  });

  it('should not take a call or a message of the user for one of the unread', () => {
    const call = messageEntry('$call', {
      content: { type: 'Call', data: { video: false, direct: true, declined_by: [] } },
    });

    const mine = messageEntry('$mine', { sender_id: ADA });
    expect(content([said('$1'), said('$2'), call], 1)).toMatchObject({
      messages: [{ event_id: '$2' }, { event_id: '$call' }],
      more: false,
    });

    const place = { description: null, geo_uri: 'geo:1,2', map: null };
    const pin = messageEntry('$pin', { content: { type: 'Location', data: place } });
    expect(content([said('$1'), pin], 1)).toMatchObject({
      messages: [{ event_id: '$pin' }],
      more: false,
    });

    // Two are unread, one of them a reply in a thread not loaded.
    expect(content([said('$1'), marker, mine, said('$2'), call], 2)).toMatchObject({ more: true });
  });

  it('should say when a mention is not among the messages it shows', () => {
    // An edit of an older message mentions the user; another message came after.
    const entries = [said('$1'), marker, said('$2')];
    expect(content(entries, 1, {}, { mentions: 1 })).toMatchObject({
      messages: [{ event_id: '$2' }],
      more: true,
    });

    const mention = said('$2');

    if (mention.kind.type === 'Message') mention.kind.data.highlighted = true;
    expect(content([said('$1'), marker, mention], 1, {}, { mentions: 1 })).toMatchObject({
      more: false,
    });
  });

  it('should not show a message already read when only an edit mentioned the user', () => {
    const entries = [said('$1'), said('$2')];
    expect(content(entries, 0, readTo('$2'), { mentions: 1 })).toMatchObject({
      messages: [],
      more: true,
    });
    expect(content(entries, 0, {}, { mentions: 1 })).toMatchObject({ messages: [], more: true });
  });

  it('should not show messages read in the conversation beside a thread still unread', () => {
    // The marker went as they were read; the boundary is still from when the timeline opened.
    const entries = [said('$1', {}), said('$2'), said('$3')];
    expect(content(entries, 1, readTo('$1'))).toMatchObject({
      threads: { root: '$1' },
      messages: [],
      more: true,
    });
  });

  it('should not show what it kept from before as new while it opens again, or could not', () => {
    expect(shown([said('$1')], 1, { opening: true })).toBe('loading');
    expect(shown([said('$1')], 1, { openFailed: true, historyError: 'offline' })).toBe('failed');
  });

  it('should say that its history could not be loaded when it has nothing to show', () => {
    expect(shown([], 3)).toBe('loading');
    expect(shown([], 3, { reachedStart: true })).toEqual([]);
    expect(shown([], 3, { historyError: 'offline' })).toBe('failed');
    expect(shown([said('$1')], 1, { historyError: 'offline' })).toEqual(['$1']);
  });
});
