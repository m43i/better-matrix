// The tiles at the top of Home: the account's own places that are no conversation, the threads
// it takes part in (and how many new replies), its drafts (and how many) and the messages it saved.
// They belong to the account, so every scope shows them.

import type { AccountId } from '@better-matrix/matrix-native/types';
import { type Href, router } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { t } from '../../i18n';
import { routes } from '../../routes';
import { listDrafts } from '../../state/actions/drafts';
import { unseenThreads } from '../../state/activity';
import { listedDrafts } from '../../state/drafts';
import { useAppStore, useStore } from '../../state/react';
import { account as accountOf } from '../../state/selectors';
import { font } from '../../theme/palette';
import { Touchable } from '../components';
import { Icon, type IconName } from '../icons';
import { usePalette } from '../theme';

export function HomeTiles({ account }: { account: AccountId }) {
  const store = useAppStore();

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
    <View style={styles.tiles}>
      <Tile
        id="threads"
        icon="thread"
        title={t('info.threads')}
        count={threads}
        href={routes.activity('threads')}
      />
      <Tile
        id="drafts"
        icon="pencil"
        title={t('drafts.title')}
        count={drafts}
        href={routes.drafts(account)}
      />
      <Tile
        id="saved"
        icon="bookmark"
        title={t('mobile.shell.saved')}
        href={routes.saved(account)}
      />
    </View>
  );
}

function Tile({
  id,
  icon,
  title,
  count = 0,
  href,
}: {
  id: string;
  icon: IconName;
  title: string;
  count?: number;
  href: Href;
}) {
  const palette = usePalette();

  return (
    <Touchable
      testID={`home-${id}`}
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `${title}, ${count}` : title}
      onPress={() => router.push(href)}
      style={{ ...styles.tile, backgroundColor: palette.surface, borderColor: palette.divider }}
    >
      <Icon name={icon} size={20} color={palette.accent} />
      <View style={styles.line}>
        <Text style={[font.navStrong, styles.title, { color: palette.text }]} numberOfLines={1}>
          {title}
        </Text>
        {count > 0 ? <Text style={[font.meta, { color: palette.textMuted }]}>{count}</Text> : null}
      </View>
    </Touchable>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 },
  tile: {
    flex: 1,
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { flex: 1 },
});
