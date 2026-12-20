// What kind of message one is, and how the app says it where the message itself isn't drawn: in
// notifications, the activity feed and the lists' previews. The engine's `NotificationKind`.

import type { MessageContent, NotificationKind } from '@better-matrix/matrix-native/types';

import { type Key, t } from '../i18n';

/** A kind's words: alone, after `{{sender}}`, and for several of it sent together. */
interface KindWords {
  alone: Key;
  by: Key;
  several?: Key;
}

const KIND_WORDS: Partial<Record<NotificationKind, KindWords>> = {
  Image: {
    alone: 'notify.kind.image',
    by: 'notify.kind_by.image',
    several: 'notify.kinds.image',
  },
  Video: {
    alone: 'notify.kind.video',
    by: 'notify.kind_by.video',
    several: 'notify.kinds.video',
  },
  Audio: {
    alone: 'notify.kind.audio',
    by: 'notify.kind_by.audio',
    several: 'notify.kinds.audio',
  },
  Voice: {
    alone: 'notify.kind.voice',
    by: 'notify.kind_by.voice',
    several: 'notify.kinds.voice',
  },
  File: { alone: 'notify.kind.file', by: 'notify.kind_by.file', several: 'notify.kinds.file' },
  Sticker: { alone: 'notify.kind.sticker', by: 'notify.kind_by.sticker' },
  Location: { alone: 'notify.kind.location', by: 'notify.kind_by.location' },
  Poll: { alone: 'notify.kind.poll', by: 'notify.kind_by.poll' },
};

/**
 * The emoji a notification, which is plain text, starts with to show the kind, as the engine
 * picks it for the iOS extension and the desktop (`NotificationKind::emoji`).
 */
export const KIND_EMOJI: Partial<Record<NotificationKind, string>> = {
  Image: '📷',
  Video: '🎥',
  Audio: '🎵',
  Voice: '🎤',
  File: '📎',
  Sticker: '😊',
  Location: '📍',
  Poll: '📊',
};

/** The kind of a message with `content`, as the engine's `NotificationKind::of`. */
export function kindOf(content: MessageContent): NotificationKind {
  switch (content.type) {
    case 'Emote':
    case 'Location':
    case 'Poll':
      return content.type;
    case 'Attachment':
      if (content.data.sticker) return 'Sticker';

      return content.data.audio?.voice ? 'Voice' : content.data.kind;
    default:
      return 'Text';
  }
}

/**
 * A message's words without saying whose: the text, an emote after its sender's name, media by its
 * kind ("Sent an image") unless it has a caption. `null`: the body says it all.
 */
export function kindWords(kind: NotificationKind, body: string): KindWords | null {
  if (kind === 'Emote') return { alone: 'notify.emote', by: 'notify.emote' };
  const words = KIND_WORDS[kind];

  return words && (kind === 'Poll' || body.trim() === '') ? words : null;
}

/** What a message says where its sender is named already. */
export function wordsAlone(kind: NotificationKind, sender: string, body: string): string {
  const words = kindWords(kind, body);

  return words ? t(words.alone, { sender, body }) : body;
}

/** What media of `kind` says in a preview: "Sent an image", or "Sent images" for `several`. */
export function mediaWords(kind: NotificationKind, several: boolean): string {
  const words = KIND_WORDS[kind];

  return words ? t((several && words.several) || words.alone) : '';
}
