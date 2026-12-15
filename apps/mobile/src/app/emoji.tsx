// The picker offers custom emoji first. Picking one reacts to `eventId` with its Matrix
// image address or inserts a pill at the caret in the room or thread draft.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Alert } from 'react-native';

import { t } from '../i18n';
import { insertIntoDraft, keyOf, noteEmoji, react } from '../state/actions/composer';
import { removeEmoji } from '../state/actions/stickers';
import { emotePill } from '../state/pills';
import { useAppStore, useStore } from '../state/react';
import { type PackEntry, packImages, roomPacks } from '../state/suggestions';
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

  const images = useMemo(() => packImages(packs, 'emoticon'), [packs]);

  const askRemove = (entry: PackEntry) => {
    const { pack, image } = entry;
    const code = image.shortcode;

    const body =
      pack.place.type === 'User'
        ? t('emoji.remove_personal', { code })
        : t('emoji.remove_room', { code, pack: pack.name });

    Alert.alert(
      t('emoji.remove_title'),
      image.sticker ? `${body} ${t('emoji.remove_sticker')}` : body,
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('packs.remove'),
          style: 'destructive',
          onPress: () => void removeEmoji(store, account, roomId, entry),
        },
      ],
    );
  };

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
        onRemove: askRemove,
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
