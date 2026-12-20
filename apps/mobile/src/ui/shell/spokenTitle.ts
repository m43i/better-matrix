// A tab's title as a screen reader says it: what shows, whose it is, and the dot beside it.

import { t } from '../../i18n';

export function spokenTitle(title: string, account: string, unread: boolean): string {
  return [title, account, ...(unread ? [t('mobile.shell.elsewhere_unread')] : [])].join(', ');
}
