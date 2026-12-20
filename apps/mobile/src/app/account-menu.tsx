// The account menu, opened from the avatar in a tab's header and laid out as the desktop's: the
// account on screen, whose row drops the list to switch to another or add one
// (`ui/accounts/AccountPicker`), the user's status message and status on it, settings, and signing
// out.

import type { Status } from '@better-matrix/matrix-native/types';
import { personName } from '../state/names';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { t } from '../i18n';
import { routes } from '../routes';
import { setStatus, signOut } from '../state/actions/accounts';
import { setActive } from '../state/actions/core';
import { useAppStore, useStore } from '../state/react';
import { activeAccount } from '../state/selectors';
import { AccountList, AccountRow } from '../ui/accounts/AccountPicker';
import { MenuHeading, MenuRow } from '../ui/accounts/MenuRow';
import { StatusField } from '../ui/accounts/StatusField';
import { Divider } from '../ui/components';
import { StatusDot } from '../ui/shell/AccountButton';
import { usePalette } from '../ui/theme';

/** The statuses to choose from, in order, with their stable IDs and titles' catalog keys. */
const STATUSES = [
  { status: 'Online', id: 'online', title: 'status.online' },
  { status: 'Away', id: 'away', title: 'status.away' },
  { status: 'Hidden', id: 'hidden', title: 'status.hidden' },
] as const satisfies readonly { status: Status; id: string; title: string }[];

/** Leaves this sheet for another screen. */
function go(href: Parameters<typeof router.push>[0]) {
  router.back();
  router.push(href);
}

export default function AccountMenuScreen() {
  const store = useAppStore();
  const palette = usePalette();
  const nameFormat = useStore((s) => s.settings.nameFormat);
  const current = useStore((s) => activeAccount(s)?.summary);
  const status = useStore((s) => activeAccount(s)?.status);
  const [listing, setListing] = useState(false);
  /** Where the list of accounts drops from: the first row's end. */
  const [drop, setDrop] = useState(0);

  const confirmSignOut = () => {
    if (!current) return;
    Alert.alert(
      t('accounts.sign_out', { name: personName(current.display_name || current.id, nameFormat) }),
      t('mobile.accounts.sign_out_hint'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('sessions.sign_out'),
          style: 'destructive',
          onPress: () => {
            router.back();
            signOut(store, current.id);
          },
        },
      ],
    );
  };

  return (
    <ScrollView style={{ backgroundColor: palette.sheet }} contentContainerStyle={styles.content}>
      <View onLayout={({ nativeEvent: { layout } }) => setDrop(layout.y + layout.height)}>
        <AccountRow open={listing} onPress={() => setListing(!listing)} />
      </View>
      {current ? <StatusField account={current.id} /> : null}
      {current && status ? (
        <>
          <Divider />
          <MenuHeading title={t('status.heading')} />
          {STATUSES.map((choice) => (
            <MenuRow
              key={choice.id}
              testID={`status-${choice.id}`}
              mark={<StatusDot status={choice.status} size={12} ring={palette.sheet} />}
              title={t(choice.title)}
              subtitle={choice.status === 'Hidden' ? t('status.hidden_hint') : undefined}
              checked={choice.status === status}
              onPress={() => {
                setStatus(store, current.id, choice.status);
                router.back();
              }}
            />
          ))}
        </>
      ) : null}
      <Divider />
      <MenuRow
        testID="account-menu-settings"
        icon="settings"
        title={t('settings.title')}
        onPress={() => go(routes.settings())}
      />
      {current ? (
        <>
          <Divider />
          <MenuRow
            testID="account-menu-sign-out"
            icon="signOut"
            title={t('accounts.sign_out', {
              name: personName(current.display_name || current.id, nameFormat),
            })}
            danger
            onPress={confirmSignOut}
          />
        </>
      ) : null}
      {listing ? (
        <AccountList
          top={drop}
          onPick={(account) => {
            router.back();
            setActive(store, account);
          }}
          onAdd={() => go(routes.signIn())}
          onClose={() => setListing(false)}
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ content: { paddingTop: 16, paddingBottom: 24 } });
