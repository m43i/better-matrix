// A tab's title on iOS: its name with a chevron over the account it shows, opening the switcher as
// the system's own menu. Each account is a section of it (on Home with its spaces, elsewhere the
// account alone); once the list gets long, the accounts not on screen fold into submenus. A
// space's own options are here too, since a menu's rows take no long press.

import {
  Button,
  Host,
  HStack,
  Image,
  Menu,
  Section,
  Text,
  Toggle,
  VStack,
} from '@expo/ui/swift-ui';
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
import type { ReactElement } from 'react';

import { t, tp } from '../../i18n';
import { routes } from '../../routes';
import { switchTo } from '../../state/actions/core';
import { sameJson } from '../../state/json';
import { personName } from '../../state/names';
import { useAppStore, useStore } from '../../state/react';
import {
  accountName,
  foldsOthers,
  scopeOf,
  type SwitcherAccount,
  switcherAccounts,
  type SwitcherScope,
} from '../../state/switcher';
import { icons, type IconName } from '../icons';
import { usePalette } from '../theme';
import { spokenTitle } from './spokenTitle';

export interface TabTitleProps {
  title: string;
  /** What the switcher lists: each account with its spaces, or the accounts alone. */
  switcher: 'accounts' | 'spaces';
  /** Another scope of the account has something new (Home): a dot beside the title. */
  unread?: boolean;
}

/** The widest a title gets between the header's buttons. */
const MAX_WIDTH = 220;

/** A menu row's label: its name, how much is unread under it, and its icon. */
function rowLabel(name: string, unread: number, icon: IconName): ReactElement[] {
  return [
    <Text key="name">{name}</Text>,
    ...(unread > 0 ? [<Text key="unread">{tp('mobile.shell.unread_count', unread)}</Text>] : []),
    <Image key="icon" systemName={icons[icon].ios} />,
  ];
}

/** An account's heading: how much is unread in it, whatever its spaces say beside each. */
function withUnread(label: string, unread: number): string {
  return unread > 0 ? `${label} · ${tp('mobile.shell.unread_count', unread)}` : label;
}

export function TabTitle({ title, switcher, unread = false }: TabTitleProps) {
  const store = useAppStore();
  const palette = usePalette();
  const accounts = useStore(switcherAccounts, sameJson);
  const nameFormat = useStore((s) => s.settings.nameFormat);
  const active = accounts.find((account) => account.active);
  const space = active?.scopes.find((scope) => scope.selected)?.space ?? null;
  const fold = switcher === 'spaces' && foldsOthers(accounts);

  const nameOf = ({ summary }: SwitcherAccount) => {
    const name = accountName(summary);

    return name ? `${personName(name, nameFormat)} · ${summary.id}` : summary.id;
  };

  const scopeRow = (account: SwitcherAccount, scope: SwitcherScope) => (
    <Toggle
      key={scope.space ?? 'home'}
      isOn={scope.selected}
      onIsOnChange={() => switchTo(store, account.summary.id, scopeOf(scope.space))}
    >
      {rowLabel(
        scope.name ?? t('common.home'),
        scope.unread,
        scope.space === null ? 'home' : 'space',
      )}
    </Toggle>
  );

  const accountRow = (account: SwitcherAccount) => (
    <Toggle
      key={account.summary.id}
      isOn={account.active}
      onIsOnChange={() => switchTo(store, account.summary.id)}
    >
      {rowLabel(nameOf(account), account.unread, 'user')}
    </Toggle>
  );

  const scopes = (account: SwitcherAccount) =>
    account.scopes.map((scope) => scopeRow(account, scope));

  return (
    <Host matchContents colorScheme={palette.dark ? 'dark' : 'light'}>
      <Menu
        modifiers={[
          accessibilityIdentifier('tab-title'),
          accessibilityLabel(spokenTitle(title, active?.summary.id ?? '', unread)),
          accessibilityHint(
            t(
              switcher === 'accounts'
                ? 'mobile.shell.switcher_accounts_hint'
                : 'mobile.shell.switcher_hint',
            ),
          ),
        ]}
        label={
          <VStack spacing={0} modifiers={[frame({ maxWidth: MAX_WIDTH })]}>
            <HStack spacing={4}>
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
            <Text
              modifiers={[textFont({ size: 11 }), foregroundStyle(palette.textMuted), lineLimit(1)]}
            >
              {active?.summary.id ?? ''}
            </Text>
          </VStack>
        }
      >
        {switcher === 'accounts'
          ? accounts.map(accountRow)
          : accounts.map((account) =>
              fold && !account.active ? (
                <Menu
                  key={account.summary.id}
                  label={withUnread(nameOf(account), account.unread)}
                  systemImage={icons.user.ios}
                >
                  {scopes(account)}
                </Menu>
              ) : (
                <Section
                  key={account.summary.id}
                  title={withUnread(nameOf(account), account.unread)}
                >
                  {scopes(account)}
                </Section>
              ),
            )}
        <Section>
          {switcher === 'spaces' && active && space !== null ? (
            <Button
              label={t('mobile.shell.space_options')}
              systemImage={icons.more.ios}
              onPress={() => router.push(routes.spaceMenu(active.summary.id, space))}
            />
          ) : null}
          {switcher === 'spaces' ? (
            <Button
              label={t('create.space')}
              systemImage={icons.plus.ios}
              onPress={() => router.push(routes.newSpace())}
            />
          ) : null}
          <Button
            label={t('accounts.add')}
            systemImage={icons.userAdd.ios}
            onPress={() => router.push(routes.signIn())}
          />
        </Section>
      </Menu>
    </Host>
  );
}
