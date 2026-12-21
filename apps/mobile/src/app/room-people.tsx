// A room's people, from its details: the members, with requests to join above them and those
// banned below for those who may act on them, and a search by name. A tap opens the person.

import type { Moderation, RoomMember } from '@better-matrix/matrix-native/types';
import { Stack, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, FlatList, Platform, StyleSheet, Text, View } from 'react-native';

import { t } from '../i18n';
import { routes } from '../routes';
import { listAllMembers, moderate } from '../state/actions/people';
import { filterMembers, may } from '../state/people';
import { useAppStore, useStore } from '../state/react';
import { account as accountOf } from '../state/selectors';
import { font } from '../theme/palette';
import { RequestRow } from '../ui/admin/RequestRow';
import { Button, Divider, EmptyState } from '../ui/components';
import { inRoom, type InRoomProps } from '../ui/inRoom';
import { MemberRow } from '../ui/people/rows';
import { ShellSearch } from '../ui/shell/ShellSearch';
import { useToolbarIcon } from '../ui/shell/toolbarIcon';
import { headerTint, usePalette } from '../ui/theme';

type Row =
  | { kind: 'heading'; key: string; title: string }
  | { kind: 'member' | 'knock' | 'banned'; key: string; member: RoomMember };

export default inRoom(RoomPeople);

function RoomPeople({ account, roomId }: InRoomProps) {
  const store = useAppStore();
  const router = useRouter();
  const palette = usePalette();
  const inviteIcon = useToolbarIcon('userAdd', headerTint(palette));
  const members = useStore((s) => accountOf(s, account)?.members[roomId]);
  const [search, setSearch] = useState('');

  // Sync changing who is in the room drops the list (a request approved, someone unbanned): it is
  // asked for again while the screen shows.
  // A list may hold some of them only, as an invitation from elsewhere left it.
  const gone = !members?.complete;
  const [failed, setFailed] = useState(false);

  if (failed && !gone) setFailed(false);
  useEffect(() => {
    if (gone && !failed) listAllMembers(store, account, roomId, () => setFailed(true));
  }, [store, account, roomId, gone, failed]);

  const act = (member: RoomMember, action: Moderation) => {
    const run = () => moderate(store, account, roomId, member.person.id, action).catch(() => {});

    if (action.type !== 'Deny') {
      run();

      return;
    }

    Alert.alert(
      t('mobile.admin.deny_title', { name: member.person.name }),
      t('mobile.admin.deny_body'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('mobile.admin.deny'), style: 'destructive', onPress: run },
      ],
    );
  };

  /** Those apart from the members, under their heading, when the user may act on any of them. */
  const apart = (
    kind: 'knock' | 'banned',
    people: RoomMember[],
    title: string,
    actions: Moderation[],
  ): Row[] => {
    if (!members) return [];

    const shown = filterMembers(people, search).filter((m) =>
      actions.some((action) => may(members, action, m)),
    );

    if (shown.length === 0) return [];

    return [
      { kind: 'heading', key: kind, title },
      ...shown.map((member): Row => ({ kind, key: member.person.id, member })),
    ];
  };

  const memberRows = (): Row[] => {
    const people = filterMembers(members?.people ?? [], search).map((member): Row => ({
      kind: 'member',
      key: member.person.id,
      member,
    }));

    const requests = apart('knock', members?.knocking ?? [], t('mobile.admin.requests'), [
      { type: 'Admit' },
      { type: 'Deny' },
    ]);

    const banned = apart('banned', members?.banned ?? [], t('mobile.admin.banned'), [
      { type: 'Unban' },
    ]);

    if (requests.length === 0 && banned.length === 0) return people;

    return [
      ...requests,
      ...(people.length > 0
        ? [{ kind: 'heading', key: 'members', title: t('members.title') } as const]
        : []),
      ...people,
      ...banned,
    ];
  };

  return (
    <>
      <Stack.Screen options={{ title: t('members.title') }} />
      {members?.can_invite && inviteIcon ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon={inviteIcon}
            accessibilityLabel={t('members.invite')}
            onPress={() => router.push(routes.invite(account, roomId))}
          />
        </Stack.Toolbar>
      ) : null}
      <ShellSearch placeholder={t('members.search')} onChange={setSearch} onSubmit={setSearch} />
      <FlatList<Row>
        testID="room-people"
        data={memberRows()}
        keyExtractor={(row) => `${row.kind}-${row.key}`}
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ItemSeparatorComponent={({ leadingItem }: { leadingItem?: Row }) =>
          leadingItem?.kind === 'heading' ? null : <Divider inset={68} />
        }
        ListHeaderComponent={
          gone && failed ? (
            <View style={styles.failed}>
              <EmptyState icon="alert" title={t('mobile.people.members_failed')} />
              <Button title={t('common.try_again')} onPress={() => setFailed(false)} />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          gone && failed ? undefined : gone ? (
            <EmptyState loading title={t('members.loading')} />
          ) : (
            <EmptyState icon="users" title={t('mobile.people.no_members')} />
          )
        }
        contentContainerStyle={styles.list}
        renderItem={({ item }) => {
          switch (item.kind) {
            case 'heading':
              return (
                <Text
                  accessibilityRole="header"
                  style={[
                    font.section,
                    styles.heading,
                    { color: Platform.OS === 'android' ? palette.accentText : palette.textMuted },
                  ]}
                >
                  {Platform.OS === 'android' ? item.title : item.title.toUpperCase()}
                </Text>
              );
            case 'knock':
              return (
                <RequestRow
                  account={account}
                  member={item.member}
                  actions={[
                    ...(members && may(members, { type: 'Deny' }, item.member)
                      ? [
                          {
                            title: t('mobile.admin.deny'),
                            kind: 'secondary' as const,
                            testID: `deny-${item.member.person.id}`,
                            onPress: () => act(item.member, { type: 'Deny' }),
                          },
                        ]
                      : []),
                    ...(members && may(members, { type: 'Admit' }, item.member)
                      ? [
                          {
                            title: t('mobile.admin.approve'),
                            kind: 'primary' as const,
                            testID: `approve-${item.member.person.id}`,
                            onPress: () => act(item.member, { type: 'Admit' }),
                          },
                        ]
                      : []),
                  ]}
                />
              );
            case 'banned':
              return (
                <RequestRow
                  account={account}
                  member={item.member}
                  actions={[
                    {
                      title: t('mobile.admin.unban'),
                      kind: 'secondary',
                      testID: `unban-${item.member.person.id}`,
                      onPress: () => act(item.member, { type: 'Unban' }),
                    },
                  ]}
                />
              );
            case 'member':
              return (
                <MemberRow
                  account={account}
                  member={item.member}
                  me={item.member.person.id === account}
                  onPress={() => router.push(routes.member(account, roomId, item.member.person.id))}
                />
              );
          }
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: 32 },
  heading: { marginTop: 14, marginBottom: 4, marginHorizontal: 18 },
  failed: { padding: 24, gap: 16 },
});
