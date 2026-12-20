// A tab's header: its title, which opens the switcher (`TabTitle`), and at the right the tab's
// filter, if it has one, and the account on screen: its picture, with the user's status and a dot
// when another account has something new, opening the account menu (status, settings, sign out).
// iOS draws everything but the title as toolbar items, making something new included (Android's
// floating button does that): the create menu at the left, or a new chat beside the filter.
// Android's native stack lays a custom title out across the whole bar, which pushes a right item
// to the bar's start, so there the title, the filter and the picture share one row.

import { router, Stack } from 'expo-router';
import { usePersonName } from '../displayNames';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { t } from '../../i18n';
import { routes } from '../../routes';
import { createChoices } from '../../state/create';
import { shallow, useStore } from '../../state/react';
import { accountUnread } from '../../state/sections';
import { activeAccount } from '../../state/selectors';
import { icons } from '../icons';
import { usePalette } from '../theme';
import { AccountAvatar, WithDot } from './AccountButton';
import { CREATE_ITEMS, createHref } from './create';
import { filterLabel, type HeaderFilterProps } from './filter';
import { HeaderFilter } from './HeaderFilter';
import { TabTitle, type TabTitleProps } from './TabTitle';

const SIZE = 32;

function ProfileButton() {
  const summary = useStore((s) => activeAccount(s)?.summary);
  const status = useStore((s) => activeAccount(s)?.status);

  const othersUnread = useStore((s) =>
    s.accounts.some((a) => a.summary.id !== s.active && accountUnread(a) > 0),
  );

  const name = usePersonName(summary?.display_name || summary?.id || '');

  if (!summary) return null;

  return (
    <Pressable
      testID="profile-button"
      accessibilityRole="button"
      accessibilityLabel={t('mobile.shell.account_menu', { name })}
      accessibilityValue={othersUnread ? { text: t('mobile.shell.others_unread') } : undefined}
      hitSlop={8}
      onPress={() => router.push(routes.accountMenu())}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      <WithDot on={othersUnread} size={SIZE}>
        <AccountAvatar summary={summary} size={SIZE} status={status} />
      </WithDot>
    </Pressable>
  );
}

interface TabHeaderProps<T extends string> extends TabTitleProps {
  filter?: HeaderFilterProps<T>;
  /** What iOS's header makes: anything the create menu offers, or a chat. */
  create?: 'menu' | 'chat';
}

export function TabHeader<T extends string>(props: TabHeaderProps<T>) {
  const { title, switcher, unread, filter } = props;

  if (Platform.OS === 'ios') return <IosHeader {...props} />;

  return (
    <Stack.Screen
      options={{
        title,
        headerTitle: () => (
          <View style={styles.row}>
            <View style={styles.title}>
              <TabTitle title={title} switcher={switcher} unread={unread} />
            </View>
            {filter ? <HeaderFilter filter={filter} /> : null}
            <ProfileButton />
          </View>
        ),
      }}
    />
  );
}

function IosHeader<T extends string>({
  title,
  switcher,
  unread,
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
          headerTitle: () => <TabTitle title={title} switcher={switcher} unread={unread} />,
        }}
      />
      {create === 'menu' && account ? (
        <Stack.Toolbar placement="left">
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
        </Stack.Toolbar>
      ) : null}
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
        <Stack.Toolbar.View hidesSharedBackground>
          <ProfileButton />
        </Stack.Toolbar.View>
      </Stack.Toolbar>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingRight: 16, gap: 12 },
  title: { flex: 1, flexDirection: 'row' },
});
