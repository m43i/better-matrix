// The account menu's status message, as the desktop's shows it: a field with the message's emoji
// (a smile until there is one) and its words. A tap writes it, the cross clears it.

import type { AccountId } from '@better-matrix/matrix-native/types';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { t } from '../../i18n';
import { routes } from '../../routes';
import { clearStatusMessage } from '../../state/actions/accounts';
import { useAppStore, useStore } from '../../state/react';
import { sendTimeText } from '../../state/schedule';
import { account as accountOf } from '../../state/selectors';
import { liveStatusMessage, splitStatus, statusMessageDeadline } from '../../state/statusMessage';
import { font } from '../../theme/palette';
import { IconButton, Touchable } from '../components';
import { Icon } from '../icons';
import { useNow } from '../shell/useNow';
import { usePalette } from '../theme';

export function StatusField({ account }: { account: AccountId }) {
  const store = useAppStore();
  const palette = usePalette();
  const now = useNow();

  const message = useStore((s) => {
    const data = accountOf(s, account);

    return data ? liveStatusMessage(data, now) : null;
  });

  const clearAt = useStore((s) => {
    const data = accountOf(s, account);

    return data ? statusMessageDeadline(data, now) : null;
  });

  const { emoji, words } = splitStatus(message ?? '');

  return (
    <View style={styles.status}>
      <View style={[styles.field, { backgroundColor: palette.bg, borderColor: palette.divider }]}>
        <Touchable
          testID="open-status-message"
          accessibilityRole="button"
          accessibilityLabel={message ?? t('status_message.set')}
          onPress={() => router.push(routes.statusMessage(account))}
          style={styles.message}
        >
          <View style={styles.mark}>
            {emoji ? (
              <Text style={font.body}>{emoji}</Text>
            ) : (
              <Icon name="smile" size={20} color={palette.textMuted} />
            )}
          </View>
          <Text
            style={[font.body, styles.words, { color: message ? palette.text : palette.textMuted }]}
            numberOfLines={1}
          >
            {message ? words : t('status_message.set')}
          </Text>
        </Touchable>
        {message ? (
          <IconButton
            testID="status-message-clear"
            icon="close"
            label={t('status_message.clear')}
            color={palette.textMuted}
            onPress={() => clearStatusMessage(store, account)}
          />
        ) : null}
      </View>
      {clearAt === null ? null : (
        <Text style={[font.meta, styles.clears, { color: palette.textMuted }]}>
          {t('status_message.expires_at', { time: sendTimeText(clearAt, now) })}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  status: { paddingHorizontal: 12, paddingVertical: 10 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 46,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  message: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 46,
    paddingHorizontal: 4,
  },
  mark: { width: 28, alignItems: 'center' },
  words: { flex: 1 },
  clears: { paddingHorizontal: 8, paddingTop: 5 },
});
