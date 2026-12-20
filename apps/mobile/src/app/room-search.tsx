// Searching one room's messages, from its details, with the Search tab's field and rows.

import { Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { FlatList } from 'react-native';

import { t } from '../i18n';
import { useStore } from '../state/react';
import { room as roomOf } from '../state/selectors';
import { Divider, EmptyState } from '../ui/components';
import { useRoomName } from '../ui/displayNames';
import { MessageHitRow } from '../ui/shell/MessageHitRow';
import { ShellSearch, type ShellSearchHandle } from '../ui/shell/ShellSearch';
import { useMessageSearch } from '../ui/shell/useMessageSearch';
import { useNow } from '../ui/shell/useNow';

export default function RoomSearchScreen() {
  const { account, roomId } = useLocalSearchParams<{ account: string; roomId: string }>();
  const name = useRoomName(useStore((s) => roomOf(s, account, roomId)));
  const [term, setTerm] = useState('');
  const search = useMessageSearch(account, term, roomId);
  const now = useNow();
  const bar = useRef<ShellSearchHandle>(null);

  return (
    <>
      <Stack.Screen options={{ title: t('mobile.tabs.search') }} />
      <ShellSearch
        ref={bar}
        autoFocus
        placeholder={t('search.placeholder', { account: name })}
        onChange={setTerm}
        onSubmit={setTerm}
      />
      <FlatList
        testID="room-search"
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        data={search.messages}
        keyExtractor={(hit) => hit.event_id}
        ItemSeparatorComponent={() => <Divider inset={16} />}
        ListEmptyComponent={
          term.trim() === '' ? undefined : search.status === 'ready' ? (
            <EmptyState icon="search" title={t('search.nothing')} />
          ) : search.status === 'failed' ? (
            <EmptyState icon="alert" title={t('search.messages_failed')} />
          ) : (
            <EmptyState loading title={t('search.searching')} />
          )
        }
        renderItem={({ item }) => <MessageHitRow account={account} hit={item} now={now} />}
      />
    </>
  );
}
