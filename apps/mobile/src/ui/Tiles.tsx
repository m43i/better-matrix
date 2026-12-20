// Tiles in a row at the top of a screen, each leading to a place of its own (Home's, a room's
// details): an icon over its name, and how much waits there.

import { type Href, router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { font } from '../theme/palette';
import { Touchable } from './components';
import { Icon, type IconName } from './icons';
import { usePalette } from './theme';

export function Tiles({ children }: { children: ReactNode }) {
  return <View style={styles.tiles}>{children}</View>;
}

export function Tile({
  testID,
  icon,
  title,
  count = 0,
  href,
}: {
  testID: string;
  icon: IconName;
  title: string;
  count?: number;
  href: Href;
}) {
  const palette = usePalette();

  return (
    <Touchable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `${title}, ${count}` : title}
      onPress={() => router.push(href)}
      style={{ ...styles.tile, backgroundColor: palette.surface, borderColor: palette.divider }}
    >
      <View style={styles.line}>
        <Icon name={icon} size={20} color={palette.accent} />
        {count > 0 ? <Text style={[font.meta, { color: palette.textMuted }]}>{count}</Text> : null}
      </View>
      <Text
        style={[font.navStrong, { color: palette.text }]}
        numberOfLines={1}
        // Four in a row leave a longer word (in German, or with large text) little room.
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {title}
      </Text>
    </Touchable>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 },
  tile: {
    flex: 1,
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
