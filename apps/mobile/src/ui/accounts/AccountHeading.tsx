// The account menu's first row: the account on screen by picture, name and Matrix ID, with a
// chevron as the row opens the account picker (`AccountPicker`).

import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { personName } from '../../state/names';
import { useStore } from '../../state/react';
import { activeAccount } from '../../state/selectors';
import { accountName, othersUnread } from '../../state/switcher';
import { font } from '../../theme/palette';
import { Icon } from '../icons';
import { AccountAvatar, WithDot } from '../shell/AccountButton';
import { usePalette } from '../theme';

const SIZE = 48;

export function AccountHeading({
  chevron = (icon) => icon,
}: {
  /** Draws around the chevron (Android hangs the menu from it). */
  chevron?: (icon: ReactNode) => ReactNode;
}) {
  const palette = usePalette();
  const nameFormat = useStore((s) => s.settings.nameFormat);
  const summary = useStore((s) => activeAccount(s)?.summary);
  const status = useStore((s) => activeAccount(s)?.status);
  const unread = useStore(othersUnread);

  if (!summary) return null;

  const name = accountName(summary);

  return (
    <View style={styles.row}>
      <WithDot on={unread} size={SIZE}>
        <AccountAvatar summary={summary} size={SIZE} status={status} />
      </WithDot>
      <View style={styles.name}>
        <Text style={[font.header, { color: palette.text }]} numberOfLines={1}>
          {name ? personName(name, nameFormat) : summary.id}
        </Text>
        {name ? (
          <Text style={[font.meta, { color: palette.textMuted }]} numberOfLines={1}>
            {summary.id}
          </Text>
        ) : null}
      </View>
      {chevron(<Icon name="chevronDown" size={20} color={palette.textMuted} weight="semibold" />)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  // As wide as its words, so the chevron sits beside them; a long name shortens.
  name: { flexShrink: 1 },
});
