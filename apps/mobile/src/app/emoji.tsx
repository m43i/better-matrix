// The picker offers custom emoji first. Picking one reacts to `eventId` with its Matrix
// image address or inserts a pill at the caret in the room or thread draft.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';

import { insertIntoDraft, keyOf, noteEmoji, react } from '../state/actions/composer';
import { emotePill } from '../state/pills';
import { useAppStore, useStore } from '../state/react';
import { packImages, roomPacks } from '../state/suggestions';
import { EmojiPicker } from '../ui/emoji/EmojiPicker';

export default function EmojiScreen() {
  const { account, roomId, eventId, thread } = useLocalSearchParams<{
    account: string;
    roomId: string;
    eventId?: string;
    thread?: string;
  }>();

  const store = useAppStore();
  const router = useRouter();
  const key = keyOf(roomId, thread);
  const packs = useStore((s) => roomPacks(s, account, roomId));

  const images = useMemo(() => packImages(packs, 'emoticon').map(({ image }) => image), [packs]);

  const pick = (emoji: string) => {
    if (eventId) {
      react(store, account, key, eventId, emoji);
    } else {
      noteEmoji(store, emoji);
      insertIntoDraft(store, account, key, emoji);
    }

    router.back();
  };

  return (
    <EmojiPicker
      onPick={pick}
      custom={{
        account,
        uploadRoomId: eventId ? undefined : roomId,
        images,
        onPick: (image) => {
          if (eventId) return pick(image.url);

          const pill = emotePill(image.url, image.shortcode);
          insertIntoDraft(store, account, key, `${pill.label} `, pill);
          router.back();
        },
      }}
    />
  );
}
