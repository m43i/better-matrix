// Name a local picture or a received emoji before adding it to the personal pack.
import type { MediaRef } from '@better-matrix/matrix-native/types';
import { Image } from 'expo-image';
import { useNavigation } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { t } from '../../i18n';
import { addEmoji } from '../../state/actions/stickers';
import type { PendingAttachment } from '../../state/composer';
import { useAppStore, useStore } from '../../state/react';
import { shortcodeOf, validShortcode } from '../../state/stickers';
import { roomPacks } from '../../state/suggestions';
import { font } from '../../theme/palette';
import { Button, Divider, ListRow, TextField } from '../components';
import { AVATAR_SIZE, useMedia } from '../media';
import { usePalette } from '../theme';

export interface ReceivedEmoji {
  media: MediaRef;
  uri: string;
  code: string;
}

/** Reactions carry only an address. Suggest the pack's short code when we know it. */
export function SaveEmojiRow({
  account,
  roomId,
  media,
  label,
  onPick,
}: {
  account: string;
  roomId: string;
  media: MediaRef;
  label?: string;
  onPick: (emoji: ReceivedEmoji) => void;
}) {
  const uri = useMedia(account, media, AVATAR_SIZE);

  const known = useStore((s) => {
    if (label) return;

    for (const pack of roomPacks(s, account, roomId)) {
      const image = pack.images.find((item) => item.media === media);

      if (image) return image.shortcode;
    }
  });

  if (!uri) return null;

  const name = label?.trim().replace(/^:|:$/g, '') || known || 'emoji';
  const code = validShortcode(name) ? name : shortcodeOf(name);

  return (
    <>
      <ListRow
        leading={<Image source={{ uri }} style={{ width: 22, height: 22 }} contentFit="contain" />}
        title={t('actions.add_to_emoji')}
        subtitle={label ? `:${code}:` : undefined}
        chevron={false}
        testID={`save-emoji-${media}`}
        onPress={() => onPick({ media, uri, code })}
      />
      <Divider inset={52} />
    </>
  );
}

export function EmojiUpload({
  account,
  roomId,
  picture,
  onClose,
}: {
  account: string;
  roomId: string;
  picture: PendingAttachment | ReceivedEmoji;
  onClose: (shortcode?: string) => void;
}) {
  const palette = usePalette();
  const store = useAppStore();
  const navigation = useNavigation();
  const received = 'media' in picture;

  const [name, setName] = useState(() =>
    received ? picture.code : shortcodeOf(picture.name.replace(/\.[^.]*$/, '')),
  );

  const [step, setStep] = useState<'loading' | 'ready' | 'failed' | 'saving'>('loading');
  const code = name.trim().replace(/^:(.*):$/, '$1');

  const taken = useStore((s) =>
    roomPacks(s, account, roomId).some(
      (pack) => pack.place.type === 'User' && pack.images.some((image) => image.shortcode === code),
    ),
  );

  const error =
    step === 'failed'
      ? t('emoji.unreadable')
      : !validShortcode(code)
        ? t('packs.invalid_shortcode')
        : taken
          ? t('emoji.taken')
          : null;

  const canSave = step === 'ready' && !error;

  const save = async () => {
    if (!canSave) return;
    setStep('saving');

    if ((await addEmoji(store, account, roomId, picture, code)) && navigation.isFocused())
      onClose(code);
    else setStep('ready');
  };

  return (
    <KeyboardAwareScrollView
      testID="new-emoji"
      style={{ backgroundColor: palette.sheet }}
      contentContainerStyle={{ padding: 20, paddingTop: 28, paddingBottom: 40, gap: 14 }}
      keyboardShouldPersistTaps="handled"
      bottomOffset={24}
    >
      <Text accessibilityRole="header" style={[font.header, { color: palette.text }]}>
        {t('emoji.add')}
      </Text>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <Image
          source={{ uri: picture.uri }}
          style={{ width: 96, height: 96 }}
          contentFit="contain"
          onLoad={() => setStep((current) => (current === 'loading' ? 'ready' : current))}
          onError={() => setStep((current) => (current === 'loading' ? 'failed' : current))}
        />
        {validShortcode(code) ? (
          <Text numberOfLines={1} style={[font.bodyStrong, { color: palette.text }]}>
            :{code}:
          </Text>
        ) : null}
      </View>
      <TextField
        testID="emoji-code"
        label={t('packs.shortcode')}
        accessibilityLabel={t('packs.shortcode')}
        value={name}
        onChangeText={setName}
        selectTextOnFocus
        autoCapitalize="none"
        autoCorrect={false}
        editable={step !== 'saving'}
        error={error}
        placeholder={t('packs.shortcode_placeholder')}
      />
      <Text style={[font.meta, { color: palette.textMuted }]}>
        {received ? t('emoji.save_hint') : t('emoji.upload_hint')}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }}>
        <Button
          testID="emoji-cancel"
          title={t('common.cancel')}
          kind="secondary"
          disabled={step === 'saving'}
          onPress={() => onClose()}
        />
        <Button
          testID="emoji-upload"
          title={
            step === 'saving' ? t('packs.saving') : received ? t('common.save') : t('emoji.upload')
          }
          disabled={!canSave}
          onPress={() => void save()}
        />
      </View>
    </KeyboardAwareScrollView>
  );
}
