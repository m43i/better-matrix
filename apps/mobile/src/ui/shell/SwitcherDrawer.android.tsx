// The switcher on Android: a side drawer over the tabs, opened from a tab's title or by swiping
// right on Home. From Home it lists every account with its Home and spaces; from the other tabs,
// where spaces don't apply, the accounts alone. A long press on a space opens its sheet
// (settings, its rooms, leaving).

import { router, usePathname } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Drawer } from 'react-native-drawer-layout';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t, tp } from '../../i18n';
import { routes } from '../../routes';
import { setSwitcher, switchTo } from '../../state/actions/core';
import { sameJson } from '../../state/json';
import { personName } from '../../state/names';
import { useAppStore, useStore } from '../../state/react';
import {
  accountName,
  scopeOf,
  type SwitcherAccount,
  switcherAccounts,
  type SwitcherScope,
} from '../../state/switcher';
import { font } from '../../theme/palette';
import { Avatar } from '../Avatar';
import { Badge, Touchable } from '../components';
import { Icon, type IconName } from '../icons';
import { usePalette } from '../theme';
import { AccountAvatar } from './AccountButton';

/** Material's widest navigation drawer. */
const MAX_WIDTH = 360;

export function SwitcherDrawer({ children }: { children: ReactNode }) {
  const store = useAppStore();
  const palette = usePalette();
  const { width } = useWindowDimensions();
  const open = useStore((s) => s.switcher !== 'closed');
  // The tabs show Home: the only one that swipes, as the others' rows have swipes of their own.
  const home = usePathname() === routes.home();

  // Back closes the drawer before it leaves the app.
  useEffect(() => {
    if (!open) return;

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setSwitcher(store, 'closed');

      return true;
    });

    return () => subscription.remove();
  }, [open, store]);

  return (
    <Drawer
      open={open}
      onOpen={() => {
        // A swipe opens it on Home; the title already said what it lists.
        if (store.getState().switcher === 'closed') setSwitcher(store, 'spaces');
      }}
      onClose={() => setSwitcher(store, 'closed')}
      drawerType="front"
      drawerStyle={{
        width: Math.min(width * 0.84, MAX_WIDTH),
        backgroundColor: palette.bg,
      }}
      overlayStyle={{ backgroundColor: palette.scrim }}
      overlayAccessibilityLabel={t('common.close')}
      swipeEnabled={home || open}
      // The whole list: the screen's edge is Android's own Back gesture.
      swipeEdgeWidth={width}
      renderDrawerContent={() => <SwitcherList open={open} home={home} />}
    >
      {children}
    </Drawer>
  );
}

function SwitcherList({ open, home }: { open: boolean; home: boolean }) {
  const store = useAppStore();
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const accounts = useStore(switcherAccounts, sameJson);
  const mode = useStore((s) => s.switcher);
  const [listed, setListed] = useState<'accounts' | 'spaces'>('spaces');
  // It keeps what it listed while it slides away; on Home, where a swipe opens it, it waits with
  // the spaces.
  const next = mode !== 'closed' ? mode : home ? 'spaces' : listed;

  if (next !== listed) setListed(next);

  /** Closes the drawer, then opens `href` over the tabs. */
  const go = (href: Parameters<typeof router.push>[0]) => {
    setSwitcher(store, 'closed');
    router.push(href);
  };

  return (
    <ScrollView
      testID="switcher"
      // Off screen it is no place for a screen reader to go.
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }}
    >
      {accounts.map((account) => (
        <View key={account.summary.id} style={styles.account}>
          <AccountRow
            account={account}
            onPress={listed === 'accounts' ? () => switchTo(store, account.summary.id) : undefined}
          />
          {listed === 'spaces'
            ? account.scopes.map((scope) => (
                <ScopeRow
                  key={scope.space ?? 'home'}
                  account={account}
                  scope={scope}
                  onPress={() => switchTo(store, account.summary.id, scopeOf(scope.space))}
                  onOptions={go}
                />
              ))
            : null}
        </View>
      ))}
      <View style={[styles.foot, { borderTopColor: palette.divider }]}>
        {listed === 'spaces' ? (
          <FootRow
            testID="switcher-new-space"
            icon="plus"
            title={t('create.space')}
            onPress={() => go(routes.newSpace())}
          />
        ) : null}
        <FootRow
          testID="switcher-add-account"
          icon="userAdd"
          title={t('accounts.add')}
          onPress={() => go(routes.signIn())}
        />
      </View>
    </ScrollView>
  );
}

/** An account: the heading over its scopes, or (with `onPress`) a row to switch to it. */
function AccountRow({ account, onPress }: { account: SwitcherAccount; onPress?: () => void }) {
  const palette = usePalette();
  const nameFormat = useStore((s) => s.settings.nameFormat);
  const { summary } = account;
  const named = accountName(summary);
  const name = named ? personName(named, nameFormat) : summary.id;
  const label = named ? `${name}, ${summary.id}` : name;

  const content = (
    <>
      <AccountAvatar summary={summary} size={36} />
      <View style={styles.grow}>
        <Text style={[font.bodyStrong, { color: palette.text }]} numberOfLines={1}>
          {name}
        </Text>
        {named ? (
          <Text style={[font.meta, { color: palette.textMuted }]} numberOfLines={1}>
            {summary.id}
          </Text>
        ) : null}
      </View>
      <Badge count={account.unread} />
    </>
  );

  if (!onPress)
    return (
      <View
        accessible
        accessibilityRole="header"
        accessibilityLabel={spoken(label, account.unread)}
        style={styles.heading}
      >
        {content}
      </View>
    );

  return (
    <Touchable
      testID={`switch-${summary.id}`}
      accessibilityRole="button"
      accessibilityState={{ selected: account.active }}
      accessibilityLabel={spoken(label, account.unread)}
      onPress={onPress}
      style={{
        ...styles.heading,
        ...styles.pill,
        backgroundColor: account.active ? palette.sidebarSelected : 'transparent',
      }}
    >
      {content}
    </Touchable>
  );
}

function ScopeRow({
  account,
  scope,
  onPress,
  onOptions,
}: {
  account: SwitcherAccount;
  scope: SwitcherScope;
  onPress: () => void;
  onOptions: (href: Parameters<typeof router.push>[0]) => void;
}) {
  const palette = usePalette();
  const { space } = scope;
  const id = account.summary.id;
  const name = scope.name ?? t('common.home');
  const color = scope.selected ? palette.sidebarSelectedText : palette.text;

  return (
    <Touchable
      testID={`scope-${id}-${space ?? 'home'}`}
      accessibilityRole="button"
      accessibilityState={{ selected: scope.selected }}
      accessibilityLabel={spoken(name, scope.unread)}
      accessibilityHint={space === null ? undefined : t('mobile.shell.room_hint')}
      onPress={onPress}
      onLongPress={space === null ? undefined : () => onOptions(routes.spaceMenu(id, space))}
      delayLongPress={350}
      style={{
        ...styles.row,
        ...styles.pill,
        backgroundColor: scope.selected ? palette.sidebarSelected : 'transparent',
      }}
    >
      {space === null ? (
        <View style={styles.mark}>
          <Icon name="home" size={22} color={color} />
        </View>
      ) : (
        <Avatar account={id} id={space} name={name} media={scope.avatar} size={28} />
      )}
      <Text
        style={[scope.unread > 0 ? font.navStrong : font.nav, styles.grow, { color }]}
        numberOfLines={1}
      >
        {name}
      </Text>
      <Badge count={scope.unread} />
    </Touchable>
  );
}

function FootRow({
  icon,
  title,
  onPress,
  testID,
}: {
  icon: IconName;
  title: string;
  onPress: () => void;
  testID: string;
}) {
  const palette = usePalette();

  return (
    <Touchable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={{ ...styles.row, ...styles.pill }}
    >
      <View style={styles.mark}>
        <Icon name={icon} size={22} color={palette.textMuted} />
      </View>
      <Text style={[font.nav, { color: palette.text }]}>{title}</Text>
    </Touchable>
  );
}

/** A row as a screen reader says it: its name, and how much is unread under it. */
function spoken(name: string, unread: number): string {
  return unread > 0 ? `${name}, ${tp('mobile.shell.unread_count', unread)}` : name;
}

const styles = StyleSheet.create({
  account: { paddingBottom: 8 },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    minHeight: 48,
  },
  pill: { marginHorizontal: 8, borderRadius: 24, overflow: 'hidden' },
  mark: { width: 28, alignItems: 'center' },
  grow: { flex: 1 },
  foot: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 4, paddingTop: 8 },
});
