// A tab's header on Android: the account on screen at the left (`ProfileButton`), the tab's title
// in the middle and its filter, if it has one, at the right (the floating button makes new things).
// Home's title opens the switcher's drawer (`SwitcherDrawer`). The three share one row: the native
// stack lays a custom title out across the whole bar, which pushes a right item to the bar's start.

import { Stack } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { t } from '../../i18n';
import { setSwitcher } from '../../state/actions/core';
import { useAppStore } from '../../state/react';
import { font } from '../../theme/palette';
import { Icon } from '../icons';
import { usePalette } from '../theme';
import { HeaderFilter } from './HeaderFilter';
import { ProfileButton } from './ProfileButton';
import { spokenTitle } from './spokenTitle';
import type { TabHeaderProps } from './TabHeader';

/** The header keeps its height: text grown further than this would leave it. */
const MAX_SCALE = 1.2;

export function TabHeader<T extends string>({ title, switcher, filter }: TabHeaderProps<T>) {
  return (
    <Stack.Screen
      options={{
        title,
        headerTitle: () => (
          <View style={styles.row}>
            <View style={styles.side}>
              <ProfileButton />
            </View>
            {switcher ? (
              <SwitcherTitle title={title} unread={switcher.unread} />
            ) : (
              <Title title={title} />
            )}
            <View style={[styles.side, styles.end]}>
              {filter ? <HeaderFilter filter={filter} /> : null}
            </View>
          </View>
        ),
      }}
    />
  );
}

function Title({ title }: { title: string }) {
  const palette = usePalette();

  return (
    <Text
      accessibilityRole="header"
      style={[font.workspace, styles.title, { color: palette.text }]}
      numberOfLines={1}
      maxFontSizeMultiplier={MAX_SCALE}
    >
      {title}
    </Text>
  );
}

function SwitcherTitle({ title, unread }: { title: string; unread: boolean }) {
  const store = useAppStore();
  const palette = usePalette();

  return (
    <Pressable
      testID="tab-title"
      accessibilityRole="button"
      accessibilityLabel={spokenTitle(title, unread)}
      accessibilityHint={t('mobile.shell.switcher_hint')}
      hitSlop={12}
      onPress={() => setSwitcher(store, true)}
      style={({ pressed }) => [styles.switcher, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Title title={title} />
      <Icon name="chevronDown" size={18} color={palette.textMuted} weight="semibold" />
      {unread ? <View style={[styles.dot, { backgroundColor: palette.mention }]} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingRight: 16, gap: 12 },
  // Equal sides keep the title in the middle; a long one shortens before it reaches them.
  side: { flex: 1, minWidth: 40, flexDirection: 'row' },
  end: { justifyContent: 'flex-end' },
  switcher: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  title: { flexShrink: 1, fontSize: 19, lineHeight: 24 },
  dot: { width: 8, height: 8, borderRadius: 4, marginLeft: 2 },
});
