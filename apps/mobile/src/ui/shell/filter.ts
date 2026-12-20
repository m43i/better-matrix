// A tab's filter: one choice of what its list shows, made in the menu of the header's filter
// button (a tab has no row of filters above its list). `FilterLine` says which one is on.

import type { IconName } from '../icons';

export interface HeaderFilterProps<T extends string> {
  options: ReadonlyArray<{ value: T; label: string; icon: IconName }>;
  selected: T;
  /** The choice that filters nothing: with any other the button is tinted. */
  all: T;
  onChange: (value: T) => void;
}

/** What the list shows now, in the filter's words. */
export function filterLabel<T extends string>(filter: HeaderFilterProps<T>): string {
  return filter.options.find((option) => option.value === filter.selected)?.label ?? '';
}
