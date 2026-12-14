// A header's custom title (a chat's picture and name) on a glass capsule while headers float on
// glass (iOS 26), as the bar's own buttons are; as it is elsewhere. The glass takes the palette's
// appearance, so the title's words stay clear on it whatever the system's.

import { GlassView } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';

import { usePalette } from '../theme';
import { GLASS_HEADERS } from './header';

export function HeaderCapsule({ children }: { children: ReactNode }) {
  const palette = usePalette();

  if (!GLASS_HEADERS) return children;

  return (
    <GlassView
      glassEffectStyle="regular"
      isInteractive
      colorScheme={palette.dark ? 'dark' : 'light'}
      style={styles.capsule}
    >
      {children}
    </GlassView>
  );
}

const styles = StyleSheet.create({
  capsule: { borderRadius: 22, paddingHorizontal: 12, paddingVertical: 6 },
});
