// A room's details (pushed from its header), as Slack's channel details: its picture, name and
// topic; tiles to its threads, pinned messages, files and people, each a screen of its own; quick
// actions (call, search, notifications, invite, share); then its settings, integrations, stickers
// and log, and at the end reporting and leaving it.

import type { NotificationMode } from '@better-matrix/matrix-native/types';
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { t, tp } from '../../../i18n';
import { routes } from '../../../routes';
import { startCall } from '../../../state/actions/calls';
import { leaveRoom, listAllMembers, setNotificationMode } from '../../../state/actions/people';
import { conversationShared } from '../../../state/share';
import { shallow, useAppStore, useStore } from '../../../state/react';
import {
  account as accountOf,
  avatarId,
  directPartner,
  room as roomOf,
  roomWidgetCount,
} from '../../../state/selectors';
import { font } from '../../../theme/palette';
import { askToLeave } from '../../../ui/askToLeave';
import { Avatar } from '../../../ui/Avatar';
import { headerCall } from '../../../ui/call/stage';
import { useOpenStage } from '../../../ui/call/useOpenStage';
import { Divider, ListRow, ListSection } from '../../../ui/components';
import { useRoomName } from '../../../ui/displayNames';
import { historyLabel, notificationHint, notificationLabel } from '../../../ui/people/labels';
import { QuickAction } from '../../../ui/people/QuickAction';
import { Topic } from '../../../ui/people/Topic';
import { AddressChip, shareLink } from '../../../ui/share/Address';
import { usePresence } from '../../../ui/people/usePresence';
import { usePalette } from '../../../ui/theme';
import { Tile, Tiles } from '../../../ui/Tiles';

const MODES: ReadonlyArray<NotificationMode | null> = [null, 'AllMessages', 'MentionsOnly', 'Mute'];

export default function RoomInfoScreen() {
  const { account, roomId } = useLocalSearchParams<{ account: string; roomId: string }>();
  const store = useAppStore();
  const router = useRouter();
  const palette = usePalette();
  const room = useStore((s) => roomOf(s, account, roomId));
  const name = useRoomName(room);
  const { presence, status } = usePresence(account, directPartner(room));
  const members = useStore((s) => accountOf(s, account)?.members[roomId]);
  const widgetCount = useStore((s) => roomWidgetCount(s, account, roomId));
  const call = useStore((s) => headerCall(room, s.call.current, account), shallow);
  const openStage = useOpenStage();

  const defaultMode = useStore(
    (s) => accountOf(s, account)?.summary.default_notifications ?? 'AllMessages',
  );

  const [modes, setModes] = useState(false);
  // Whether the user may invite comes with the people, which sync drops as they change.
  // Under another screen it waits: the one with the people asks for them itself.
  const wanted = useIsFocused() && members === undefined;
  useEffect(() => {
    if (wanted) listAllMembers(store, account, roomId);
  }, [store, account, roomId, wanted]);

  if (!room) return null;
  const direct = room.kind === 'Direct';
  // A direct chat with one person shares the person; the note to self, nothing.
  const shared = conversationShared(room);

  const confirmLeave = () =>
    askToLeave(room, (forget) => {
      // Back to the room list at once: the room leaves it once the engine left it.
      router.dismissAll();
      leaveRoom(store, account, roomId, forget).catch(() => {});
    });

  // Back in the room first, where the call shows as it starts.
  const startVoice = () => {
    router.dismissTo(routes.room(account, roomId));
    void startCall(store, account, roomId, false);
  };

  return (
    <ScrollView
      testID="room-info"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <Stack.Screen options={{ title: t('info.title') }} />
      <View style={styles.head}>
        <Avatar
          account={account}
          id={avatarId(room)}
          name={name}
          media={room.avatar}
          size={84}
          presence={presence}
        />
        <Text
          accessibilityRole="header"
          style={[font.title, styles.center, { color: palette.text }]}
          selectable
        >
          {name}
        </Text>
        {status ? (
          <Text style={[font.body, styles.center, { color: palette.textMuted }]}>{status}</Text>
        ) : null}
        {shared ? <AddressChip testID="info-address" shared={shared} /> : null}
        <Topic
          testID="info-topic"
          account={account}
          roomId={roomId}
          topic={room.topic ?? t('room.no_topic')}
        />
      </View>
      <Tiles>
        <Tile
          testID="info-threads"
          icon="thread"
          title={t('info.threads')}
          href={routes.roomThreads(account, roomId)}
        />
        <Tile
          testID="info-pins"
          icon="pin"
          title={t('mobile.people.pinned')}
          count={room.pinned.length}
          href={routes.pins(account, roomId)}
        />
        <Tile
          testID="info-files"
          icon="file"
          title={t('info.files')}
          href={routes.roomFiles(account, roomId)}
        />
        <Tile
          testID="info-members"
          icon="users"
          title={t('members.title')}
          count={room.member_count}
          href={routes.roomPeople(account, roomId)}
        />
      </Tiles>
      <View style={styles.actions}>
        {call.kind === 'none' ? null : (
          <QuickAction
            testID="info-call"
            iconOnly={call.kind === 'return'}
            icon="call"
            label={
              call.kind === 'return'
                ? t('call.return')
                : call.kind === 'join'
                  ? t('call.join')
                  : t('call.start')
            }
            onPress={call.kind === 'return' ? openStage : startVoice}
          />
        )}
        <QuickAction
          testID="info-search"
          icon="search"
          label={t('mobile.tabs.search')}
          onPress={() => router.push(routes.roomSearch(account, roomId))}
        />
        <QuickAction
          testID="info-notifications"
          icon={room.notifications === 'Mute' ? 'bellOff' : 'bell'}
          label={notificationLabel(room.notifications)}
          active={modes}
          onPress={() => setModes((open) => !open)}
        />
        {members?.can_invite ? (
          <QuickAction
            testID="info-invite"
            icon="userAdd"
            label={t('mobile.people.action.invite')}
            onPress={() => router.push(routes.invite(account, roomId))}
          />
        ) : null}
        {shared ? (
          <QuickAction
            testID="info-share"
            icon="share"
            label={t('share.title')}
            onPress={() => shareLink(shared, account)}
          />
        ) : null}
      </View>
      {modes ? (
        <ListSection title={t('notify.heading')}>
          {MODES.map((mode, index) => (
            <View key={mode ?? 'default'}>
              {index > 0 ? <Divider inset={16} /> : null}
              <ListRow
                testID={`info-mode-${mode ?? 'default'}`}
                title={mode === null ? t('notify.default') : notificationLabel(mode)}
                subtitle={
                  mode === null
                    ? t('notify.default_hint', { mode: notificationLabel(defaultMode) })
                    : notificationHint(mode)
                }
                selected={
                  mode === null
                    ? !room.custom_notifications
                    : room.custom_notifications && room.notifications === mode
                }
                chevron={false}
                onPress={() => {
                  setModes(false);
                  setNotificationMode(store, account, roomId, mode);
                }}
              />
            </View>
          ))}
        </ListSection>
      ) : null}
      {room.knocks > 0 ? (
        <ListSection>
          <ListRow
            testID="info-requests"
            icon="userAdd"
            title={tp('mobile.admin.requests_count', room.knocks)}
            onPress={() => router.push(routes.roomPeople(account, roomId))}
          />
        </ListSection>
      ) : null}
      <ListSection>
        {room.can_change_settings ? (
          <>
            <ListRow
              icon="settings"
              title={t('mobile.admin.settings')}
              testID="info-settings"
              onPress={() => router.push(routes.roomSettings(account, roomId))}
            />
            <Divider inset={52} />
          </>
        ) : null}
        <ListRow
          icon="widgets"
          title={t('widgets.integrations')}
          value={widgetCount === undefined ? undefined : String(widgetCount)}
          testID="info-widgets"
          onPress={() => router.push(routes.widgets(account, roomId))}
        />
        <Divider inset={52} />
        <ListRow
          icon="sticker"
          title={t('mobile.stickers.manager_title')}
          testID="info-stickers"
          onPress={() => router.push(routes.packs(account, roomId))}
        />
        <Divider inset={52} />
        <ListRow
          icon="history"
          title={t('info.log')}
          testID="info-log"
          onPress={() => router.push(routes.roomLog(account, roomId))}
        />
        <Divider inset={52} />
        <ListRow icon="eye" title={historyLabel(room.history)} titleLines={0} />
      </ListSection>
      <ListSection>
        <ListRow
          icon="flag"
          title={t('report.action')}
          testID="info-report"
          onPress={() =>
            router.push(
              routes.report(account, { type: 'Room', data: { room_id: roomId } }, room.name),
            )
          }
        />
        <Divider inset={52} />
        <ListRow
          icon={direct ? 'trash' : 'leave'}
          title={direct ? t('mobile.people.action.delete') : t('mobile.people.action.leave')}
          danger
          testID="info-leave"
          onPress={confirmLeave}
        />
      </ListSection>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 32 },
  head: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 24,
    paddingTop: 20,
    paddingBottom: 12,
  },
  center: { textAlign: 'center' },
  actions: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 16,
    paddingHorizontal: 12,
  },
});
