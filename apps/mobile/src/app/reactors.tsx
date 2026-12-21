// Who reacted to a message with one reaction (sheet, from a long press on its chip), earliest
// first. A reactor who is a member opens the member sheet, as the readers' list does.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { tp } from '../i18n';
import { routes } from '../routes';
import { listAllMembers } from '../state/actions/people';
import { memberOf } from '../state/people';
import { reactorsOf, readerOf } from '../state/readers';
import { useAppStore, useStore } from '../state/react';
import { account as accountOf, reactionPicture } from '../state/selectors';
import { roomKey, threadKey } from '../state/timeline';
import { font } from '../theme/palette';
import { Divider } from '../ui/components';
import { ReactionImage } from '../ui/emoji/ReactionImage';
import { EmojiUpload, type ReceivedEmoji, SaveEmojiRow } from '../ui/emoji/EmojiUpload';
import { PersonRow } from '../ui/people/rows';
import { usePalette } from '../ui/theme';

export default function ReactorsScreen() {
  const { account, roomId, eventId, reaction, thread } = useLocalSearchParams<{
    account: string;
    roomId: string;
    eventId: string;
    reaction: string;
    thread?: string;
  }>();

  const store = useAppStore();
  const router = useRouter();
  const palette = usePalette();
  const key = thread ? threadKey(roomId, thread) : roomKey(roomId);
  const reactors = useStore((s) => reactorsOf(s, account, key, eventId, reaction));
  const data = useStore((s) => accountOf(s, account));

  const image = reaction.startsWith('mxc://');
  const [picked, setPicked] = useState<ReceivedEmoji | null>(null);

  const media = useStore((s) =>
    image && reactors.length > 0
      ? reactionPicture(s, account, roomId, reaction, reactors.includes(account))
      : null,
  );

  // Names, pictures and member actions come from the room's whole member list.
  useEffect(() => listAllMembers(store, account, roomId), [store, account, roomId]);

  if (picked && media === picked.media) {
    return (
      <EmojiUpload
        account={account}
        roomId={roomId}
        picture={picked}
        onClose={(code) => (code ? router.back() : setPicked(null))}
      />
    );
  }

  return (
    <FlatList
      testID="reactors"
      data={reactors}
      keyExtractor={(userId) => userId}
      contentContainerStyle={{ paddingBottom: 24 }}
      ItemSeparatorComponent={() => <Divider inset={68} />}
      ListHeaderComponent={
        <>
          <View style={styles.title}>
            {image && reactors.length > 0 ? (
              <ReactionImage
                account={account}
                roomId={roomId}
                url={reaction}
                mine={reactors.includes(account)}
              />
            ) : null}
            <Text
              accessibilityRole="header"
              style={[font.header, { color: palette.text, flexShrink: 1 }]}
              numberOfLines={1}
            >
              {image ? '' : `${reaction}  `}
              {tp('message.reacted_by', reactors.length)}
            </Text>
          </View>
          {media ? (
            <SaveEmojiRow account={account} roomId={roomId} media={media} onPick={setPicked} />
          ) : null}
        </>
      }
      renderItem={({ item: userId }) => {
        const person = readerOf(data, roomId, userId);
        const member = memberOf(data?.members[roomId], userId);

        return (
          <PersonRow
            account={account}
            person={person}
            testID={`reactor-${userId}`}
            onPress={member ? () => router.push(routes.member(account, roomId, userId)) : undefined}
          />
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  title: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 8,
  },
});
