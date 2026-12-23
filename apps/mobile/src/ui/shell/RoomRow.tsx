// One conversation in a list. Compact, as the desktop's sidebar draws it: `#` for a room (in both
// forms, whatever picture the room has), the other person's picture for a direct chat or a note
// for the note to self, the name (bold while it wants attention, dimmed when muted), the
// notification mode's icon and a badge for mentions. The detailed form (Home's Unread section, the
// DMs, Rooms and Search tabs) adds the latest message, once known, and its time. Tapping opens
// it; a long press opens its menu.

import type { AccountId, Message, RoomSummary } from '@better-matrix/matrix-native/types';
import { usePersonName, useRoomName } from '../displayNames';
import { router } from 'expo-router';
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { t } from '../../i18n';
import { routes } from '../../routes';
import { kindOf } from '../../state/kinds';
import { listTime, messageText, previewLine } from '../../state/lists';
import { avatarId, directPartner } from '../../state/selectors';
import { wantsAttention } from '../../state/sections';
import { roomStates } from '../../state/spoken';
import { font } from '../../theme/palette';
import { Avatar } from '../Avatar';
import { Badge, Touchable } from '../components';
import { Icon } from '../icons';
import { KindIcon } from '../KindIcon';
import { usePresence } from '../people/usePresence';
import { usePalette } from '../theme';
import { SearchHighlight } from './SearchHighlight';

/** The leading picture of a compact row, as large as a line of text (the desktop's 18). */
const COMPACT_AVATAR = 22;

/** The leading picture of a detailed row. */
const DETAILED_AVATAR = 32;

export const RoomRow = memo(function RoomRow({
  account,
  room,
  last,
  now,
  detailed = false,
  previewAt,
  query,
  space,
  section,
  onPress,
}: {
  account: AccountId;
  room: RoomSummary;
  /** The room's newest message, for the detailed form's preview line. */
  last: Message | undefined;
  /** When the list was drawn, for the time. */
  now: number;
  /** Show the latest message and its time under the name. */
  detailed?: boolean;
  /** The latest known activity when the message preview is still loading. */
  previewAt?: number;
  query?: string;
  /** The space a room on Home comes from, when the user added it there: a tag after its name. */
  space?: string;
  /** The section of the user's this row stands in: the room can have a row in several. */
  section?: string;
  /** Instead of opening the room (the search screen closes itself first). */
  onPress?: () => void;
}) {
  const palette = usePalette();
  const attention = wantsAttention(room);
  const muted = room.notifications === 'Mute';
  const direct = room.kind === 'Direct';
  const badge = room.mentions > 0 ? room.mentions : direct && attention ? room.unread : 0;
  const nameColor = muted && !attention ? palette.textMuted : palette.text;
  const displayName = useRoomName(room);
  const sender = usePersonName(last?.sender_name ?? '');
  const title = room.note_to_self ? t('note_to_self.name') : displayName;
  const partner = directPartner(room);
  const { presence, status, emoji } = usePresence(account, partner);
  const time = previewAt || last?.timestamp_ms;

  const preview =
    detailed && last
      ? partner === last.sender_id
        ? messageText(last, sender)
        : previewLine(last, sender)
      : null;

  const notificationIcons = (
    <>
      {room.notifications === 'MentionsOnly' ? (
        <Icon name="at" size={14} color={palette.textMuted} />
      ) : null}
      {muted ? <Icon name="bellOff" size={14} color={palette.textMuted} /> : null}
    </>
  );

  const label = (
    <Text
      style={[
        attention ? font.navStrong : font.nav,
        space || emoji ? styles.shrink : styles.name,
        { color: nameColor },
      ]}
      numberOfLines={1}
    >
      {query ? <SearchHighlight text={title} query={query} /> : title}
    </Text>
  );

  // The name gives way first, so the tag stays readable beside it.
  const name =
    space || emoji ? (
      <View style={styles.named}>
        {label}
        {emoji ? <Text style={font.nav}>{emoji}</Text> : null}
        {space ? (
          <View
            testID={`room-space-${room.room_id}`}
            style={[styles.tag, { backgroundColor: palette.hover }]}
          >
            <Text style={[font.meta, { color: palette.textMuted }]} numberOfLines={1}>
              {space}
            </Text>
          </View>
        ) : null}
      </View>
    ) : (
      label
    );

  return (
    <Touchable
      testID={section ? `room-${section}-${room.room_id}` : `room-${room.room_id}`}
      accessibilityRole="button"
      accessibilityLabel={[
        title,
        ...(space ? [space] : []),
        ...(status ? [status] : []),
        ...roomStates(room),
        ...(preview ? [preview] : []),
        ...(detailed && time !== undefined ? [listTime(time, now)] : []),
      ].join(', ')}
      onPress={onPress ?? (() => router.push(routes.room(account, room.room_id)))}
      onLongPress={() => router.push(routes.roomMenu(account, room.room_id, section))}
      delayLongPress={350}
      style={detailed ? styles.detailed : styles.compact}
    >
      {detailed ? (
        <>
          {room.note_to_self || !direct ? (
            <View style={[styles.detailedMark, { backgroundColor: palette.bubbleOwn }]}>
              {room.note_to_self ? (
                <Icon name="note" size={18} color={palette.accent} />
              ) : (
                <Text style={[styles.hash, { color: palette.accentText }]}>#</Text>
              )}
            </View>
          ) : (
            <Avatar
              account={account}
              id={avatarId(room)}
              name={title}
              media={room.avatar}
              presence={presence}
              size={DETAILED_AVATAR}
            />
          )}
          <View style={styles.text}>
            <View style={styles.line}>
              {name}
              {notificationIcons}
              {time === undefined ? null : (
                <Text
                  style={[font.meta, { color: attention ? palette.accentText : palette.textMuted }]}
                >
                  {listTime(time, now)}
                </Text>
              )}
            </View>
            {/* No second line until the room's newest message is known: the name centres. */}
            {preview || badge > 0 ? (
              <View style={styles.line}>
                {preview && last ? (
                  <KindIcon
                    kind={kindOf(last.content)}
                    color={attention ? palette.text : palette.textMuted}
                  />
                ) : null}
                <Text
                  style={[
                    font.meta,
                    styles.preview,
                    { color: attention ? palette.text : palette.textMuted },
                  ]}
                  numberOfLines={1}
                >
                  {preview ?? ''}
                </Text>
                <Badge count={badge} mention={room.mentions > 0} />
              </View>
            ) : null}
          </View>
        </>
      ) : (
        <>
          <View style={styles.leading}>
            {room.note_to_self ? (
              <Icon name="note" size={18} color={palette.textMuted} />
            ) : direct ? (
              <Avatar
                account={account}
                id={avatarId(room)}
                name={displayName}
                media={room.avatar}
                presence={presence}
                size={COMPACT_AVATAR}
              />
            ) : (
              <Text
                style={[
                  font.nav,
                  styles.hash,
                  { color: nameColor === palette.text ? palette.textMuted : nameColor },
                ]}
              >
                #
              </Text>
            )}
          </View>
          {name}
          {notificationIcons}
          <Badge count={badge} mention={room.mentions > 0} />
        </>
      )}
    </Touchable>
  );
});

const styles = StyleSheet.create({
  compact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 9,
    minHeight: 42,
  },
  leading: { width: COMPACT_AVATAR, alignItems: 'center' },
  hash: { fontSize: 18, lineHeight: 22 },
  detailed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
    minHeight: 52,
  },
  detailedMark: {
    width: DETAILED_AVATAR,
    height: DETAILED_AVATAR,
    borderRadius: 8,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, gap: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flex: 1 },
  named: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  shrink: { flexShrink: 1 },
  tag: { flexShrink: 0, maxWidth: 120, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4 },
  preview: { flex: 1, fontSize: 13 },
});
