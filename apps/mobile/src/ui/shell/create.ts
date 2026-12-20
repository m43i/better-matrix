// The create menu's items as every form of it draws them (iOS's header menu, Android's floating
// button): each choice's icon, label and the screen it opens.

import type { Href } from 'expo-router';

import type { Key } from '../../i18n';
import { routes } from '../../routes';
import type { CreateChoice } from '../../state/create';
import type { AccountData } from '../../state/types';
import type { IconName } from '../icons';

export const CREATE_ITEMS: Record<CreateChoice, { icon: IconName; label: Key }> = {
  chat: { icon: 'compose', label: 'create.chat' },
  room: { icon: 'hash', label: 'create.room' },
  space: { icon: 'space', label: 'create.space' },
  section: { icon: 'bullets', label: 'sections.new' },
};

/** The screen `choice` opens, for `account` in its scope (a room is made in the space shown). */
export function createHref(
  choice: CreateChoice,
  account: Pick<AccountData, 'summary' | 'scope'>,
): Href {
  switch (choice) {
    case 'chat':
      return routes.newChat();
    case 'room':
      return routes.newRoom(account.scope === 'home' ? undefined : account.scope.space);
    case 'space':
      return routes.newSpace();
    case 'section':
      return routes.sectionMenu(account.summary.id);
  }
}
