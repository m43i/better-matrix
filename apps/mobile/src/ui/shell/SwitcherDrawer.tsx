// The switcher's drawer exists on Android only (`SwitcherDrawer.android.tsx`); iOS opens the
// switcher as a menu from Home's title (`TabTitle`).

import type { ReactNode } from 'react';

export function SwitcherDrawer({ children }: { children: ReactNode }) {
  return children;
}
