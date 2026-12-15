// Confirm a single inline emoji. Recheck the live message before showing its image:
// it may have been edited, removed or hidden since the long press.
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { t } from '../i18n';
import { keyOf } from '../state/actions/composer';
import { hasInlineEmoji } from '../state/html';
import { findMessage, isLocal, prepare } from '../state/messages';
import { useStore } from '../state/react';
import { inlinePicture, timeline } from '../state/selectors';
import { roomKey } from '../state/timeline';
import { EmptyState } from '../ui/components';
import { EmojiUpload } from '../ui/emoji/EmojiUpload';
import { AVATAR_SIZE, useMedia } from '../ui/media';
import { usePalette } from '../ui/theme';

export default function SaveEmojiScreen() {
  const { account, roomId, eventId, thread, url, label } = useLocalSearchParams<{
    account: string;
    roomId: string;
    eventId: string;
    thread?: string;
    url: string;
    label: string;
  }>();

  const palette = usePalette();

  // The thread shows the room's copy of its root until its own copy arrives.
  const message = useStore(
    (s) =>
      findMessage(timeline(s, account, keyOf(roomId, thread)).entries, eventId) ??
      (eventId === thread
        ? findMessage(timeline(s, account, roomKey(roomId)).entries, eventId)
        : undefined),
  );

  const visible =
    message && !isLocal(message) && hasInlineEmoji(prepare(message).blocks ?? [], url, label);

  const media = useStore((s) => (visible ? inlinePicture(s, account, roomId, message, url) : null));
  const uri = useMedia(account, media, AVATAR_SIZE);

  if (!media || !uri) {
    return (
      <View style={{ flex: 1, backgroundColor: palette.sheet }}>
        <EmptyState
          icon="info"
          title={t(media ? 'preview.loading' : 'mobile.conversation.message_missing')}
        />
      </View>
    );
  }

  return (
    <EmojiUpload
      account={account}
      roomId={roomId}
      picture={{ media, uri, code: label }}
      onClose={() => router.back()}
    />
  );
}
