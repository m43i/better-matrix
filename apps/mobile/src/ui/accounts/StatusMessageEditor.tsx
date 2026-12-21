// Writes the status message shared with Matrix presence, as the desktop's editor does: its emoji on
// a button, its words, when this device clears it, and messages to pick: recent ones, then
// suggestions.

import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { t } from '../../i18n';
import { setStatusMessage } from '../../state/actions/accounts';
import { noteEmoji } from '../../state/actions/composer';
import { useAppStore, useStore } from '../../state/react';
import { sendTimeText } from '../../state/schedule';
import {
  clearStatusAt,
  joinStatus,
  splitStatus,
  STATUS_DURATIONS,
  type StatusExpiry,
  statusMessageDeadline,
} from '../../state/statusMessage';
import type { AccountData } from '../../state/types';
import { font } from '../../theme/palette';
import { Button, IconButton, ListRow, ListSection, singleLine } from '../components';
import { DateTimeFields } from '../DateTimeFields';
import { EmojiPicker } from '../emoji/EmojiPicker';
import { Icon } from '../icons';
import { useHeaderInset } from '../shell/header';
import { useNow } from '../shell/useNow';
import { usePalette } from '../theme';
import { useShown } from '../useShown';
import { MenuHeading, MenuRow } from './MenuRow';

const suggestions = [
  ['vacation', '🌴', 'status_message.vacation'],
  ['meeting', '📅', 'status_message.meeting'],
  ['sick', '🤒', 'status_message.sick'],
  ['remote', '🏠', 'status_message.remote'],
] as const;

export function StatusMessageEditor({ account }: { account: AccountData }) {
  const store = useAppStore();
  const router = useRouter();
  const palette = usePalette();
  const shown = useShown();
  const now = useNow();
  const inset = useHeaderInset();
  const [draft, setDraft] = useState(() => splitStatus(account.statusMessage ?? ''));
  const message = joinStatus(draft);
  const recent = useStore((s) => s.settings.recentStatuses[account.summary.id]) ?? [];

  const [expiry, setExpiry] = useState<StatusExpiry>(() => {
    const at = statusMessageDeadline(account, now);

    return at === null ? STATUS_DURATIONS[0] : { at };
  });

  const [picker, setPicker] = useState<'closed' | 'emoji' | 'choices' | 'custom'>('closed');
  const [customAt, setCustomAt] = useState(now + 60 * 60_000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timed = clearStatusAt(expiry, now);

  const expiryLabel =
    'at' in expiry
      ? timed === null
        ? t('status_message.expiry_never')
        : sendTimeText(timed, now)
      : t(expiry.label);

  /** Whether what the calendar button opens is open. */
  const timing = picker === 'choices' || picker === 'custom';

  const toggleTiming = () => {
    if (picker === 'custom' && customAt > Date.now()) setExpiry({ at: customAt });

    setPicker(timing ? 'closed' : 'choices');
  };

  const save = async (text: string) => {
    if (busy) return;
    const savingAt = Date.now();
    const at = picker === 'custom' ? customAt : clearStatusAt(expiry, savingAt);

    if (text.trim() && at !== null && at <= savingAt) {
      setError(t('status_message.expiry_time_invalid'));

      return;
    }

    setBusy(true);
    setError(null);

    try {
      await setStatusMessage(
        store,
        account.summary.id,
        text,
        at,
        picker === 'custom' ? { at: customAt } : expiry,
      );

      if (shown.current) router.back();
    } catch (failure) {
      if (shown.current) {
        setError(
          t('notice.status_message', {
            error: failure instanceof Error ? failure.message : String(failure),
          }),
        );
      }
    } finally {
      if (shown.current) setBusy(false);
    }
  };

  const field = (
    <View
      style={[styles.field, { backgroundColor: palette.surface, borderColor: palette.divider }]}
    >
      <Pressable
        testID="status-emoji-pick"
        accessibilityRole="button"
        accessibilityLabel={t('status_message.emoji')}
        accessibilityValue={draft.emoji ? { text: draft.emoji } : undefined}
        accessibilityState={{ expanded: picker === 'emoji' }}
        disabled={busy}
        onPress={() => setPicker(picker === 'emoji' ? 'closed' : 'emoji')}
        style={({ pressed }) => [
          styles.emoji,
          { backgroundColor: pressed || picker === 'emoji' ? palette.hover : 'transparent' },
        ]}
      >
        {draft.emoji ? (
          <Text allowFontScaling={false} style={styles.glyph}>
            {draft.emoji}
          </Text>
        ) : (
          <Icon name="smile" size={22} color={palette.textMuted} />
        )}
      </Pressable>
      <TextInput
        testID="status-message-field"
        accessibilityLabel={t('status_message.set')}
        placeholder={t('status_message.placeholder')}
        placeholderTextColor={palette.textMuted}
        selectionColor={palette.accent}
        style={[singleLine, styles.input, { color: palette.text }]}
        value={draft.words}
        editable={!busy}
        // An emoji typed first goes on the button, as one picked does, while it has none.
        onChangeText={(text) =>
          setDraft(draft.emoji ? { ...draft, words: text } : splitStatus(text))
        }
        onKeyPress={({ nativeEvent }) => {
          if (nativeEvent.key === 'Backspace' && !draft.words) setDraft({ emoji: null, words: '' });
        }}
        onSubmitEditing={() => void save(message)}
        returnKeyType="done"
      />
      <IconButton
        testID="status-expiry"
        icon="calendar"
        label={`${t('status_message.expiry_label')} · ${expiryLabel}`}
        expanded={timing}
        color={timing || timed !== null ? palette.accent : palette.textMuted}
        size={44}
        onPress={toggleTiming}
      />
    </View>
  );

  if (picker === 'emoji') {
    return (
      <View style={[styles.picking, { backgroundColor: palette.bg, paddingTop: inset }]}>
        {field}
        <EmojiPicker
          onPick={(emoji) => {
            noteEmoji(store, emoji);
            setDraft({ ...draft, emoji });
            setPicker('closed');
          }}
        />
      </View>
    );
  }

  return (
    <KeyboardAwareScrollView
      testID="status-message-editor"
      style={{ backgroundColor: palette.bg }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      bottomOffset={24}
    >
      {field}
      {picker === 'closed' && timed !== null ? (
        <Text style={[font.meta, styles.expirySummary, { color: palette.textMuted }]}>
          {t('status_message.expires_at', { time: sendTimeText(timed, now) })}
        </Text>
      ) : null}
      {picker === 'choices' ? (
        <ListSection title={t('status_message.expiry_label')}>
          {STATUS_DURATIONS.map((duration) => (
            <ListRow
              key={duration.id}
              testID={`status-expiry-${duration.id}`}
              title={t(duration.label)}
              selected={
                'at' in expiry
                  ? timed === null && duration.id === 'never'
                  : expiry.id === duration.id
              }
              chevron={false}
              onPress={() => {
                setExpiry(duration);
                setPicker('closed');
              }}
            />
          ))}
          <ListRow
            testID="status-expiry-custom"
            icon="calendar"
            title={t('status_message.expiry_custom')}
            selected={'at' in expiry && timed !== null}
            onPress={() => {
              setCustomAt('at' in expiry && timed !== null ? timed : Date.now() + 60 * 60_000);
              setPicker('custom');
            }}
          />
        </ListSection>
      ) : null}
      {picker === 'custom' ? (
        <>
          <ListSection>
            <ListRow
              testID="status-expiry-back"
              icon="back"
              title={t('status_message.expiry_back')}
              chevron={false}
              onPress={() => setPicker('choices')}
            />
          </ListSection>
          <DateTimeFields
            testID="status-expiry"
            value={customAt}
            onChange={setCustomAt}
            now={now}
            dateLabel={t('mobile.composer.schedule_date')}
            timeLabel={t('status_message.expiry_time')}
          />
        </>
      ) : null}
      {picker === 'closed' ? (
        <View style={styles.offers}>
          {recent.length > 0 ? <MenuHeading title={t('status_message.recent')} /> : null}
          {recent.map((chosen) => {
            const duration = STATUS_DURATIONS.find((d) => d.id === chosen.lasts);
            const { emoji, words } = splitStatus(chosen.message);

            return (
              <MenuRow
                key={chosen.message}
                testID={`status-recent-${chosen.message}`}
                icon={emoji ? undefined : 'smile'}
                mark={<Text style={styles.glyph}>{emoji}</Text>}
                title={words}
                label={chosen.message}
                trailing={
                  duration && duration.id !== 'never' ? (
                    <Text style={[font.meta, { color: palette.textMuted }]}>
                      {t(duration.label)}
                    </Text>
                  ) : null
                }
                onPress={() => {
                  setDraft({ emoji, words });
                  setExpiry(duration ?? STATUS_DURATIONS[0]);
                }}
              />
            );
          })}
          <MenuHeading title={t('status_message.suggestions')} />
          {suggestions.map(([id, emoji, label]) => (
            <MenuRow
              key={id}
              testID={`status-suggestion-${id}`}
              mark={<Text style={styles.glyph}>{emoji}</Text>}
              title={t(label)}
              onPress={() => setDraft({ emoji, words: t(label) })}
            />
          ))}
        </View>
      ) : null}
      <View style={styles.actions}>
        {error ? (
          <Text accessibilityRole="alert" style={[font.body, { color: palette.dangerText }]}>
            {error}
          </Text>
        ) : null}
        <Button
          title={t('status_message.save')}
          testID="status-message-save"
          busy={busy}
          onPress={() => void save(message)}
        />
        {account.statusMessage !== null ? (
          <Button
            title={t('status_message.clear')}
            kind="plain"
            disabled={busy}
            onPress={() => void save('')}
          />
        ) : null}
      </View>
    </KeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 24 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    borderCurve: 'continuous',
  },
  input: { flex: 1, minHeight: 48, paddingHorizontal: 6 },
  emoji: {
    width: 40,
    height: 40,
    marginLeft: 4,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyph: { fontSize: 20 },
  picking: { flex: 1 },
  offers: { paddingTop: 8 },
  expirySummary: { paddingHorizontal: 16, paddingTop: 8 },
  actions: { gap: 12, paddingHorizontal: 16, paddingTop: 16 },
});
