// A card of the Catch up deck: dragged (or sent by its buttons) to the right it is read, to the
// left it stays unread. Let go before that it goes back. The card under it waits a little smaller.

import * as Haptics from 'expo-haptics';
import { type ReactNode, type Ref, useImperativeHandle } from 'react';
import { StyleSheet, Text, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cubicBezier,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { t } from '../../i18n';
import type { Choice } from '../../state/catchUp';
import { font } from '../../theme/palette';
import { usePalette } from '../theme';

/** How much of the screen's width a drag takes to decide, and how fast a flick is (points/s). */
const FAR = 0.33;

const FLICK = 800;

const EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);

export interface SwipeCardHandle {
  /** Sends the card off as if swiped. */
  send: (choice: Choice) => void;
}

export function SwipeCard({
  ref,
  place,
  onDecide,
  onGone,
  children,
}: {
  ref?: Ref<SwipeCardHandle>;
  /** On top, the one to swipe; waiting under another; or decided, on its way off the screen. */
  place: 'top' | 'under' | 'leaving';
  /** The user let go of it for good: it starts leaving the screen. */
  onDecide: (choice: Choice) => void;
  /** It left the screen. */
  onGone: () => void;
  children: ReactNode;
}) {
  const palette = usePalette();
  const { width } = useWindowDimensions();
  const still = useReducedMotion();
  const x = useSharedValue(0);
  const sent = useSharedValue(false);
  const top = place === 'top';

  const decide = (choice: Choice) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onDecide(choice);
  };

  const send = (choice: Choice, velocity: number) => {
    'worklet';

    if (sent.get()) return;
    sent.set(true);
    scheduleOnRN(decide, choice);
    x.set(
      withSpring(
        (choice === 'read' ? 1 : -1) * width * 1.2,
        { duration: 250, dampingRatio: 1, overshootClamping: true, velocity },
        () => scheduleOnRN(onGone),
      ),
    );
  };

  useImperativeHandle(ref, () => ({ send: (choice) => scheduleOnUI(send, choice, 0) }));

  const pan = Gesture.Pan()
    .enabled(top)
    // Up and down scrolls the card's messages.
    .activeOffsetX([-16, 16])
    .failOffsetY([-12, 12])
    .onUpdate((event) => {
      if (!sent.get()) x.set(event.translationX);
    })
    .onEnd((event, success) => {
      // Interrupted (a call, the system's own gesture): nothing was decided.
      if (!success) return;

      const { translationX: moved, velocityX: velocity } = event;
      const flicked = Math.abs(velocity) > FLICK && velocity * moved > 0;

      if (flicked || Math.abs(moved) > width * FAR) send(moved > 0 ? 'read' : 'keep', velocity);
    })
    .onFinalize((event) => {
      // A scroll up or down never moved it: nothing to take back.
      if (!sent.get() && x.get() !== 0)
        x.set(withSpring(0, { duration: 400, dampingRatio: 0.8, velocity: event.velocityX }));
    });

  const dragged = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() },
      { rotate: still ? '0deg' : `${(x.get() / width) * 6}deg` },
    ],
  }));

  return (
    <Animated.View
      pointerEvents={top ? 'auto' : 'none'}
      accessibilityElementsHidden={!top}
      importantForAccessibility={top ? 'auto' : 'no-hide-descendants'}
      style={[
        StyleSheet.absoluteFill,
        {
          transform: [{ scale: place === 'under' ? 0.95 : 1 }],
          transitionProperty: 'transform',
          transitionDuration: still ? 0 : 200,
          transitionTimingFunction: EASE_OUT,
        },
      ]}
    >
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[
            styles.card,
            { backgroundColor: palette.surface, borderColor: palette.divider },
            dragged,
          ]}
        >
          {children}
          <Stamp choice="read" x={x} width={width} />
          <Stamp choice="keep" x={x} width={width} />
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

/** What letting go would do, appearing as the card is dragged that way. */
function Stamp({ choice, x, width }: { choice: Choice; x: SharedValue<number>; width: number }) {
  const palette = usePalette();
  const read = choice === 'read';

  const shown = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, ((read ? 1 : -1) * x.get()) / (width * FAR))),
  }));

  return (
    <Animated.View
      pointerEvents="none"
      // The buttons say the same to a screen reader.
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.stamp,
        read ? styles.left : styles.right,
        { backgroundColor: read ? palette.accentFill : palette.text },
        shown,
      ]}
    >
      <Text style={[font.navStrong, { color: read ? palette.onAccent : palette.bg }]}>
        {read ? t('mobile.shell.swipe_read') : t('mobile.shell.catch_up_keep')}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: 20,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  stamp: {
    position: 'absolute',
    top: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderCurve: 'continuous',
  },
  left: { left: 16 },
  right: { right: 16 },
});
