// One entry of the Activity tab: who did what and where, the message's words and when. Tapping
// opens the message where it was sent.

import type { AccountId, Activity } from '@better-matrix/matrix-native/types';
import { router } from 'expo-router';
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { t } from '../../i18n';
import { routes } from '../../routes';
import { missedCallOf, reactionOf } from '../../state/activity';
import { listTime } from '../../state/lists';
import { useStore } from '../../state/react';
import { room as roomOf } from '../../state/selectors';
import { font } from '../../theme/palette';
import { Avatar } from '../Avatar';
import { Touchable } from '../components';
import { usePersonName, useRoomName } from '../displayNames';
import { ReactionImage } from '../emoji/ReactionImage';
import { KindIcon } from '../KindIcon';
import { usePalette } from '../theme';
import { activityTitle, activityWords } from './words';

export const ActivityRow = memo(function ActivityRow({
  account,
  entry,
  fresh,
  now,
}: {
  account: AccountId;
  entry: Activity;
  /** The user hasn't seen it before this visit to the tab. */
  fresh: boolean;
  now: number;
}) {
  const palette = usePalette();
  const { person, room_id: roomId, message_id: messageId, thread } = entry;
  const room = useStore((s) => roomOf(s, account, roomId));
  const name = usePersonName(person.name);
  const roomName = useRoomName(room);
  const title = activityTitle(entry, name, room && room.kind !== 'Direct' ? roomName : null);
  const words = activityWords(entry, name);
  const reaction = reactionOf(entry);

  return (
    <Touchable
      testID={`activity-${entry.event_id}`}
      accessibilityRole="button"
      accessibilityLabel={[
        title,
        ...(reaction === null ? [] : [reaction.startsWith('mxc://') ? t('emoji.image') : reaction]),
        words,
        listTime(entry.timestamp_ms, now),
        ...(fresh ? [t('activity.unseen')] : []),
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityHint={t('message.open')}
      onPress={() =>
        router.push(
          thread === null
            ? routes.room(account, roomId, messageId)
            : routes.thread(account, roomId, thread, messageId),
        )
      }
      style={styles.row}
    >
      <Avatar account={account} id={person.id} name={name} media={person.avatar} size={32} />
      <View style={styles.text}>
        <Text
          style={[fresh ? font.navStrong : font.nav, { color: palette.text }]}
          numberOfLines={2}
        >
          {title}
        </Text>
        <View style={styles.line}>
          {reaction === null ? null : reaction.startsWith('mxc://') ? (
            <ReactionImage account={account} roomId={roomId} url={reaction} mine={false} />
          ) : (
            <Text style={[font.body, styles.reaction, { color: palette.text }]} numberOfLines={1}>
              {reaction}
            </Text>
          )}
          {missedCallOf(entry) ? null : <KindIcon kind={entry.message} color={palette.textMuted} />}
          <Text style={[font.meta, styles.words, { color: palette.textMuted }]} numberOfLines={2}>
            {words}
          </Text>
        </View>
      </View>
      <View style={styles.end}>
        <Text style={[font.meta, { color: fresh ? palette.accentText : palette.textMuted }]}>
          {listTime(entry.timestamp_ms, now)}
        </Text>
        {fresh ? <View style={[styles.dot, { backgroundColor: palette.accent }]} /> : null}
      </View>
    </Touchable>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  text: { flex: 1, gap: 2 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  reaction: { maxWidth: 120 },
  words: { flex: 1, fontSize: 13 },
  end: { alignItems: 'flex-end', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
