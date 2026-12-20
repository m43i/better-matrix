// The account picker on iOS: the account menu's first row, opening the system's menu with every
// signed-in account, to put another on screen, and Add account.

import { Button, Host, Image, Menu, RNHostView, Section, Text, Toggle } from '@expo/ui/swift-ui';
import {
  accessibilityHint,
  accessibilityIdentifier,
  accessibilityLabel,
} from '@expo/ui/swift-ui/modifiers';
import { View } from 'react-native';

import { t } from '../../i18n';
import { icons } from '../icons';
import { usePalette } from '../theme';
import { AccountHeading } from './AccountHeading';
import { type AccountPickerProps, useAccountPicker } from './useAccountPicker';

export function AccountPicker({ onPick, onAdd }: AccountPickerProps) {
  const palette = usePalette();
  const { items, label } = useAccountPicker();

  return (
    // Sized by the row it hosts, as `@expo/ui`'s own `MenuView` does.
    <Host colorScheme={palette.dark ? 'dark' : 'light'} ignoreSafeArea="all">
      <Menu
        modifiers={[
          accessibilityIdentifier('account-picker'),
          accessibilityLabel(label),
          accessibilityHint(t('mobile.shell.accounts_hint')),
        ]}
        label={
          <RNHostView matchContents boundedByHost>
            {/* The menu speaks for the row. */}
            <View accessibilityElementsHidden>
              <AccountHeading />
            </View>
          </RNHostView>
        }
      >
        <Section>
          {items.map((item) => (
            <Toggle
              key={item.id}
              isOn={item.active}
              onIsOnChange={() => {
                if (!item.active) onPick(item.id);
              }}
            >
              <Text>{item.title}</Text>
              {item.detail ? <Text>{item.detail}</Text> : null}
              <Image systemName={icons.user.ios} />
            </Toggle>
          ))}
        </Section>
        <Section>
          <Button label={t('accounts.add')} systemImage={icons.userAdd.ios} onPress={onAdd} />
        </Section>
      </Menu>
    </Host>
  );
}
