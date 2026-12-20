import type { NotificationKind } from '@better-matrix/matrix-native/types';

import { Icon, type IconName } from './icons';

const KIND_ICONS: Partial<Record<NotificationKind, IconName>> = {
  Image: 'image',
  Video: 'video',
  Audio: 'audio',
  Voice: 'mic',
  File: 'file',
  Sticker: 'sticker',
  Location: 'location',
  Poll: 'poll',
};

/** The icon before a preview of a message of `kind`; none for text. */
export function KindIcon({
  kind,
  color,
  size = 14,
}: {
  kind: NotificationKind;
  color: string;
  size?: number;
}) {
  const name = KIND_ICONS[kind];

  return name ? <Icon name={name} size={size} color={color} /> : null;
}
