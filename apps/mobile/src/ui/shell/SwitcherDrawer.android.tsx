// The switcher on Android: a side drawer over the tabs, opened from Home's title or by swiping
// right on Home, with Home and the spaces of the account on screen. A long press on a space opens
// its sheet (settings, its rooms, leaving).

import { router, usePathname } from 'expo-router';
import { type ReactNode, useEffect } from 'react';
import { BackHandler, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Drawer } from 'react-native-drawer-layout';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t, tp } from '../../i18n';
import { routes } from '../../routes';
import { setScope, setSwitcher } from '../../state/actions/core';
import { sameJson } from '../../state/json';
import { useAppStore, useStore } from '../../state/react';
import { scopeOf, switcherScopes, type SwitcherScope } from '../../state/switcher';
import { font } from '../../theme/palette';
import { Avatar } from '../Avatar';
import { Badge, Touchable } from '../components';
import { Icon } from '../icons';
import { usePalette } from '../theme';

/** Material's widest navigation drawer. */
const MAX_WIDTH = 360;

export function SwitcherDrawer({ children }: { children: ReactNode }) {
  const store = useAppStore();
  const palette = usePalette();
  const { width } = useWindowDimensions();
  const open = useStore((s) => s.switcher);
  // The tabs show Home: the only one that swipes, as the others' rows have swipes of their own.
  const home = usePathname() === routes.home();

  // Back closes the drawer before it leaves the app.
  useEffect(() => {
    if (!open) return;

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setSwitcher(store, false);

      return true;
    });

    return () => subscription.remove();
  }, [open, store]);

  return (
    <Drawer
      open={open}
      onOpen={() => setSwitcher(store, true)}
      onClose={() => setSwitcher(store, false)}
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
      renderDrawerContent={() => <SwitcherList open={open} />}
    >
      {children}
    </Drawer>
  );
}

function SwitcherList({ open }: { open: boolean }) {
  const store = useAppStore();
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const account = useStore((s) => s.active);
  const scopes = useStore(switcherScopes, sameJson);

  if (!account) return null;

  /** Closes the drawer, then opens `href` over the tabs. */
  const go = (href: Parameters<typeof router.push>[0]) => {
    setSwitcher(store, false);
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
      <Text
        accessibilityRole="header"
        style={[font.workspace, styles.heading, { color: palette.text }]}
      >
        {t('search.spaces')}
      </Text>
      {scopes.map((scope) => (
        <ScopeRow
          key={scope.space ?? 'home'}
          account={account}
          scope={scope}
          onPress={() => {
            setScope(store, account, scopeOf(scope.space));
            setSwitcher(store, false);
          }}
          onOptions={go}
        />
      ))}
      <View style={[styles.foot, { borderTopColor: palette.divider }]}>
        <Touchable
          testID="switcher-new-space"
          accessibilityRole="button"
          onPress={() => go(routes.newSpace())}
          style={{ ...styles.row, ...styles.pill }}
        >
          <View style={styles.mark}>
            <Icon name="plus" size={22} color={palette.textMuted} />
          </View>
          <Text style={[font.nav, { color: palette.text }]}>{t('create.space')}</Text>
        </Touchable>
      </View>
    </ScrollView>
  );
}

function ScopeRow({
  account,
  scope,
  onPress,
  onOptions,
}: {
  account: string;
  scope: SwitcherScope;
  onPress: () => void;
  onOptions: (href: Parameters<typeof router.push>[0]) => void;
}) {
  const palette = usePalette();
  const { space } = scope;
  const name = scope.name ?? t('common.home');
  const color = scope.selected ? palette.sidebarSelectedText : palette.text;

  return (
    <Touchable
      testID={`scope-${account}-${space ?? 'home'}`}
      accessibilityRole="button"
      accessibilityState={{ selected: scope.selected }}
      accessibilityLabel={
        scope.unread > 0 ? `${name}, ${tp('mobile.shell.unread_count', scope.unread)}` : name
      }
      accessibilityHint={space === null ? undefined : t('mobile.shell.room_hint')}
      onPress={onPress}
      onLongPress={space === null ? undefined : () => onOptions(routes.spaceMenu(account, space))}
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
        <Avatar account={account} id={space} name={name} media={scope.avatar} size={28} />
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

const styles = StyleSheet.create({
  heading: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 12 },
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
