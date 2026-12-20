// A tab's title on Android: its name with a chevron over the account it shows, opening the
// switcher's drawer (`SwitcherDrawer.android.tsx`).

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { t } from '../../i18n';
import { setSwitcher } from '../../state/actions/core';
import { useAppStore, useStore } from '../../state/react';
import { font } from '../../theme/palette';
import { Icon } from '../icons';
import { usePalette } from '../theme';
import { spokenTitle } from './spokenTitle';
import type { TabTitleProps } from './TabTitle';

/** The header keeps its height: text grown further than this would leave it. */
const MAX_SCALE = 1.2;

export function TabTitle({ title, switcher, unread = false }: TabTitleProps) {
  const store = useAppStore();
  const palette = usePalette();
  const account = useStore((s) => s.active ?? '');

  return (
    <Pressable
      testID="tab-title"
      accessibilityRole="button"
      accessibilityLabel={spokenTitle(title, account, unread)}
      accessibilityHint={t(
        switcher === 'accounts'
          ? 'mobile.shell.switcher_accounts_hint'
          : 'mobile.shell.switcher_hint',
      )}
      hitSlop={8}
      onPress={() => setSwitcher(store, switcher)}
      style={({ pressed }) => [styles.title, { opacity: pressed ? 0.6 : 1 }]}
    >
      <View style={styles.line}>
        <Text
          style={[font.workspace, styles.name, { color: palette.text }]}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_SCALE}
        >
          {title}
        </Text>
        <Icon name="chevronDown" size={18} color={palette.textMuted} weight="semibold" />
        {unread ? <View style={[styles.dot, { backgroundColor: palette.mention }]} /> : null}
      </View>
      <Text
        style={[font.meta, styles.account, { color: palette.textMuted }]}
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_SCALE}
      >
        {account}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  title: { flexShrink: 1, alignItems: 'flex-start' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  name: { flexShrink: 1, fontSize: 19, lineHeight: 24 },
  dot: { width: 8, height: 8, borderRadius: 4, marginLeft: 2 },
  account: { fontSize: 12, lineHeight: 15 },
});
