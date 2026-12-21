// Search: everything the account on screen can find, as the desktop's top bar does, with one
// search for the whole app. Until something is typed it offers the latest conversations. iOS
// puts the field in the tab bar's place (the tab's `search` role), Android at the top of the tab.

import { useMemo } from 'react';
import { FlatList, StyleSheet, Text } from 'react-native';

import { t } from '../../../i18n';
import { shallow, useStore } from '../../../state/react';
import { lastMessage, recentConversations } from '../../../state/sections';
import { activeRoomList } from '../../../state/selectors';
import { font } from '../../../theme/palette';
import { CallBar } from '../../../ui/call/CallBar';
import { EmptyState } from '../../../ui/components';
import { RoomRow } from '../../../ui/shell/RoomRow';
import { TabHeader } from '../../../ui/shell/TabHeader';
import { useNow } from '../../../ui/shell/useNow';
import { useShellSearch } from '../../../ui/shell/useShellSearch';
import { usePalette } from '../../../ui/theme';

export default function SearchScreen() {
  const palette = usePalette();
  const account = useStore(activeRoomList, shallow);
  const search = useShellSearch(account?.summary.id);
  const now = useNow();
  const recent = useMemo(() => (account ? recentConversations(account, now) : []), [account, now]);

  if (!account) return null;

  return (
    <>
      <TabHeader title={t('mobile.tabs.search')} />
      {search.bar}
      {search.results ?? (
        <FlatList
          testID="search-recent"
          style={styles.fill}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          data={recent}
          keyExtractor={(room) => room.room_id}
          ListHeaderComponent={
            <>
              <CallBar />
              {recent.length > 0 ? (
                <Text
                  accessibilityRole="header"
                  style={[font.section, styles.title, { color: palette.textMuted }]}
                >
                  {t('overview.recent')}
                </Text>
              ) : null}
            </>
          }
          renderItem={({ item }) => (
            <RoomRow
              account={account.summary.id}
              room={item}
              last={lastMessage(account, item.room_id)}
              now={now}
              detailed
            />
          )}
          ListEmptyComponent={
            <EmptyState
              icon="search"
              title={t('mobile.shell.search_empty')}
              body={t('mobile.shell.search_empty_hint')}
            />
          }
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  title: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 6 },
});
