// The cards at the top of Home, two by two: the account's own places that are no conversation, catching up (and
// on how many conversations), the threads it takes part in (and how many new replies), its drafts
// (and how many) and the messages it saved. Icon, name and badge are a room row's (`RoomRow`).
// They belong to the account, so every scope shows them.

import type { AccountId } from '@better-matrix/matrix-native/types';
import { type Href, router } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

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

function Place({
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
  /** A quieter accent badge for drafts. */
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
      style={{ ...styles.place, backgroundColor: palette.surface }}
    >
      <Icon name={icon} size={18} color={palette.textMuted} />
      <Text
        style={[waiting > 0 ? font.navStrong : font.nav, styles.title, { color: palette.text }]}
        numberOfLines={1}
      >
        {title}
      </Text>
      <Badge
        count={count}
        mention={waiting > 0}
        label={kept > 0 ? t('drafts.count', { count }) : undefined}
      />
    </Touchable>
  );
}

export function HomePlaces({ account }: { account: AccountId }) {
  const store = useAppStore();
  const rooms = useStore((s) => accountOf(s, account)?.rooms);
  const unread = useMemo(() => unreadOf(rooms ?? []).length, [rooms]);

  const drafts = useStore((s) => {
    const data = accountOf(s, account);

    return data ? listedDrafts(data, s.focusedTimeline).length : 0;
  });

  const threads = useStore((s) => {
    const data = accountOf(s, account);

    return data ? unseenThreads(data) : 0;
  });

  useEffect(() => listDrafts(store, account), [store, account]);

  return (
    <View style={styles.places}>
      <Place
        testID="home-catch-up"
        icon="cards"
        title={t('mobile.shell.catch_up')}
        waiting={unread}
        href={routes.catchUp(account)}
      />
      <Place
        testID="home-threads"
        icon="thread"
        title={t('info.threads')}
        waiting={threads}
        href={routes.activity('threads')}
      />
      <Place
        testID="home-drafts"
        icon="pencil"
        title={t('drafts.title')}
        kept={drafts}
        href={routes.drafts(account)}
      />
      <Place
        testID="home-saved"
        icon="bookmark"
        title={t('mobile.shell.saved')}
        href={routes.saved(account)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  places: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 4,
  },
  // Two fill a line: half of it each, less the gap.
  place: {
    flexBasis: '45%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  title: { flex: 1 },
});
