// Direct messages: every direct chat of the account on screen, latest first, whichever space
// the Home tab shows; the header's filter leaves the unread ones. A row swipes to mark it read or
// mute it. Android's floating button opens the create menu.

import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { t } from '../../../i18n';
import { routes } from '../../../routes';
import { shallow, useStore } from '../../../state/react';
import { directChats, lastMessage, wantsAttention } from '../../../state/sections';
import { activeRoomList } from '../../../state/selectors';
import { Button, EmptyState } from '../../../ui/components';
import { CallBar } from '../../../ui/call/CallBar';
import { CreateFab } from '../../../ui/shell/CreateFab';
import type { HeaderFilterProps } from '../../../ui/shell/filter';
import { FilterLine } from '../../../ui/shell/FilterLine';
import { RoomRow } from '../../../ui/shell/RoomRow';
import { SwipeRow } from '../../../ui/shell/SwipeRow';
import { TabHeader } from '../../../ui/shell/TabHeader';
import { useNow } from '../../../ui/shell/useNow';

/** What the header's filter leaves. */
type Shown = 'all' | 'unread';

export default function DirectMessagesScreen() {
  // Only what the list draws: typing, members and the like don't redraw it.
  const account = useStore(activeRoomList, shallow);
  const now = useNow();
  const [shown, setShown] = useState<Shown>('all');
  const all = useMemo(() => (account ? directChats(account, now) : []), [account, now]);
  const chats = shown === 'unread' ? all.filter(wantsAttention) : all;

  const filter: HeaderFilterProps<Shown> = {
    options: [
      { value: 'all', label: t('sidebar.filter_all'), icon: 'chat' },
      { value: 'unread', label: t('sidebar.filter_unread'), icon: 'markUnread' },
    ],
    selected: shown,
    all: 'all',
    onChange: setShown,
  };

  if (!account) return null;
  const id = account.summary.id;

  return (
    <>
      <TabHeader title={t('mobile.tabs.dms')} switcher="accounts" filter={filter} create="chat" />
      {!account.roomsLoaded ? (
        <EmptyState loading title={t('sidebar.syncing')} />
      ) : (
        <FlatList
          testID="direct-chats"
          style={styles.fill}
          contentInsetAdjustmentBehavior="automatic"
          data={chats}
          keyExtractor={(room) => room.room_id}
          ListHeaderComponent={
            <>
              <CallBar />
              <FilterLine filter={filter} />
            </>
          }
          renderItem={({ item }) => (
            <SwipeRow account={id} room={item}>
              <RoomRow
                account={id}
                room={item}
                last={lastMessage(account, item.room_id)}
                now={now}
                detailed
              />
            </SwipeRow>
          )}
          ListEmptyComponent={
            shown === 'unread' ? (
              <EmptyState icon="check" title={t('overview.caught_up')} />
            ) : (
              <View style={styles.empty}>
                <EmptyState
                  icon="chat"
                  title={t('sidebar.empty')}
                  body={t('mobile.shell.dms_empty')}
                />
                <Button
                  title={t('create.chat')}
                  icon="compose"
                  onPress={() => router.push(routes.newChat())}
                  testID="dms-new-chat"
                />
              </View>
            )
          }
        />
      )}
      <CreateFab />
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  empty: { paddingHorizontal: 32, paddingTop: 48, gap: 16 },
});
