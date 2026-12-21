import type { AccountId } from '@better-matrix/matrix-native/types';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { tp } from '../../i18n';
import { routes } from '../../routes';
import { kindOf } from '../../state/kinds';
import { previewLine } from '../../state/lists';
import type { UnreadThreads } from '../../state/unreadThreads';
import { font } from '../../theme/palette';
import { Touchable } from '../components';
import { usePersonName } from '../displayNames';
import { Icon } from '../icons';
import { KindIcon } from '../KindIcon';
import { usePalette } from '../theme';

export function UnreadThread({
  account,
  roomId,
  unread,
  inset,
}: {
  account: AccountId;
  roomId: string;
  unread: UnreadThreads;
  inset: number;
}) {
  const palette = usePalette();
  const sender = usePersonName(unread.preview.sender_name);
  const title = tp('thread.unread', unread.count);
  const preview = previewLine(unread.preview, sender);

  return (
    <View
      style={{
        paddingTop: inset,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderColor: palette.divider,
      }}
    >
      <Touchable
        testID={`unread-thread-${unread.root}`}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${preview}`}
        onPress={() => router.push(routes.thread(account, roomId, unread.root))}
        style={styles.row}
      >
        <Icon name="threadFilled" size={20} color={palette.accent} />
        <View style={styles.summary}>
          <Text style={[font.section, { color: palette.accentText }]}>{title}</Text>
          <View style={styles.preview}>
            <KindIcon kind={kindOf(unread.preview.content)} color={palette.text} />
            <Text style={[font.meta, styles.words, { color: palette.text }]} numberOfLines={1}>
              {preview}
            </Text>
          </View>
        </View>
        <Icon name="chevronRight" size={16} color={palette.textMuted} />
      </Touchable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 12,
  },
  summary: { flex: 1, gap: 2 },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  words: { flex: 1 },
});
