import type { AccountId, RoomMember } from '@better-matrix/matrix-native/types';

import { t } from '../../i18n';
import { leadingEmoji } from '../../state/emojiOnly';
import { useStore } from '../../state/react';
import { personPresence } from '../../state/selectors';

const labels = {
  Online: 'presence.online',
  Away: 'presence.away',
  Offline: 'presence.offline',
} as const;

/** The same report as a dot, a short mark and the words a screen reader or profile shows. */
export function usePresence(account: AccountId, userId: string | undefined, member?: RoomMember) {
  const shown = useStore((s) => personPresence(s, account, userId, member));
  const presence = shown?.presence;
  const message = shown?.status_message;
  const label = presence && presence !== 'Unknown' ? t(labels[presence]) : null;

  return {
    presence,
    emoji: leadingEmoji(message ?? ''),
    status: label && message ? t('presence.with_message', { presence: label, message }) : label,
  };
}
