// What a screen reader says of a room and of a message, where the app shows it in marks: bold
// names, badges, icons and tints. Pure, so lists word them alike.

import type { AccountId, Message, RoomSummary } from '@better-matrix/matrix-native/types';

import { t, tp } from '../i18n';
import type { Block, Inline } from './html';
import { messageText } from './lists';
import { marksMention } from './messages';
import { wantsAttention } from './sections';
import { clockTime } from './timelineText';

/** What a conversation's row shows besides its name, in words: news, mentions, how it notifies. */
export function roomStates(room: RoomSummary): string[] {
  // A direct chat's badge counts its messages.
  const counted = room.kind === 'Direct' && room.mentions === 0 && room.unread > 0;

  return [
    ...(wantsAttention(room)
      ? [counted ? tp('mobile.shell.unread_count', room.unread) : t('a11y.unread')]
      : []),
    ...(room.mentions > 0 ? [tp('a11y.mentions', room.mentions)] : []),
    ...(room.notifications === 'Mute' ? [t('a11y.muted')] : []),
    ...(room.notifications === 'MentionsOnly' ? [t('notify.mentions')] : []),
  ];
}

/** Who said a message and when, and what its marks say of it. */
export interface Speaker {
  /** The sender's name as it shows. */
  sender: string;
  /** Whether the sender is a service's account, as the label beside their name says. */
  service: boolean;
  /** The sender’s availability and status on the first message of a run. */
  presence?: string | null;
  /** Whom the message answers, as their name shows; empty when it answers none. */
  quoted: string;
  account: AccountId;
  pinned: boolean;
}

function messageStates(
  message: Message,
  { service, account, pinned, presence }: Speaker,
): string[] {
  return [
    ...(presence ? [presence] : []),
    ...(service ? [t('widgets.service')] : []),
    ...(marksMention(message, account) ? [t('a11y.mentions_you')] : []),
    ...(message.edited ? [t('message.edited')] : []),
    ...(message.pending ? [t('message.sending')] : []),
    ...(pinned ? [t('message.pinned')] : []),
  ];
}

/** Whose message it is, when it came and its marks, for one whose words are read on their own. */
export function messageHeading(message: Message, speaker: Speaker): string {
  return [speaker.sender, clockTime(message.timestamp_ms), ...messageStates(message, speaker)].join(
    ', ',
  );
}

/** A whole message in one go: who, when, its words (a spoiler's stay hidden) and its marks. */
export function messageSpoken(message: Message, speaker: Speaker): string {
  const said = t('a11y.message', {
    name: speaker.sender,
    time: clockTime(message.timestamp_ms),
    text: messageText(message, speaker.sender),
  });

  const reply = speaker.quoted ? [t('a11y.in_reply_to', { name: speaker.quoted })] : [];

  return [said, ...reply, ...messageStates(message, speaker)].join(', ');
}

function inlineControls(inlines: readonly Inline[]): boolean {
  return inlines.some((inline) => {
    switch (inline.type) {
      case 'text':
        return inline.marks.link !== undefined;
      case 'math':
        return false;
      default:
        return true;
    }
  });
}

/**
 * Whether words drawn as `blocks` hold something to press: a link, a mention, a spoiler, a custom
 * emoji or code to copy. Such words can't be read as one control, which would hide those.
 */
export function holdsControls(blocks: readonly Block[]): boolean {
  return blocks.some((block) => {
    switch (block.type) {
      case 'paragraph':
      case 'heading':
        return inlineControls(block.inlines);
      case 'code':
        return true;
      case 'quote':
        return holdsControls(block.blocks);
      case 'list':
        return block.items.some(holdsControls);
      case 'table':
        return [...(block.head ? [block.head] : []), ...block.rows].some((row) =>
          row.some(inlineControls),
        );
      case 'rule':
        return false;
    }
  });
}
