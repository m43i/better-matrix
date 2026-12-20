// The account menu's first row, the account on screen, and the list that drops from it: every
// signed-in account, to put another on screen, and Add account. The app draws the list in the
// sheet itself: iOS 26 turns whatever holds a system menu into that menu, the whole sheet here.

import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { t, tp } from '../../i18n';
import { sameJson } from '../../state/json';
import { personName } from '../../state/names';
import { useStore } from '../../state/react';
import { accountChoices, accountName, othersUnread } from '../../state/switcher';
import { font } from '../../theme/palette';
import { Avatar } from '../Avatar';
import { Divider, Touchable } from '../components';
import { Icon } from '../icons';
import { CurrentAvatar } from '../shell/AccountButton';
import { usePalette } from '../theme';
import { MenuRow } from './MenuRow';

/** The accounts by the names they show, with their Matrix IDs where that is another. */
function useAccounts() {
  const choices = useStore(accountChoices, sameJson);
  const nameFormat = useStore((s) => s.settings.nameFormat);

  return choices.map((choice) => {
    const name = accountName(choice.summary);
    const { id } = choice.summary;

    return { ...choice, title: name ? personName(name, nameFormat) : id, id: name ? id : null };
  });
}

export function AccountRow({ open, onPress }: { open: boolean; onPress: () => void }) {
  const palette = usePalette();
  const account = useAccounts().find((a) => a.active);
  const unread = useStore(othersUnread);

  if (!account) return null;

  return (
    <Touchable
      testID="account-picker"
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={[
        account.title,
        account.id,
        unread ? t('mobile.shell.others_unread') : null,
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityHint={t('mobile.shell.accounts_hint')}
      onPress={onPress}
    >
      <View style={styles.row}>
        <CurrentAvatar size={44} />
        <View style={styles.name}>
          <Text style={[font.header, { color: palette.text }]} numberOfLines={1}>
            {account.title}
          </Text>
          {account.id ? (
            <Text style={[font.meta, { color: palette.textMuted }]} numberOfLines={1}>
              {account.id}
            </Text>
          ) : null}
        </View>
        <Icon
          name={open ? 'chevronUp' : 'chevronDown'}
          size={20}
          color={palette.textMuted}
          weight="semibold"
        />
      </View>
    </Touchable>
  );
}

/** The list, over the rest of the sheet from `top` down; a tap beside it closes it. */
export function AccountList({
  top,
  onPick,
  onAdd,
  onClose,
}: {
  top: number;
  onPick: (account: string) => void;
  onAdd: () => void;
  onClose: () => void;
}) {
  const palette = usePalette();
  const accounts = useAccounts();

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={onClose}>
      <Pressable
        testID="account-list-close"
        accessibilityRole="button"
        accessibilityLabel={t('common.close')}
        onPress={onClose}
        style={StyleSheet.absoluteFill}
      />
      <View pointerEvents="box-none" style={[styles.drop, { top }]}>
        <ScrollView
          testID="account-list"
          nestedScrollEnabled
          bounces={false}
          style={[styles.list, { backgroundColor: palette.surface, borderColor: palette.divider }]}
        >
          {accounts.map(({ summary, active, unread, title, id }) => (
            <MenuRow
              key={summary.id}
              testID={`switch-${summary.id}`}
              mark={
                <Avatar
                  account={summary.id}
                  id={summary.id}
                  name={title}
                  media={summary.avatar}
                  size={28}
                />
              }
              title={title}
              subtitle={id}
              label={[title, id, unread > 0 ? tp('mobile.shell.unread_count', unread) : null]
                .filter(Boolean)
                .join(', ')}
              checked={active}
              trailing={
                unread > 0 ? (
                  <View style={[styles.unread, { backgroundColor: palette.mention }]} />
                ) : null
              }
              onPress={active ? onClose : () => onPick(summary.id)}
            />
          ))}
          <Divider />
          <MenuRow
            testID="switch-add-account"
            icon="plus"
            title={t('accounts.add')}
            onPress={onAdd}
          />
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  // As wide as its words, so the chevron sits beside them; a long name shortens.
  name: { flexShrink: 1 },
  drop: { position: 'absolute', left: 12, right: 12, bottom: 12 },
  list: {
    flexGrow: 0,
    borderRadius: 14,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
  },
  unread: { width: 8, height: 8, borderRadius: 4 },
});
