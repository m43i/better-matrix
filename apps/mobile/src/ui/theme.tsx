// The palette for this device's appearance: the setting, or the system's when it follows it.
// Worked out once at the root (`PaletteProvider`) and handed down: views ask for it everywhere
// (every row, avatar and pill), and one subscription serves them all.

import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { Platform, useColorScheme } from 'react-native';

import { dark, light, type Palette } from '../theme/palette';
import { useStore } from '../state/react';
import type { Settings } from '../state/settings';

const PaletteContext = createContext<Palette | null>(null);

/** Whether the system sets bars and sheets on glass: iOS 26 and later. */
export function glassBars(os: string, version: string | number): boolean {
  return os === 'ios' && parseInt(String(version), 10) >= 26;
}

/**
 * Whether the system draws a sheet's background: iOS 26's sheets are glass, which shows only
 * through clear content (the sheet routes' `contentStyle`, `app/_layout.tsx`). The glass follows
 * the system's appearance, so the palette's words are clear on it only while the app follows it
 * too; otherwise sheets keep the palette's background.
 */
export function glassSheets(
  os: string,
  version: string | number,
  appearance: Settings['appearance'],
): boolean {
  return glassBars(os, version) && appearance === 'system';
}

const GLASS = {
  dark: { ...dark, sheet: 'transparent' },
  light: { ...light, sheet: 'transparent' },
} satisfies Record<string, Palette>;

/** Follows the appearance setting and the system's scheme for every view under it. */
export function PaletteProvider({ children }: { children: ReactNode }) {
  const appearance = useStore((s) => s.settings.appearance);
  const system = useColorScheme();
  const isDark = appearance === 'system' ? system !== 'light' : appearance === 'dark';
  const glass = glassSheets(Platform.OS, Platform.Version, appearance);
  const palette = glass ? (isDark ? GLASS.dark : GLASS.light) : isDark ? dark : light;

  return <PaletteContext.Provider value={palette}>{children}</PaletteContext.Provider>;
}

export function usePalette(): Palette {
  const palette = useContext(PaletteContext);

  if (!palette) throw new Error('usePalette needs a PaletteProvider');

  return palette;
}

/**
 * Inside a chat bubble: muted words (a quote, a notice) take the shade that stays clear on the
 * bubble.
 */
export function InBubble({ children }: { children: ReactNode }) {
  const palette = usePalette();
  const inside = useMemo(() => ({ ...palette, textMuted: palette.bubbleMeta }), [palette]);

  return <PaletteContext.Provider value={inside}>{children}</PaletteContext.Provider>;
}

/**
 * The colour of a header's buttons and back arrow: the text colour on both platforms. Material
 * draws its navigation arrow and actions so, and iOS 26 sets header buttons on glass, where an
 * accent-tinted glyph reads as a stray blue icon.
 */
export function headerTint(palette: Palette): string {
  return palette.text;
}
