// What the account picker lists and does, whichever platform's menu draws it.

import { t, tp } from '../../i18n';
import { sameJson } from '../../state/json';
import { personName } from '../../state/names';
import { useStore } from '../../state/react';
import { accountChoices, accountName, othersUnread } from '../../state/switcher';

export interface AccountPickerProps {
  /** Another account was picked. */
  onPick: (account: string) => void;
  onAdd: () => void;
}

export interface AccountItem {
  id: string;
  /** Its name, and how much is unread in it: short, so a long Matrix ID keeps its own line. */
  title: string;
  /** Its Matrix ID, when it goes by another name. */
  detail: string | null;
  active: boolean;
}

export function useAccountPicker() {
  const choices = useStore(accountChoices, sameJson);
  const nameFormat = useStore((s) => s.settings.nameFormat);
  const unread = useStore(othersUnread);

  const items: AccountItem[] = choices.map(({ summary, active, unread: count }) => {
    const name = accountName(summary);

    return {
      id: summary.id,
      title: [
        name ? personName(name, nameFormat) : summary.id,
        ...(count > 0 ? [tp('mobile.shell.unread_count', count)] : []),
      ].join(' · '),
      detail: name && summary.id,
      active,
    };
  });

  const current = items.find((item) => item.active);

  return {
    items,
    // The row as a screen reader says it: whose account is on screen, and the dot on its picture.
    label: [
      ...(current ? [current.title, current.detail] : []),
      ...(unread ? [t('mobile.shell.others_unread')] : []),
    ]
      .filter(Boolean)
      .join(', '),
  };
}
