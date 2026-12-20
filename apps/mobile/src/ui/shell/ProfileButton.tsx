// The account on screen at the left of each tab's header: the user's picture with its marks
// (`CurrentAvatar`), opening the account menu (other accounts, status, settings, sign out).

import { router } from 'expo-router';
import { Pressable } from 'react-native';

import { t } from '../../i18n';
import { routes } from '../../routes';
import { useStore } from '../../state/react';
import { activeAccount } from '../../state/selectors';
import { othersUnread } from '../../state/switcher';
import { usePersonName } from '../displayNames';
import { CurrentAvatar, OVERHANG } from './AccountButton';

export function ProfileButton() {
  const summary = useStore((s) => activeAccount(s)?.summary);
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
      // The bar may cut off what leaves the button.
      style={({ pressed }) => ({ padding: OVERHANG, opacity: pressed ? 0.6 : 1 })}
    >
      <CurrentAvatar size={32} />
    </Pressable>
  );
}
