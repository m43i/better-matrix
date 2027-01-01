// A single glass surface behind the call buttons. Android uses its Material floating toolbar.
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactElement } from 'react';
import { Platform, View } from 'react-native';

import { useReduceTransparency } from '../a11y';
import { usePalette } from '../theme';

const glass = Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

export function CallToolbar({ children }: { children: ReactElement }) {
  const palette = usePalette();
  const solid = useReduceTransparency();
  const style = { borderRadius: 36, padding: 6 };

  if (!glass || solid)
    return <View style={[style, { backgroundColor: palette.surface }]}>{children}</View>;

  return (
    <GlassView isInteractive colorScheme={palette.dark ? 'dark' : 'light'} style={style}>
      {children}
    </GlassView>
  );
}
