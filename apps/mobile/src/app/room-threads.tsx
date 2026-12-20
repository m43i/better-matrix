// A room's threads, from its details, the one answered last first.

import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { FlatList } from 'react-native';

import { t } from '../i18n';
import { routes } from '../routes';
import { listThreads } from '../state/actions/people';
import { useAppStore, useStore } from '../state/react';
import { shownThreads } from '../state/selectors';
import { Divider, EmptyState } from '../ui/components';
import { ThreadRow } from '../ui/people/details';

export default function RoomThreadsScreen() {
  const { account, roomId } = useLocalSearchParams<{ account: string; roomId: string }>();
  const store = useAppStore();
  const router = useRouter();
  // Threads people the user ignores started stay out of the list (ADR 0011).
  const threads = useStore((s) => shownThreads(s, account, roomId));
  useEffect(() => listThreads(store, account, roomId), [store, account, roomId]);

  return (
    <>
      <Stack.Screen options={{ title: t('info.threads') }} />
      <FlatList
        testID="room-threads"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingVertical: 8 }}
        data={threads ?? []}
        keyExtractor={(thread) => thread.root}
        ItemSeparatorComponent={() => <Divider inset={16} />}
        ListEmptyComponent={
          threads === undefined ? (
            <EmptyState loading title={t('info.loading')} />
          ) : (
            <EmptyState icon="thread" title={t('info.no_threads')} />
          )
        }
        renderItem={({ item }) => (
          <ThreadRow
            thread={item}
            onPress={() => router.push(routes.thread(account, roomId, item.root))}
          />
        )}
      />
    </>
  );
}
