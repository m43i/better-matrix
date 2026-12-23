// A person's, room's or account's picture, or their initials on their identity colour: a
// rounded square, as the desktop's `components::avatar`.

import type { AccountId, MediaRef, Presence, Status } from '@better-matrix/matrix-native/types';
import type { ImageTransition } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import { Picture } from './Picture';
import { identityColor } from '../theme/palette';
import { initials } from './initials';
import { AVATAR_SIZE, useMedia } from './media';
import { usePalette } from './theme';

const TRANSITION: ImageTransition = { duration: 120, skipOnCacheHit: 'memory' };

/** An avatar's corner radius: everyone and everything is a rounded square, as on the desktop. */
export function avatarRadius(size: number): number {
  return size * 0.22;
}

export function Avatar({
  account,
  id,
  name,
  media,
  size = 36,
  presence,
}: {
  /** Whose server to fetch the picture from. */
  account: AccountId | null;
  /** The Matrix ID the colour comes from. */
  id: string;
  name: string;
  media: MediaRef | null | undefined;
  size?: number;
  presence?: Presence;
}) {
  const palette = usePalette();
  const uri = useMedia(account, media, AVATAR_SIZE);
  const radius = avatarRadius(size);

  return (
    <View style={{ width: size, height: size }}>
      {uri ? (
        <Picture
          source={{ uri }}
          // A recycled row shows no one else's face while its own loads, and a face already
          // in memory shows at once rather than fading in again as rows scroll back.
          recyclingKey={uri}
          style={{ width: size, height: size, borderRadius: radius }}
          transition={TRANSITION}
        />
      ) : (
        <View
          style={[
            styles.fallback,
            { width: size, height: size, borderRadius: radius, backgroundColor: identityColor(id) },
          ]}
        >
          <Text
            style={{ color: '#fff', fontWeight: '700', fontSize: size * 0.4 }}
            allowFontScaling={false}
            aria-hidden
          >
            {initials(name)}
          </Text>
        </View>
      )}
      {presence && presence !== 'Unknown' ? (
        <View aria-hidden style={styles.presence}>
          <StatusDot
            status={presence === 'Offline' ? 'Hidden' : presence}
            size={Math.max(10, Math.round(size * 0.34))}
            ring={palette.bg}
          />
        </View>
      ) : null}
    </View>
  );
}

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

const styles = StyleSheet.create({
  fallback: { alignItems: 'center', justifyContent: 'center' },
  presence: { position: 'absolute', right: -2, bottom: -2 },
});
