// Material's floating toolbar hosts the same accessible, labelled buttons as iOS.
import { HorizontalFloatingToolbar, Host, RNHostView } from '@expo/ui/jetpack-compose';
import type { ReactElement } from 'react';

import { usePalette } from '../theme';

export function CallToolbar({ children }: { children: ReactElement }) {
  const palette = usePalette();

  return (
    <Host matchContents colorScheme={palette.dark ? 'dark' : 'light'} seedColor={palette.accent}>
      <HorizontalFloatingToolbar colors={{ toolbarContainerColor: palette.surface }}>
        <RNHostView matchContents>{children}</RNHostView>
      </HorizontalFloatingToolbar>
    </Host>
  );
}
