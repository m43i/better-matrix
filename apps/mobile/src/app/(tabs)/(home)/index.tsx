// Home: the desktop's sidebar as Slack's mobile app lays it out, every conversation in it once.
// The header's title is the scope (Home or a space) and opens the switcher. Under the banners and
// the tiles (the account's drafts and saved messages): invitations, Unread while something is,
// then the scope's sections with the rest, in rows as compact as the desktop's. Android's
// floating button opens the create menu.

import type { Invitation, RoomSummary } from '@better-matrix/matrix-native/types';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { SectionList, StyleSheet, Text, View } from 'react-native';

import { useNotificationOpener } from '../../../engine/notifications';
import { t } from '../../../i18n';
import { routes } from '../../../routes';
import { toggleSection } from '../../../state/actions/shell';
import { shallow, useAppStore, useStore } from '../../../state/react';
import {
  addedFrom,
  FAVOURITES,
  hasUnread,
  homeSections,
  isBuiltin,
  lastMessage,
  LOW_PRIORITY,
  noteToSelf,
  ROOMS,
  sameScope,
  scopeKey,
  UNREAD,
} from '../../../state/sections';
import { activeAccount, activeRoomList, type RoomListData } from '../../../state/selectors';
import type { State } from '../../../state/types';
import { font } from '../../../theme/palette';
import { EndedSessions } from '../../../ui/accounts/EndedSessions';
import { SecurityBanner } from '../../../ui/accounts/SecurityBanner';
import { CallBar } from '../../../ui/call/CallBar';
import { EmptyState, Touchable } from '../../../ui/components';
import { Icon } from '../../../ui/icons';
import { CreateFab } from '../../../ui/shell/CreateFab';
import { useHeaderInset } from '../../../ui/shell/header';
import { HomeTiles } from '../../../ui/shell/HomeTiles';
import { InvitationRow } from '../../../ui/shell/InvitationRow';
import { RoomRow } from '../../../ui/shell/RoomRow';
import { useNow } from '../../../ui/shell/useNow';
import { SectionHeader } from '../../../ui/shell/SectionHeader';
import { TabHeader } from '../../../ui/shell/TabHeader';
import { usePalette } from '../../../ui/theme';

/** Invitations waiting for an answer, first of all, as the desktop's fixed section. */
const INVITATIONS = 'invitations';

interface ListSection {
  id: string;
  /** The list's key for it: its ID, so its rows stay mounted as sections come and go. */
  key: string;
  title: string;
  collapsed: boolean;
  /** One of the user's own sections holding nothing: it says how to fill it. */
  empty: boolean;
  attention: number;
  /** The rooms (or invitations) shown: none while collapsed. */
  data: Array<RoomSummary | Invitation>;
}

function isInvitation(item: RoomSummary | Invitation): item is Invitation {
  return 'inviter' in item;
}

/** A section's name, when the user didn't give it one. */
function builtinTitle(id: string): string {
  switch (id) {
    case UNREAD:
      return t('overview.unread');
    case ROOMS:
      return t('sidebar.rooms');
    case FAVOURITES:
      return t('sidebar.favourites');
    case LOW_PRIORITY:
      return t('sidebar.low_priority');
    default:
      return t('sidebar.direct');
  }
}

function listSections(account: RoomListData, now: number): ListSection[] {
  const scope = account.scope;
  const collapsed = new Set(account.sidebar.scopes[scopeKey(scope)]?.collapsed ?? []);
  const out: ListSection[] = [];

  if (account.invitations.length > 0) {
    const closed = collapsed.has(INVITATIONS);
    out.push({
      id: INVITATIONS,
      key: INVITATIONS,
      title: t('invitations.heading', { count: account.invitations.length }),
      collapsed: closed,
      empty: false,
      attention: 0,
      data: closed ? [] : account.invitations,
    });
  }

  for (const view of homeSections(account, scope, now)) {
    out.push({
      id: view.id,
      key: view.id,
      title: view.name ?? builtinTitle(view.id),
      collapsed: view.collapsed,
      empty: view.id !== UNREAD && !isBuiltin(view.id) && view.rooms.length === 0 && !view.moved,
      // Only Unread holds conversations wanting attention.
      attention: view.id === UNREAD ? view.rooms.length : 0,
      data: view.collapsed ? [] : view.rooms,
    });
  }

  return out;
}

/** Another scope of the account on screen has something new: the title's chevron gets a dot. */
function unreadElsewhere(s: State): boolean {
  const a = activeAccount(s);

  if (!a) return false;

  const scopes = ['home' as const, ...a.spaces.map((x) => ({ space: x.room_id }))];

  return scopes.some((scope) => !sameScope(scope, a.scope) && hasUnread(a, scope));
}

export default function HomeScreen() {
  const store = useAppStore();
  const palette = usePalette();
  // Only what the list draws: typing, members and the like don't redraw it.
  const account = useStore(activeRoomList, shallow);

  const elsewhere = useStore(unreadElsewhere);

  const headerInset = useHeaderInset();
  useNotificationOpener();
  const now = useNow();
  const list = useMemo(() => (account ? listSections(account, now) : []), [account, now]);

  if (!account) return null;
  const id = account.summary.id;
  const scope = account.scope;

  const title =
    scope === 'home'
      ? t('common.home')
      : (account.spaces.find((s) => s.room_id === scope.space)?.name ?? t('common.home'));

  const notes = noteToSelf(account, scope);

  // The banners, the account's own places, then the user's notes above every section.
  const header = (
    <View>
      <EndedSessions />
      <SecurityBanner />
      <CallBar />
      <HomeTiles account={id} />
      {notes ? (
        <RoomRow account={id} room={notes} last={lastMessage(account, notes.room_id)} now={now} />
      ) : null}
    </View>
  );

  return (
    <>
      <TabHeader title={title} switcher="spaces" unread={elsewhere} create="menu" />
      {!account.roomsLoaded ? (
        <View style={[styles.fill, { paddingTop: headerInset }]}>
          {header}
          <EmptyState loading title={t('sidebar.syncing')} />
        </View>
      ) : (
        <SectionList
          testID="room-list"
          style={styles.fill}
          contentInsetAdjustmentBehavior="automatic"
          sections={list}
          keyExtractor={(room) => room.room_id}
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={header}
          ListEmptyComponent={
            // The note to self alone is something.
            notes ? undefined : <EmptyState icon="chat" title={t('sidebar.empty')} />
          }
          renderSectionHeader={({ section }) => (
            <SectionHeader
              id={section.id}
              title={section.title}
              collapsed={section.collapsed}
              count={section.attention}
              onToggle={() => toggleSection(store, id, scope, section.id)}
              onMenu={
                section.id === INVITATIONS || section.id === UNREAD
                  ? undefined
                  : () => router.push(routes.sectionMenu(id, section.id))
              }
            />
          )}
          renderSectionFooter={({ section }) =>
            section.empty && !section.collapsed ? (
              <Text style={[font.meta, styles.hint, { color: palette.textMuted }]}>
                {t('mobile.shell.section_empty')}
              </Text>
            ) : null
          }
          renderItem={({ item, section }) =>
            isInvitation(item) ? (
              <InvitationRow account={id} invitation={item} />
            ) : (
              <RoomRow
                account={id}
                room={item}
                detailed={section.id === UNREAD}
                last={lastMessage(account, item.room_id)}
                now={now}
                space={scope === 'home' ? addedFrom(account, item.room_id) : undefined}
              />
            )
          }
          ListFooterComponent={
            <Touchable
              testID="add-section"
              accessibilityRole="button"
              onPress={() => router.push(routes.sectionMenu(id))}
              style={styles.addSection}
            >
              <Icon name="plus" size={16} color={palette.textMuted} />
              <Text style={[font.nav, { color: palette.textMuted }]}>{t('sections.new')}</Text>
            </Touchable>
          }
        />
      )}
      <CreateFab />
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hint: { paddingHorizontal: 18, paddingVertical: 6 },
  addSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 16,
    marginBottom: 24,
  },
});
