// The header's filter button is drawn here on Android only (`HeaderFilter.android.tsx`): on iOS
// it is one of the header's own toolbar menus (`TabHeader`).

import type { ReactNode } from 'react';

import type { HeaderFilterProps } from './filter';

export const HeaderFilter: <T extends string>(props: {
  filter: HeaderFilterProps<T>;
}) => ReactNode = () => null;
