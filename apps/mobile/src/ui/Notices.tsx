// Notices: one message at a time over the top of the screen, gone after a few seconds or a tap.
// iOS presents modals and form sheets in windows of their own above the root view, so there the
// notice sits in a full-window overlay, there only while it shows. Android's sheets and native-stack
// modals are views under the root's later children, so the notice stays above them as it is; a
// React Native `Modal` is a window of its own, which shows the notice itself (`ModalNotices`).

import { type ReactNode, useEffect } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';

import { t } from '../i18n';
import { dismissNotice } from '../state/actions/core';
import type { Notice as NoticeData } from '../state/types';
import { useAppStore, useStore } from '../state/react';
import { font } from '../theme/palette';
import { announce } from './a11y';
import { usePalette } from './theme';

const SHOWN_MS = 5000;

export function Notices() {
  const store = useAppStore();
  const notice = useStore((s) => s.notices[0]);
  // Said and timed here alone, however many windows show the notice (`ModalNotices`).
  useEffect(() => {
    if (!notice) return;
    announce(notice.message);
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Android lets people ask for more time to read what goes by itself.
    void AccessibilityInfo.getRecommendedTimeoutMillis(SHOWN_MS)
      .catch(() => SHOWN_MS)
      .then((shownFor) => {
        if (live) timer = setTimeout(() => dismissNotice(store, notice.id), shownFor);
      });

    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [store, notice]);

  return <ShownNotice />;
}

function ShownNotice() {
  const notice = useStore((s) => s.notices[0]);

  return notice ? (
    <Above>
      <Notice key={notice.id} notice={notice} />
    </Above>
  ) : null;
}

/**
 * The notice inside a React Native `Modal`: on Android the modal is a window of its own, over
 * the root's notice, so it shows the notice too. On iOS the root's overlay is already above it.
 */
export function ModalNotices() {
  return Platform.OS === 'android' ? <ShownNotice /> : null;
}

/**
 * Over everything: the window's overlay on iOS; on Android, the root's last child is enough. The
 * overlay isn't modal to VoiceOver, which would otherwise leave the screen under it out.
 */
function Above({ children }: { children: ReactNode }) {
  return Platform.OS === 'ios' ? (
    <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>
      {children}
    </FullWindowOverlay>
  ) : (
    children
  );
}

function Notice({ notice }: { notice: NoticeData }) {
  const store = useAppStore();
  const palette = usePalette();
  const insets = useSafeAreaInsets();

  return (
    <Animated.View
      entering={FadeInUp}
      exiting={FadeOutUp}
      style={[styles.wrap, { top: insets.top + 8 }]}
      pointerEvents="box-none"
    >
      <Pressable
        accessibilityRole="alert"
        accessibilityHint={t('mobile.a11y.dismiss')}
        onPress={() => dismissNotice(store, notice.id)}
        style={[styles.notice, { backgroundColor: palette.dark ? palette.surface : '#262626' }]}
      >
        <Text style={[font.body, { color: '#f5f5f5' }]}>{notice.message}</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, zIndex: 100 },
  notice: {
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
});
