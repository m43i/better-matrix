// The account picker on Android: the account menu's first row, opening Material's menu with every
// signed-in account, to put another on screen, and Add account.

import { type MenuComponentRef, MenuView } from '@expo/ui/community/menu';
import { useRef } from 'react';

import { t } from '../../i18n';
import { Touchable } from '../components';
import { usePalette } from '../theme';
import { AccountHeading } from './AccountHeading';
import { type AccountPickerProps, useAccountPicker } from './useAccountPicker';

/** The menu's last row. No account goes by it: their IDs start with an @. */
const ADD = 'add';

export function AccountPicker({ onPick, onAdd }: AccountPickerProps) {
  const palette = usePalette();
  const { items, label } = useAccountPicker();
  const menu = useRef<MenuComponentRef>(null);

  return (
    <Touchable
      testID="account-picker"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={t('mobile.shell.accounts_hint')}
      onPress={() => menu.current?.show()}
    >
      <AccountHeading
        // The menu hangs from the chevron: Compose can't size a whole row to its sheet.
        chevron={(icon) => (
          <MenuView
            ref={menu}
            colorScheme={palette.dark ? 'dark' : 'light'}
            actions={[
              ...items.map((item) => ({
                id: item.id,
                title: item.detail ? `${item.title}\n${item.detail}` : item.title,
                state: item.active ? ('on' as const) : ('off' as const),
              })),
              { id: ADD, title: t('accounts.add') },
            ]}
            onPressAction={({ nativeEvent: { event } }) => {
              if (event === ADD) onAdd();
              else if (items.some((item) => item.id === event && !item.active)) onPick(event);
            }}
          >
            {icon}
          </MenuView>
        )}
      />
    </Touchable>
  );
}
