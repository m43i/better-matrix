// The account picker on iOS: the account menu's first row, opening the system's menu with every
// signed-in account, to put another on screen, and Add account. The app lays out and draws the row,
// with the menu unseen over it: hosted in SwiftUI as the menu's label, the row lost its full width.

import { Button, Host, Image, Menu, Rectangle, Section, Text, Toggle } from '@expo/ui/swift-ui';
import * as modifiers from '@expo/ui/swift-ui/modifiers';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { t } from '../../i18n';
import { icons } from '../icons';
import { usePalette } from '../theme';
import { AccountHeading } from './AccountHeading';
import { type AccountPickerProps, useAccountPicker } from './useAccountPicker';

export function AccountPicker({ onPick, onAdd }: AccountPickerProps) {
  const palette = usePalette();
  const { items, label } = useAccountPicker();
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });

  return (
    <View onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}>
      {/* The menu speaks for the row. */}
      <View accessibilityElementsHidden>
        <AccountHeading />
      </View>
      <Host
        style={StyleSheet.absoluteFill}
        colorScheme={palette.dark ? 'dark' : 'light'}
        ignoreSafeArea="all"
      >
        <Menu
          modifiers={[
            modifiers.accessibilityIdentifier('account-picker'),
            modifiers.accessibilityLabel(label),
            modifiers.accessibilityHint(t('mobile.shell.accounts_hint')),
          ]}
          label={
            <Rectangle
              modifiers={[
                modifiers.foregroundStyle('transparent'),
                modifiers.frame({ width, height }),
                // Clear, it would let taps through.
                modifiers.contentShape(modifiers.shapes.rectangle()),
              ]}
            />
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
    </View>
  );
}
