// An invitation in the Activity tab, answered there: Decline, or Accept, which opens what it is
// to. Tapping the rest opens the invitation's sheet (its topic, ignoring who sent it, reporting).

import type { AccountId, Invitation } from '@better-matrix/matrix-native/types';
import { router } from 'expo-router';
import { memo, type RefObject, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { t } from '../../i18n';
import { routes } from '../../routes';
import { afterAnswer, answerInvitation } from '../../state/actions/invitations';
import { useAppStore, useStore } from '../../state/react';
import { account as accountOf } from '../../state/selectors';
import { font } from '../../theme/palette';
import { Avatar } from '../Avatar';
import { Button, Touchable } from '../components';
import { openJoined } from '../links/open';
import { usePalette } from '../theme';

export const InvitationRow = memo(function InvitationRow({
  account,
  invitation,
  shown,
}: {
  account: AccountId;
  invitation: Invitation;
  /** Whether the list is still on show, for opening what was accepted. */
  shown: RefObject<boolean>;
}) {
  const store = useAppStore();
  const palette = usePalette();
  // With pictures in invitations off (ADR 0011), initials, and nothing fetched.
  const pictures = useStore((s) => accountOf(s, account)?.safety.invite_pictures ?? true);
  // Kept beside the invitation: the row may go and come back meanwhile (the list's filter).
  const busy = useStore((s) => accountOf(s, account)?.answering[invitation.room_id] ?? null);
  const [error, setError] = useState<string | null>(null);
  const { room_id: roomId, inviter, space } = invitation;
  const name = !space && invitation.kind === 'Group' ? `# ${invitation.name}` : invitation.name;
  const from = inviter && t('invitations.from', { name: inviter.name, user: inviter.id });

  const answer = async (accept: boolean) => {
    setError(null);
    const result = await answerInvitation(store, account, roomId, accept);

    if (result.kind === 'failed') setError(result.error);
    // Not once the user went elsewhere, another account included.
    const next = afterAnswer(result, space, shown.current && store.getState().active === account);

    if (next.type === 'space') openJoined(store, { type: 'space', account, spaceId: next.spaceId });

    if (next.type === 'room')
      openJoined(store, { type: 'room', account, roomId: next.roomId, eventId: null });
  };

  return (
    <View>
      <Touchable
        testID={`invitation-${roomId}`}
        accessibilityRole="button"
        accessibilityLabel={from ? `${invitation.name}, ${from}` : invitation.name}
        // Its sheet answers too: not while an answer is on its way.
        disabled={busy !== null}
        onPress={() => router.push(routes.invitation(account, roomId))}
        style={styles.row}
      >
        <Avatar
          account={account}
          id={roomId}
          name={invitation.name}
          media={pictures ? invitation.avatar : null}
          size={32}
        />
        <View style={styles.text}>
          <Text style={[font.navStrong, { color: palette.text }]} numberOfLines={1}>
            {name}
          </Text>
          {from ? (
            <Text style={[font.meta, { color: palette.textMuted }]} numberOfLines={2}>
              {from}
            </Text>
          ) : null}
        </View>
      </Touchable>
      {error ? (
        <Text style={[font.meta, styles.error, { color: palette.dangerText }]}>{error}</Text>
      ) : null}
      <View style={styles.answers}>
        <Button
          testID={`invitation-decline-${roomId}`}
          title={t('invitations.decline')}
          label={`${t('invitations.decline')}, ${invitation.name}`}
          kind="secondary"
          small
          busy={busy === 'decline'}
          disabled={busy !== null}
          onPress={() => void answer(false)}
        />
        <Button
          testID={`invitation-accept-${roomId}`}
          title={t('invitations.accept')}
          label={`${t('invitations.accept')}, ${invitation.name}`}
          small
          busy={busy === 'accept'}
          disabled={busy !== null}
          onPress={() => void answer(true)}
        />
      </View>
    </View>
  );
});

/** Under the text, past the picture. */
const INSET = 16 + 32 + 12;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 6,
  },
  text: { flex: 1, gap: 2 },
  error: { paddingLeft: INSET, paddingRight: 16, paddingBottom: 6 },
  answers: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingLeft: INSET,
    paddingRight: 16,
    paddingBottom: 12,
  },
});
