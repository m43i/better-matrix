// The files shared in a room, from its details, newest first. A picture or video opens its
// preview, anything else the system's share sheet.

import type { SharedFile } from '@better-matrix/matrix-native/types';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
import { FlatList } from 'react-native';

import { t } from '../i18n';
import { routes } from '../routes';
import { fileForSharing, listFiles } from '../state/actions/people';
import { fileOpens } from '../state/people';
import { useAppStore, useStore } from '../state/react';
import { shownFiles } from '../state/selectors';
import { Divider, EmptyState } from '../ui/components';
import { FileRow } from '../ui/people/details';

export default function RoomFilesScreen() {
  const { account, roomId } = useLocalSearchParams<{ account: string; roomId: string }>();
  const store = useAppStore();
  const router = useRouter();
  // What people the user ignores shared stays out of the list (ADR 0011).
  const files = useStore((s) => shownFiles(s, account, roomId));
  const [sharing, setSharing] = useState<string | null>(null);
  useEffect(() => listFiles(store, account, roomId), [store, account, roomId]);

  const openFile = (file: SharedFile) => {
    if (fileOpens(file.attachment.kind) === 'preview') {
      router.push(routes.preview(account, roomId, file.event_id));

      return;
    }

    if (sharing !== null) return;
    setSharing(file.event_id);
    fileForSharing(store, account, file.attachment)
      .then((uri) =>
        uri ? Sharing.shareAsync(uri, { dialogTitle: file.attachment.name }) : undefined,
      )
      // Closing the share sheet without sharing is no failure; a failed fetch was told already.
      .catch(() => {})
      .finally(() => setSharing(null));
  };

  return (
    <>
      <Stack.Screen options={{ title: t('info.files') }} />
      <FlatList
        testID="room-files"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingVertical: 8 }}
        data={files ?? []}
        keyExtractor={(file) => file.event_id}
        ItemSeparatorComponent={() => <Divider inset={68} />}
        ListEmptyComponent={
          files === undefined ? (
            <EmptyState loading title={t('info.loading')} />
          ) : (
            <EmptyState icon="file" title={t('info.no_files')} />
          )
        }
        renderItem={({ item }) => (
          <FileRow file={item} busy={sharing === item.event_id} onPress={() => openFile(item)} />
        )}
      />
    </>
  );
}
