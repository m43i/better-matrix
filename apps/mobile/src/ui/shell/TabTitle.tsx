// Home's title on iOS: the scope it shows with a chevron, opening the switcher as the system's own
// menu: Home and the spaces of the account on screen. A space's own options are here too, since a
// menu's rows take no long press.

import { Button, Host, HStack, Image, Menu, Section, Text, Toggle } from '@expo/ui/swift-ui';
import {
  accessibilityHint,
  accessibilityIdentifier,
  accessibilityLabel,
  font as textFont,
  foregroundStyle,
  frame,
  lineLimit,
} from '@expo/ui/swift-ui/modifiers';
import { router } from 'expo-router';

import { t, tp } from '../../i18n';
import { routes } from '../../routes';
import { setScope } from '../../state/actions/core';
import { sameJson } from '../../state/json';
import { useAppStore, useStore } from '../../state/react';
import { scopeOf, switcherScopes } from '../../state/switcher';
import { icons } from '../icons';
import { usePalette } from '../theme';
import { spokenTitle } from './spokenTitle';

export interface TabTitleProps {
  /** The account on screen. */
  account: string;
  title: string;
  /** Another scope of the account has something new: a dot beside the title. */
  unread: boolean;
}

/** The widest a title gets between the header's buttons. */
const MAX_WIDTH = 220;

export function TabTitle({ account, title, unread }: TabTitleProps) {
  const store = useAppStore();
  const palette = usePalette();
  const scopes = useStore(switcherScopes, sameJson);
  const space = scopes.find((scope) => scope.selected)?.space ?? null;

  return (
    <Host matchContents colorScheme={palette.dark ? 'dark' : 'light'}>
      <Menu
        modifiers={[
          accessibilityIdentifier('tab-title'),
          accessibilityLabel(spokenTitle(title, unread)),
          accessibilityHint(t('mobile.shell.switcher_hint')),
        ]}
        label={
          <HStack spacing={4} modifiers={[frame({ maxWidth: MAX_WIDTH })]}>
            <Text
              modifiers={[
                textFont({ size: 17, weight: 'semibold' }),
                foregroundStyle(palette.text),
                lineLimit(1),
              ]}
            >
              {title}
            </Text>
            <Image systemName={icons.chevronDown.ios} size={11} color={palette.textMuted} />
            {unread ? <Image systemName="circle.fill" size={7} color={palette.mention} /> : null}
          </HStack>
        }
      >
        <Section>
          {scopes.map((scope) => (
            <Toggle
              key={scope.space ?? 'home'}
              isOn={scope.selected}
              onIsOnChange={() => setScope(store, account, scopeOf(scope.space))}
            >
              <Text>{scope.name ?? t('common.home')}</Text>
              {scope.unread > 0 ? (
                <Text>{tp('mobile.shell.unread_count', scope.unread)}</Text>
              ) : null}
              <Image systemName={icons[scope.space === null ? 'home' : 'space'].ios} />
            </Toggle>
          ))}
        </Section>
        <Section>
          {space !== null ? (
            <Button
              label={t('mobile.shell.space_options')}
              systemImage={icons.more.ios}
              onPress={() => router.push(routes.spaceMenu(account, space))}
            />
          ) : null}
          <Button
            label={t('create.space')}
            systemImage={icons.plus.ios}
            onPress={() => router.push(routes.newSpace())}
          />
        </Section>
      </Menu>
    </Host>
  );
}
