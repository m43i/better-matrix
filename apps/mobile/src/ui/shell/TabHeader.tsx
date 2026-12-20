// A tab's header on iOS: the account on screen at the left (`ProfileButton`), the tab's title in
// the middle, and at the right what the tab does: its filter, if it has one, and making something
// new. Home's title opens the switcher (`TabTitle`). All but that title are the bar's own.

import { router, Stack } from 'expo-router';

import { t } from '../../i18n';
import { routes } from '../../routes';
import { createChoices } from '../../state/create';
import { shallow, useStore } from '../../state/react';
import { activeAccount } from '../../state/selectors';
import { icons } from '../icons';
import { usePalette } from '../theme';
import { CREATE_ITEMS, createHref } from './create';
import { filterLabel, type HeaderFilterProps } from './filter';
import { ProfileButton } from './ProfileButton';
import { TabTitle } from './TabTitle';

export interface TabHeaderProps<T extends string> {
  title: string;
  /** The title opens the switcher (Home); with `unread`, another scope has something new. */
  switcher?: { unread: boolean };
  filter?: HeaderFilterProps<T>;
  /** What iOS's header makes: anything the create menu offers, or a chat. */
  create?: 'menu' | 'chat';
}

export function TabHeader<T extends string>({
  title,
  switcher,
  filter,
  create,
}: TabHeaderProps<T>) {
  const palette = usePalette();

  // Only what the create menu depends on: the rest of the account leaves the header alone.
  const account = useStore((s) => {
    const data = activeAccount(s);

    return data && { summary: data.summary, scope: data.scope, spaces: data.spaces };
  }, shallow);

  const filtered = filter !== undefined && filter.selected !== filter.all;

  return (
    <>
      <Stack.Screen
        options={{
          title,
          headerTitle:
            switcher && account
              ? () => (
                  <TabTitle account={account.summary.id} title={title} unread={switcher.unread} />
                )
              : undefined,
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.View hidesSharedBackground>
          <ProfileButton />
        </Stack.Toolbar.View>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        {filter ? (
          <Stack.Toolbar.Menu
            icon={icons.filter.ios}
            accessibilityLabel={`${t('mobile.shell.filter')}, ${filterLabel(filter)}`}
            tintColor={filtered ? palette.accent : undefined}
            variant={filtered ? 'prominent' : 'plain'}
          >
            {filter.options.map((option) => (
              <Stack.Toolbar.MenuAction
                key={option.value}
                icon={icons[option.icon].ios}
                isOn={option.value === filter.selected}
                onPress={() => filter.onChange(option.value)}
              >
                {option.label}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
        ) : null}
        {create === 'chat' ? (
          <Stack.Toolbar.Button
            icon={icons.compose.ios}
            accessibilityLabel={t('create.chat')}
            onPress={() => router.push(routes.newChat())}
          />
        ) : null}
        {create === 'menu' && account ? (
          <Stack.Toolbar.Menu icon={icons.plus.ios} accessibilityLabel={t('create.menu')}>
            {createChoices(account).map((choice) => (
              <Stack.Toolbar.MenuAction
                key={choice}
                icon={icons[CREATE_ITEMS[choice].icon].ios}
                onPress={() => router.push(createHref(choice, account))}
              >
                {t(CREATE_ITEMS[choice].label)}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
        ) : null}
      </Stack.Toolbar>
    </>
  );
}
