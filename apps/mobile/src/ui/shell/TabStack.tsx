// The native stack inside each tab: what gives a tab its own header (title, header buttons,
// search) under the native tab bar. Styled as the root stack is.

import { Stack } from 'expo-router';

import { usePalette } from '../theme';
import { headerOptions } from './header';

export function TabStack() {
  const palette = usePalette();

  return <Stack screenOptions={{ ...headerOptions(palette), headerShadowVisible: false }} />;
}
