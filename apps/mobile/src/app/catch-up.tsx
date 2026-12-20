// Catch up, from Home's tile: the account's unread conversations as a deck of cards. A swipe to
// the right marks one read, to the left leaves it unread; the buttons do the same.

import type { AccountId, RoomSummary } from '@better-matrix/matrix-native/types';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t, tp } from '../i18n';
import { markRoomRead } from '../state/actions/shell';
import { type Choice, dealt, decide, keptUnread, NEW_DECK, undecide } from '../state/catchUp';
import { addNotice } from '../state/reducer';
import { useAppStore, useStore } from '../state/react';
import { roomName } from '../state/names';
import { unreadOf } from '../state/sections';
import { account as accountOf } from '../state/selectors';
import { font } from '../theme/palette';
import { RoomCard } from '../ui/catchUp/RoomCard';
import { SwipeCard, type SwipeCardHandle } from '../ui/catchUp/SwipeCard';
import { Button, EmptyState } from '../ui/components';
import { useRoomName } from '../ui/displayNames';
import { useHeaderInset } from '../ui/shell/header';
import { useNow } from '../ui/shell/useNow';
import { usePalette } from '../ui/theme';
import { useOnShow } from '../ui/useOnShow';

export default function CatchUpScreen() {
  const { account } = useLocalSearchParams<{ account: string }>();
  const palette = usePalette();
  const inset = useHeaderInset();
  const { bottom } = useSafeAreaInsets();
  const rooms = useStore((s) => accountOf(s, account)?.rooms);
  const loaded = useStore((s) => accountOf(s, account)?.roomsLoaded ?? true);

  return (
    <View
      testID="catch-up"
      style={[
        styles.screen,
        { backgroundColor: palette.bg, paddingTop: inset + 8, paddingBottom: bottom + 12 },
      ]}
    >
      <Stack.Screen options={{ title: t('mobile.shell.catch_up') }} />
      {loaded ? (
        <Cards key={account} account={account} rooms={rooms ?? []} />
      ) : (
        <EmptyState loading title={t('sidebar.syncing')} />
      )}
    </View>
  );
}

/** A conversation's card; `key` tells it from one dealt again. */
interface Card {
  key: string;
  room: RoomSummary;
}

function Cards({ account, rooms }: { account: AccountId; rooms: readonly RoomSummary[] }) {
  const store = useAppStore();
  const palette = usePalette();
  const now = useNow();
  const top = useRef<SwipeCardHandle>(null);
  const [kept, setDeck] = useState(NEW_DECK);
  const unread = useMemo(() => unreadOf(rooms).map((room) => room.room_id), [rooms]);
  const deck = dealt(kept, unread);
  // The card just decided, as it was, until it is off the screen.
  const [leaving, setLeaving] = useState<Card | null>(null);

  if (deck !== kept) setDeck(deck);

  const next = useRoomName(rooms.find((room) => room.room_id === deck.left[0]));
  const left = tp('mobile.shell.catch_up_left', deck.left.length);
  const onShow = useOnShow();
  // Android reads the count aloud as it changes (`accessibilityLiveRegion`); VoiceOver is told,
  // not while a conversation, maybe another account's, is over the deck.
  useEffect(() => {
    if (Platform.OS === 'ios' && onShow && next)
      AccessibilityInfo.announceForAccessibility(`${next}, ${left}`);
  }, [onShow, next, left]);

  const covered = useRef(false);
  useEffect(() => {
    covered.current = !onShow;

    return () => {
      covered.current = false;
    };
  }, [onShow]);

  const onDecide = async (card: Card, choice: Choice) => {
    const { room } = card;
    setLeaving(card);
    setDeck((d) => decide(d, room.room_id, choice));

    // At once: what comes while the card leaves wasn't on it.
    if (choice === 'keep' || (await markRoomRead(store, account, room.room_id))) return;
    setDeck((d) => undecide(d, room.room_id));

    // Not over another account, were the user there by now; under another screen the card is back.
    if (!covered.current && store.getState().active === account)
      store.update((s) =>
        addNotice(
          s,
          t('mobile.shell.catch_up_failed', { room: roomName(room, s.settings.nameFormat) }),
          account,
        ),
      );
  };

  // The one on top, once the one before it is gone, and the one under it, which loads meanwhile.
  const waiting = deck.left
    .slice(0, 2)
    .flatMap((id) => rooms.find((room) => room.room_id === id) ?? [])
    .map((room): Card => ({ key: `${room.room_id}:${deck.turns[room.room_id] ?? 0}`, room }));

  const cards = leaving ? [leaving, ...waiting] : waiting;

  if (cards.length === 0) {
    const keeping = keptUnread(deck);

    return (
      <EmptyState
        icon="check"
        title={t('overview.caught_up')}
        body={
          keeping > 0 ? tp('mobile.shell.catch_up_kept', keeping) : t('overview.caught_up_hint')
        }
      />
    );
  }

  return (
    <>
      <Text
        accessibilityLiveRegion="polite"
        style={[font.meta, styles.left, { color: palette.textMuted }]}
      >
        {left}
      </Text>
      <View style={styles.deck}>
        {/* The one on top is drawn last. */}
        {cards.toReversed().map((card) => (
          <SwipeCard
            key={card.key}
            ref={card === cards[0] ? top : undefined}
            place={card === leaving ? 'leaving' : card === cards[0] ? 'top' : 'under'}
            onDecide={(choice) => void onDecide(card, choice)}
            onGone={() => setLeaving(null)}
          >
            <RoomCard account={account} room={card.room} now={now} />
          </SwipeCard>
        ))}
      </View>
      {/* Of the card on top: were it read elsewhere under the finger, letting go decides nothing. */}
      <View key={cards[0]?.key} style={styles.choices}>
        <View style={styles.choice}>
          <Button
            testID="catch-up-keep"
            kind="secondary"
            icon="markUnread"
            title={t('mobile.shell.catch_up_keep')}
            onPress={() => top.current?.send('keep')}
          />
        </View>
        <View style={styles.choice}>
          <Button
            testID="catch-up-read"
            icon="markRead"
            title={t('room_menu.mark_read')}
            onPress={() => top.current?.send('read')}
          />
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 16, gap: 12 },
  left: { textAlign: 'center' },
  deck: { flex: 1 },
  choices: { flexDirection: 'row', gap: 12 },
  choice: { flex: 1 },
});
