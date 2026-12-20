// The user on the account on screen as a picture, marked as the desktop's rail marks it: their
// status as a dot at the bottom right, the emoji their status message starts with at the bottom
// left, and a dot at the top right when another account has something new.

import type { Status } from '@better-matrix/matrix-native/types';
import { StyleSheet, Text, View } from 'react-native';

import { leadingEmoji } from '../../state/emojiOnly';
import { useStore } from '../../state/react';
import { activeAccount } from '../../state/selectors';
import { liveStatusMessage } from '../../state/statusMessage';
import { othersUnread } from '../../state/switcher';
import { Avatar } from '../Avatar';
import { usePersonName } from '../displayNames';
import { usePalette } from '../theme';
import { useNow } from './useNow';

/**
 * The user's status: filled green when online, amber when away, a hollow ring when hidden (as
 * others see them: offline). `ring` is the colour of the surface it sits on.
 */
export function StatusDot({ status, size, ring }: { status: Status; size: number; ring: string }) {
  const palette = usePalette();
  const fill = { Online: palette.success, Away: palette.warning, Hidden: ring }[status];
  const border = status === 'Hidden' ? palette.textMuted : ring;

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 2,
        borderColor: border,
        backgroundColor: fill,
      }}
    />
  );
}

/** How far the marks reach past the picture's corners: room its container has to leave. */
export const OVERHANG = 4;

export function CurrentAvatar({ size }: { size: number }) {
  const palette = usePalette();
  const now = useNow();
  const summary = useStore((s) => activeAccount(s)?.summary);
  const status = useStore((s) => activeAccount(s)?.status);

  const emoji = useStore((s) => {
    const account = activeAccount(s);

    return leadingEmoji((account && liveStatusMessage(account, now)) ?? '');
  });

  const unread = useStore(othersUnread);
  const name = usePersonName(summary?.display_name || summary?.id || '');

  if (!summary) return null;
  // The desktop's sizes over its 38 point tile.
  const of = (points: number) => Math.round((points * size) / 38);
  const badge = of(18);

  return (
    <View style={{ width: size, height: size }}>
      <Avatar account={summary.id} id={summary.id} name={name} media={summary.avatar} size={size} />
      {unread ? (
        <View
          testID="others-unread"
          style={[
            styles.unread,
            {
              width: of(10),
              height: of(10),
              borderRadius: of(5),
              borderColor: palette.bg,
              backgroundColor: palette.mention,
            },
          ]}
        />
      ) : null}
      {emoji ? (
        <View
          testID="status-emoji"
          style={[
            styles.emoji,
            { width: badge, height: badge, borderRadius: badge / 2, backgroundColor: palette.bg },
          ]}
        >
          <Text allowFontScaling={false} style={{ fontSize: of(11), lineHeight: badge }}>
            {emoji}
          </Text>
        </View>
      ) : null}
      {status ? (
        <View style={styles.status}>
          <StatusDot status={status} size={of(14)} ring={palette.bg} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  unread: { position: 'absolute', top: -3, right: -3, borderWidth: 2 },
  emoji: {
    position: 'absolute',
    left: -OVERHANG,
    bottom: -OVERHANG,
    alignItems: 'center',
    justifyContent: 'center',
  },
  status: { position: 'absolute', right: -OVERHANG, bottom: -OVERHANG },
});
