// What a Catch up card holds: the conversation, how much is unread in it, and those messages,
// oldest first. Tapping opens the conversation.

import type { AccountId, Message, RoomSummary } from '@better-matrix/matrix-native/types';
import { router } from 'expo-router';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { t, tp } from '../../i18n';
import { routes } from '../../routes';
import { loadOlder } from '../../state/actions/core';
import { releaseTimeline, retainTimeline, retryHistory } from '../../state/actions/timeline';
import { cardContent } from '../../state/catchUp';
import { kindOf } from '../../state/kinds';
import { listTime, messageText } from '../../state/lists';
import { shallow, useAppStore, useStore } from '../../state/react';
import { account as accountOf, avatarId, shownIgnored, shownTimeline } from '../../state/selectors';
import { roomKey } from '../../state/timeline';
import { font } from '../../theme/palette';
import { Avatar } from '../Avatar';
import { Badge, Button, EmptyState, Touchable } from '../components';
import { usePersonName, useRoomName } from '../displayNames';
import { Icon } from '../icons';
import { KindIcon } from '../KindIcon';
import { usePalette } from '../theme';
import { UnreadThread } from '../timeline/UnreadThread';

const NO_ONE: readonly string[] = [];

export function RoomCard({
  account,
  room,
  now,
}: {
  account: AccountId;
  room: RoomSummary;
  now: number;
}) {
  const store = useAppStore();
  const palette = usePalette();
  const name = useRoomName(room);
  const { room_id: roomId, unread, mentions } = room;
  const key = useMemo(() => roomKey(roomId), [roomId]);
  const timeline = useStore((s) => shownTimeline(s, account, key));

  const ignored = useStore((s) => shownIgnored(accountOf(s, account)) ?? NO_ONE, shallow);

  const latest = useStore((s) =>
    unread > 0 || mentions > 0 ? accountOf(s, account)?.latest[roomId] : undefined,
  );

  const content = useMemo(
    () => cardContent(account, timeline, room, ignored, latest),
    [account, timeline, room, ignored, latest],
  );

  // Before it is drawn: what the timeline kept from before isn't new.
  useLayoutEffect(() => {
    retainTimeline(store, account, key);

    return () => releaseTimeline(store, account, key);
  }, [store, account, key]);

  // Until there is something to show, as a conversation pages until its screen is full.
  const { opening, loadingOlder } = timeline;
  const looking = content.kind === 'loading' && !opening && !loadingOlder;
  useEffect(() => {
    if (looking) loadOlder(store, account, key);
  }, [looking, store, account, key]);

  const open = () => router.push(routes.room(account, roomId));

  return (
    <>
      <Touchable
        testID={`catch-up-open-${roomId}`}
        accessibilityRole="button"
        accessibilityHint={t('search.open_link', { target: name })}
        onPress={open}
        style={{ ...styles.header, borderColor: palette.divider }}
      >
        {room.kind === 'Direct' ? (
          <Avatar account={account} id={avatarId(room)} name={name} media={room.avatar} size={36} />
        ) : (
          <View style={[styles.mark, { backgroundColor: palette.bubbleOwn }]}>
            <Icon name="hash" size={20} color={palette.accent} />
          </View>
        )}
        <View style={styles.text}>
          <Text style={[font.header, { color: palette.text }]} numberOfLines={1}>
            {name}
          </Text>
          {unread > 0 ? (
            <Text style={[font.meta, { color: palette.textMuted }]}>
              {tp('mobile.shell.unread_count', unread)}
            </Text>
          ) : null}
        </View>
        <Badge count={mentions} mention />
        <Icon name="chevronRight" size={18} color={palette.textMuted} />
      </Touchable>
      {content.kind === 'failed' ? (
        <View style={styles.failed}>
          <EmptyState icon="alert" title={t('timeline.history_failed')} />
          <Button title={t('common.try_again')} onPress={() => retryHistory(store, account, key)} />
        </View>
      ) : content.kind === 'loading' ? (
        <EmptyState loading title={t('timeline.loading')} />
      ) : (
        <>
          {content.threads ? (
            <UnreadThread account={account} roomId={roomId} unread={content.threads} inset={0} />
          ) : null}
          {!content.more ? null : content.messages.length === 0 && !content.threads ? (
            <EmptyState icon="chat" title={t('mobile.shell.catch_up_more')} />
          ) : (
            <Text style={[font.meta, styles.more, { color: palette.textMuted }]}>
              {t('mobile.shell.catch_up_more')}
            </Text>
          )}
          <FlatList
            data={content.messages}
            keyExtractor={(message) => message.event_id}
            contentContainerStyle={styles.messages}
            renderItem={({ item: message }) => (
              <Pressable
                onPress={open}
                accessibilityRole="button"
                accessibilityHint={t('search.open_link', { target: name })}
              >
                <Line account={account} message={message} now={now} />
              </Pressable>
            )}
          />
        </>
      )}
    </>
  );
}

function Line({ account, message, now }: { account: AccountId; message: Message; now: number }) {
  const palette = usePalette();
  const name = usePersonName(message.sender_name);

  return (
    <View style={styles.line}>
      <Avatar
        account={account}
        id={message.sender_id}
        name={name}
        media={message.sender_avatar}
        size={32}
      />
      <View style={styles.text}>
        <View style={styles.who}>
          <Text style={[font.navStrong, styles.name, { color: palette.text }]} numberOfLines={1}>
            {name}
          </Text>
          <Text style={[font.meta, { color: palette.textMuted }]}>
            {listTime(message.timestamp_ms, now)}
          </Text>
        </View>
        <View style={styles.said}>
          <KindIcon kind={kindOf(message.content)} size={16} color={palette.textMuted} />
          <Text style={[font.body, styles.words, { color: palette.text }]} numberOfLines={8}>
            {messageText(message, name)}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  mark: {
    width: 36,
    height: 36,
    borderRadius: 9,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  more: { paddingHorizontal: 16, paddingTop: 16 },
  messages: { padding: 16, gap: 16 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  text: { flex: 1, gap: 2 },
  who: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  name: { flexShrink: 1 },
  said: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  words: { flex: 1 },
  failed: { padding: 24, gap: 16 },
});
