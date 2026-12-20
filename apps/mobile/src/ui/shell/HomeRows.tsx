// The rows at the top of Home: the account's own places that are no conversation, catching up (and
// on how many conversations), the threads it takes part in (and how many new replies), its drafts
// (and how many) and the messages it saved. Drawn as the rooms under them (`RoomRow`).
// They belong to the account, so every scope shows them.

import type { AccountId } from '@better-matrix/matrix-native/types';
import { type Href, router } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { Text } from 'react-native';

import { t } from '../../i18n';
import { routes } from '../../routes';
import { listDrafts } from '../../state/actions/drafts';
import { unseenThreads } from '../../state/activity';
import { listedDrafts } from '../../state/drafts';
import { useAppStore, useStore } from '../../state/react';
import { unreadOf } from '../../state/sections';
import { account as accountOf } from '../../state/selectors';
import { font } from '../../theme/palette';
import { Badge, Touchable } from '../components';
import { Icon, type IconName } from '../icons';
import { usePalette } from '../theme';
import { CompactLeading, compactRow } from './RoomRow';

function HomeRow({
  testID,
  icon,
  title,
  waiting = 0,
  kept = 0,
  href,
}: {
  testID: string;
  icon: IconName;
  title: string;
  /** How much asks for the user's attention there: a badge and a bold title, as a room's. */
  waiting?: number;
  /** How much merely lies there. */
  kept?: number;
  href: Href;
}) {
  const palette = usePalette();
  const count = waiting || kept;

  return (
    <Touchable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `${title}, ${count}` : title}
      onPress={() => router.push(href)}
      style={compactRow}
    >
      <CompactLeading>
        <Icon name={icon} size={18} color={palette.textMuted} />
      </CompactLeading>
      <Text
        style={[waiting > 0 ? font.navStrong : font.nav, { flex: 1, color: palette.text }]}
        numberOfLines={1}
      >
        {title}
      </Text>
      {kept > 0 ? <Text style={[font.meta, { color: palette.textMuted }]}>{kept}</Text> : null}
      <Badge count={waiting} mention />
    </Touchable>
  );
}

export function HomeRows({ account }: { account: AccountId }) {
  const store = useAppStore();
  const rooms = useStore((s) => accountOf(s, account)?.rooms);
  const unread = useMemo(() => unreadOf(rooms ?? []).length, [rooms]);

  const drafts = useStore((s) => {
    const data = accountOf(s, account);

    return data ? listedDrafts(data).length : 0;
  });

  const threads = useStore((s) => {
    const data = accountOf(s, account);

    return data ? unseenThreads(data) : 0;
  });

  useEffect(() => listDrafts(store, account), [store, account]);

  return (
    <>
      <HomeRow
        testID="home-catch-up"
        icon="cards"
        title={t('mobile.shell.catch_up')}
        waiting={unread}
        href={routes.catchUp(account)}
      />
      <HomeRow
        testID="home-threads"
        icon="thread"
        title={t('info.threads')}
        waiting={threads}
        href={routes.activity('threads')}
      />
      <HomeRow
        testID="home-drafts"
        icon="pencil"
        title={t('drafts.title')}
        kept={drafts}
        href={routes.drafts(account)}
      />
      <HomeRow
        testID="home-saved"
        icon="bookmark"
        title={t('mobile.shell.saved')}
        href={routes.saved(account)}
      />
    </>
  );
}
