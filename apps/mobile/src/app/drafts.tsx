// The Drafts page, from Home's card: every message the user started on this account and hasn't
// sent, the one written last first, as the desktop's page lists them. A row opens its room (or
// thread) with the draft back in the composer; its bin, once confirmed, throws the draft away.

import type { AccountId, KeptDraft, RoomSummary } from '@better-matrix/matrix-native/types';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Alert, FlatList, StyleSheet, Text, View } from 'react-native';

import { t } from '../i18n';
import { routes } from '../routes';
import { discardDraft, listDrafts } from '../state/actions/drafts';
import { listedDrafts } from '../state/drafts';
import { listTime } from '../state/lists';
import { shallow, useAppStore, useStore } from '../state/react';
import { account as accountOf, avatarId, room as roomOf } from '../state/selectors';
import { timelineId } from '../state/timeline';
import { font } from '../theme/palette';
import { Avatar } from '../ui/Avatar';
import { Button, Divider, EmptyState, IconButton, Touchable } from '../ui/components';
import { useRoomName } from '../ui/displayNames';
import { Icon } from '../ui/icons';
import { useNow } from '../ui/shell/useNow';
import { usePalette } from '../ui/theme';

export default function DraftsScreen() {
  const { account } = useLocalSearchParams<{ account: string }>();
  const store = useAppStore();
  const now = useNow();

  const drafts = useStore((s) => {
    const data = accountOf(s, account);

    return data ? listedDrafts(data, s.focusedTimeline) : [];
  }, shallow);

  // Which drafts to list depends on the rooms the account is in, known a moment after it starts.
  const status = useStore((s) => {
    const data = accountOf(s, account);

    return data?.drafts && (data.roomsLoaded || data.drafts.status === 'failed')
      ? data.drafts.status
      : 'reading';
  });

  useEffect(() => listDrafts(store, account), [store, account]);

  return (
    <>
      <Stack.Screen options={{ title: t('drafts.title') }} />
      <FlatList
        testID="drafts"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={Separator}
        data={drafts}
        keyExtractor={(draft) => timelineId(draft.key)}
        renderItem={({ item }) => <DraftRow account={account} draft={item} now={now} />}
        // Above whatever was written since, which is not all of them.
        ListHeaderComponent={
          status === 'failed' ? (
            <View style={styles.failed}>
              <EmptyState icon="alert" title={t('mobile.shell.drafts_failed')} />
              <Button
                testID="drafts-retry"
                title={t('common.try_again')}
                onPress={() => listDrafts(store, account)}
              />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          status === 'listed' ? (
            <EmptyState icon="pencil" title={t('drafts.empty')} body={t('drafts.empty_hint')} />
          ) : status === 'reading' ? (
            <EmptyState loading title={t('info.loading')} />
          ) : undefined
        }
      />
    </>
  );
}

function Separator() {
  return <Divider inset={62} />;
}

function DraftRow({ account, draft, now }: { account: AccountId; draft: KeptDraft; now: number }) {
  const room = useStore((s) => roomOf(s, account, draft.key.room_id));

  return room ? <RoomDraft account={account} draft={draft} room={room} now={now} /> : null;
}

/** Where a draft is being written, what it says so far and when it was last written. */
function RoomDraft({
  account,
  draft,
  room,
  now,
}: {
  account: AccountId;
  draft: KeptDraft;
  room: RoomSummary;
  now: number;
}) {
  const store = useAppStore();
  const router = useRouter();
  const palette = usePalette();
  const shown = useRoomName(room);
  const name = room.note_to_self ? t('note_to_self.name') : shown;
  const { room_id: roomId, thread } = draft.key;
  const id = timelineId(draft.key);
  const words = [...(thread !== null ? [t('drafts.in_thread')] : []), draft.draft.body.trim()];
  const plain = room.note_to_self || room.kind === 'Group';

  const open = () =>
    router.push(
      thread !== null ? routes.thread(account, roomId, thread) : routes.room(account, roomId),
    );

  const confirmDiscard = () =>
    Alert.alert(t('confirm.discard_draft_title'), t('confirm.discard_draft_body'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('drafts.discard'),
        style: 'destructive',
        onPress: () => discardDraft(store, account, draft.key),
      },
    ]);

  return (
    <View style={styles.row}>
      <Touchable
        testID={`draft-${id}`}
        accessibilityRole="button"
        accessibilityLabel={[t('drafts.open', { room: name }), ...words].join(', ')}
        onPress={open}
        style={styles.open}
      >
        {plain ? (
          <View style={[styles.mark, { backgroundColor: palette.bubbleOwn }]}>
            <Icon name={room.note_to_self ? 'note' : 'hash'} size={18} color={palette.accent} />
          </View>
        ) : (
          <Avatar account={account} id={avatarId(room)} name={name} media={room.avatar} size={32} />
        )}
        <View style={styles.text}>
          <View style={styles.line}>
            <Text style={[font.navStrong, styles.name, { color: palette.text }]} numberOfLines={1}>
              {name}
            </Text>
            {thread !== null ? (
              <Text style={[font.meta, { color: palette.textMuted }]}>{t('drafts.in_thread')}</Text>
            ) : null}
            <View style={styles.space} />
            <Text style={[font.meta, { color: palette.textMuted }]}>
              {listTime(draft.updated_ms, now)}
            </Text>
          </View>
          <Text style={[font.meta, { color: palette.textMuted }]} numberOfLines={3}>
            {draft.draft.body.trim()}
          </Text>
        </View>
      </Touchable>
      <IconButton
        testID={`draft-discard-${id}`}
        icon="trash"
        label={[t('drafts.discard_in', { room: name }), ...words].join(', ')}
        color={palette.textMuted}
        onPress={confirmDiscard}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingVertical: 8 },
  failed: { paddingHorizontal: 32, paddingBottom: 16, gap: 16 },
  row: { flexDirection: 'row', alignItems: 'flex-start', paddingRight: 8 },
  open: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 10,
  },
  mark: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, gap: 2 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1 },
  space: { flex: 1 },
});
