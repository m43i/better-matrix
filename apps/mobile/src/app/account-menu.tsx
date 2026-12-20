// The account menu, opened from the avatar in a tab's header: only the user on the account on
// screen, their name, status message and status, settings, and signing out. Switching and adding
// accounts is the switcher's, behind the title (`ui/shell/TabTitle`).

import type { Status } from '@better-matrix/matrix-native/types';
import { personName } from '../state/names';
import { router } from 'expo-router';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { t } from '../i18n';
import { routes } from '../routes';
import { setStatus, signOut } from '../state/actions/accounts';
import { useAppStore, useStore } from '../state/react';
import { sendTimeText } from '../state/schedule';
import { activeAccount } from '../state/selectors';
import { statusMessageDeadline } from '../state/statusMessage';
import { font } from '../theme/palette';
import { Divider, ListRow, ListSection } from '../ui/components';
import { AccountAvatar, StatusDot } from '../ui/shell/AccountButton';
import { useNow } from '../ui/shell/useNow';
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
  const now = useNow();
  const message = useStore((s) => activeAccount(s)?.statusMessage);

  const clearAt = useStore((s) => {
    const data = activeAccount(s);

    return data ? statusMessageDeadline(data, now) : null;
  });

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
      {current ? (
        <View style={styles.who}>
          <AccountAvatar summary={current} size={48} status={status} />
          <View style={styles.grow}>
            <Text style={[font.header, { color: palette.text }]} numberOfLines={1}>
              {personName(current.display_name || current.id, nameFormat)}
            </Text>
            <Text style={[font.meta, { color: palette.textMuted }]} numberOfLines={1}>
              {current.id}
            </Text>
          </View>
        </View>
      ) : null}
      {current ? (
        <ListSection>
          <ListRow
            testID="open-status-message"
            icon="sticker"
            title={message ?? t('status_message.set')}
            subtitle={
              clearAt === null
                ? undefined
                : t('status_message.expires_at', { time: sendTimeText(clearAt, now) })
            }
            onPress={() => router.push(routes.statusMessage(current.id))}
          />
        </ListSection>
      ) : null}
      {current && status ? (
        <ListSection title={t('status.heading')}>
          {STATUSES.map((choice, i) => (
            <View key={choice.id}>
              {i > 0 ? <Divider inset={52} /> : null}
              <ListRow
                testID={`status-${choice.id}`}
                title={t(choice.title)}
                subtitle={choice.status === 'Hidden' ? t('status.hidden_hint') : undefined}
                leading={
                  <View style={styles.status}>
                    <StatusDot status={choice.status} size={12} ring={palette.surface} />
                  </View>
                }
                selected={choice.status === status}
                chevron={false}
                onPress={() => {
                  setStatus(store, current.id, choice.status);
                  router.back();
                }}
              />
            </View>
          ))}
        </ListSection>
      ) : null}
      <ListSection>
        <ListRow
          testID="account-menu-settings"
          icon="settings"
          title={t('settings.title')}
          onPress={() => go(routes.settings())}
        />
        {current ? (
          <>
            <Divider inset={52} />
            <ListRow
              testID="account-menu-sign-out"
              icon="signOut"
              title={t('accounts.sign_out', {
                name: personName(current.display_name || current.id, nameFormat),
              })}
              danger
              chevron={false}
              onPress={confirmSignOut}
            />
          </>
        ) : null}
      </ListSection>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 24 },
  who: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 24,
  },
  grow: { flex: 1 },
  status: { width: 22, alignItems: 'center' },
});
