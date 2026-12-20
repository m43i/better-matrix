// Home's title as a screen reader says it: what shows, and the dot beside it.

import { t } from '../../i18n';

export function spokenTitle(title: string, unread: boolean): string {
  return unread ? `${title}, ${t('mobile.shell.elsewhere_unread')}` : title;
}
