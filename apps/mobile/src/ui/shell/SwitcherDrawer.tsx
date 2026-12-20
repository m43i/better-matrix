// The switcher's drawer exists on Android only (`SwitcherDrawer.android.tsx`); iOS opens the
// switcher as a menu from the title (`TabTitle`).

import type { ReactNode } from 'react';

export function SwitcherDrawer({ children }: { children: ReactNode }) {
  return children;
}
