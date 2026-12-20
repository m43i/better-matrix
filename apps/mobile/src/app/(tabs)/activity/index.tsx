// Activity: what concerns the user across the rooms of the account on screen, in one feed: the
// invitations, then mentions, replies in their threads, reactions to their messages and calls
// they missed, newest first. Looking at it sees what it lists; the header's filter leaves one kind.

import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, StyleSheet } from 'react-native';

import { t } from '../../../i18n';
import { type ActivityFilter, activityItems, shownActivity } from '../../../state/activity';
import { useStore } from '../../../state/react';
import { activeAccount } from '../../../state/selectors';
import type { AccountData } from '../../../state/types';
import { ActivityRow } from '../../../ui/activity/ActivityRow';
import { InvitationRow } from '../../../ui/activity/InvitationRow';
import { useSeen } from '../../../ui/activity/useSeen';
import { CallBar } from '../../../ui/call/CallBar';
import { EmptyState } from '../../../ui/components';
import type { HeaderFilterProps } from '../../../ui/shell/filter';
import { FilterLine } from '../../../ui/shell/FilterLine';
import { TabHeader } from '../../../ui/shell/TabHeader';
import { useNow } from '../../../ui/shell/useNow';
import { useShown } from '../../../ui/useShown';

export default function ActivityScreen() {
  const account = useStore(activeAccount);

  // Another account's feed is another list: nothing of this one's carries over.
  return account ? <Feed key={account.summary.id} account={account} /> : null;
}

function Feed({ account }: { account: AccountData }) {
  const now = useNow();
  const id = account.summary.id;
  // In the tab's address, so Home's Threads tile opens it filtered.
  const { show } = useLocalSearchParams<{ show?: string }>();

  const filter: HeaderFilterProps<ActivityFilter> = {
    options: [
      { value: 'all', label: t('mobile.shell.activity_all'), icon: 'bell' },
      { value: 'mentions', label: t('sidebar.filter_mentions'), icon: 'at' },
      { value: 'threads', label: t('info.threads'), icon: 'thread' },
      { value: 'reactions', label: t('mobile.shell.activity_reactions'), icon: 'smile' },
      { value: 'invitations', label: t('mobile.shell.activity_invitations'), icon: 'mail' },
      { value: 'calls', label: t('mobile.shell.activity_calls'), icon: 'phone' },
    ],
    selected: 'all',
    all: 'all',
    onChange: (value) => router.setParams({ show: value }),
  };

  filter.selected = filter.options.find((option) => option.value === show)?.value ?? 'all';
  const { selected } = filter;
  const entries = useMemo(() => shownActivity(account), [account]);
  const fresh = useSeen(id, entries, selected);
  // The list's, not a row's: an accepted invitation's row is gone before its room opens.
  const shown = useShown();
  const items = useMemo(() => activityItems(account, selected), [account, selected]);

  return (
    <>
      <TabHeader title={t('activity.title')} switcher="accounts" filter={filter} />
      <FlatList
        testID="activity"
        style={styles.fill}
        contentInsetAdjustmentBehavior="automatic"
        data={items}
        keyExtractor={(item) =>
          item.type === 'entry' ? item.entry.event_id : item.invitation.room_id
        }
        ListHeaderComponent={
          <>
            <CallBar />
            <FilterLine filter={filter} />
          </>
        }
        renderItem={({ item }) =>
          item.type === 'entry' ? (
            <ActivityRow
              account={id}
              entry={item.entry}
              fresh={item.entry.unseen || fresh.has(item.entry.event_id)}
              now={now}
            />
          ) : (
            <InvitationRow account={id} invitation={item.invitation} shown={shown} />
          )
        }
        ListEmptyComponent={
          !account.roomsLoaded ? (
            <EmptyState loading title={t('sidebar.syncing')} />
          ) : (
            <EmptyState icon="bell" title={t('activity.empty')} body={t('activity.empty_hint')} />
          )
        }
      />
    </>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
