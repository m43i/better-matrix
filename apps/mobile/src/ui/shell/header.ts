// How every native stack draws its header. On iOS 26 the bar is clear: its title and buttons
// float on the system's glass over the content, which scrolls under them (lists inset themselves
// with `contentInsetAdjustmentBehavior="automatic"`; anything else takes `useHeaderInset`).
// Elsewhere the bar is the palette's background, as before.

import { type NativeStackNavigationOptions } from 'expo-router';
import { HeaderHeightContext } from 'expo-router/react-navigation';
import { useContext } from 'react';
import { Platform } from 'react-native';

import type { Palette } from '../../theme/palette';
import { glassBars, headerTint } from '../theme';

/** Whether headers float on glass over the content. */
export const GLASS_HEADERS = glassBars(Platform.OS, Platform.Version);

/** The options a stack's headers share; `glass` is whether they float on glass. */
export function headerOptions(
  palette: Palette,
  glass: boolean = GLASS_HEADERS,
): NativeStackNavigationOptions {
  return {
    headerTintColor: headerTint(palette),
    headerTitleStyle: { color: palette.text },
    contentStyle: { backgroundColor: palette.bg },
    headerBackButtonDisplayMode: 'minimal',
    ...(glass
      ? {
          headerTransparent: true,
          headerStyle: { backgroundColor: 'transparent' },
          headerShadowVisible: false,
        }
      : { headerTransparent: false, headerStyle: { backgroundColor: palette.bg } }),
  };
}

/** A header that keeps its own background: for screens whose content can't go under it. */
export function solidHeader(palette: Palette): NativeStackNavigationOptions {
  return {
    headerTransparent: false,
    headerStyle: { backgroundColor: palette.bg },
  };
}

/**
 * How far content that doesn't inset itself (a timeline, a call's stage) starts below the top:
 * the header's height while it floats on glass, else nothing (the bar takes its own room).
 */
export function useHeaderInset(): number {
  // Outside a screen with a header (a test, a headerless screen) there is nothing to clear.
  const height = useContext(HeaderHeightContext) ?? 0;

  return GLASS_HEADERS ? height : 0;
}
