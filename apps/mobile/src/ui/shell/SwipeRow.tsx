// A conversation's row that swipes: to the right marks it read (or unread), to the left mutes it
// (or lets it notify again). Letting go past the panel does it and the row goes back. The same
// choices are in the room's sheet, behind a long press.

import type { AccountId, RoomSummary } from '@better-matrix/matrix-native/types';
import * as Haptics from 'expo-haptics';
import { type ReactNode, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import ReanimatedSwipeable, {
  SwipeDirection,
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';

import { t } from '../../i18n';
import { toggleMuted, toggleRead } from '../../state/actions/shell';
import { useAppStore } from '../../state/react';
import { hasNew } from '../../state/sections';
import { font } from '../../theme/palette';
import { Icon, type IconName } from '../icons';
import { usePalette } from '../theme';

/** How wide the panel behind a row is, and so how far a swipe goes. */
const PANEL = 104;

export function SwipeRow({
  account,
  room,
  children,
}: {
  account: AccountId;
  room: RoomSummary;
  children: ReactNode;
}) {
  const store = useAppStore();
  const palette = usePalette();
  const swipeable = useRef<SwipeableMethods>(null);
  const unread = hasNew(room);
  const muted = room.notifications === 'Mute';

  return (
    <ReanimatedSwipeable
      ref={swipeable}
      friction={1.5}
      overshootLeft={false}
      overshootRight={false}
      leftThreshold={PANEL * 0.7}
      rightThreshold={PANEL * 0.7}
      dragOffsetFromLeft={16}
      dragOffsetFromRight={-16}
      containerStyle={{ backgroundColor: palette.bg }}
      childrenContainerStyle={{ backgroundColor: palette.bg }}
      renderLeftActions={() => (
        <Panel
          icon={unread ? 'markRead' : 'markUnread'}
          label={unread ? t('mobile.shell.swipe_read') : t('mobile.shell.swipe_unread')}
          background={palette.accentFill}
          color={palette.onAccent}
        />
      )}
      renderRightActions={() => (
        <Panel
          icon={muted ? 'bell' : 'bellOff'}
          label={muted ? t('mobile.shell.swipe_unmute') : t('notify.mute')}
          background={palette.surface}
          color={palette.text}
        />
      )}
      onSwipeableWillOpen={(direction) => {
        void Haptics.selectionAsync();
        swipeable.current?.close();

        // The direction is the way the row moved.
        if (direction === SwipeDirection.RIGHT) toggleRead(store, account, room.room_id);
        else toggleMuted(store, account, room.room_id);
      }}
    >
      {children}
    </ReanimatedSwipeable>
  );
}

function Panel({
  icon,
  label,
  background,
  color,
}: {
  icon: IconName;
  label: string;
  background: string;
  color: string;
}) {
  return (
    // Behind the row until it is swiped: the long-press sheet says the same to a screen reader.
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.panel, { backgroundColor: background }]}
    >
      <Icon name={icon} size={22} color={color} />
      <Text style={[font.badge, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { width: PANEL, alignItems: 'center', justifyContent: 'center', gap: 2 },
});
