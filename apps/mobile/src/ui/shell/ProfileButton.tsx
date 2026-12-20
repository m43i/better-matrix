// The account on screen at the left of each tab's header: its picture, with the user's status and
// a dot when another account has something new, opening the account menu (other accounts, status,
// settings, sign out).

import { router } from 'expo-router';
import { Pressable } from 'react-native';

import { t } from '../../i18n';
import { routes } from '../../routes';
import { useStore } from '../../state/react';
import { activeAccount } from '../../state/selectors';
import { othersUnread } from '../../state/switcher';
import { usePersonName } from '../displayNames';
import { AccountAvatar, WithDot } from './AccountButton';

const SIZE = 32;

export function ProfileButton() {
  const summary = useStore((s) => activeAccount(s)?.summary);
  const status = useStore((s) => activeAccount(s)?.status);

  const unread = useStore(othersUnread);
  const name = usePersonName(summary?.display_name || summary?.id || '');

  if (!summary) return null;

  return (
    <Pressable
      testID="profile-button"
      accessibilityRole="button"
      accessibilityLabel={t('mobile.shell.account_menu', { name })}
      accessibilityValue={unread ? { text: t('mobile.shell.others_unread') } : undefined}
      hitSlop={8}
      onPress={() => router.push(routes.accountMenu())}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      <WithDot on={unread} size={SIZE}>
        <AccountAvatar summary={summary} size={SIZE} status={status} />
      </WithDot>
    </Pressable>
  );
}
