// The full stage's toolbar keeps the microphone, camera, audio route, chat and hang up
// within reach. Over chat it keeps the microphone, camera, return and hang up.

import type { CallInfo } from '@better-matrix/matrix-native/types';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { canRouteAudio, canShowVideo, setAudioRoute, useAudioRoutes } from '../../engine/callMedia';
import { t } from '../../i18n';
import { hangUp, toggleCamera, toggleMicrophone } from '../../state/actions/calls';
import { useAppStore } from '../../state/react';
import { Icon, type IconName } from '../icons';
import { choose } from '../chooser';
import { usePalette } from '../theme';
import { routeIcon, routeLabel, tapRoute } from './audioRoutes';
import { CallToolbar } from './CallToolbar';
import { controls } from './stage';

/** The size of a round control on the full stage, and on the compact one. */
const CONTROL = 48;

const SMALL = 36;

export function CallControls({
  info,
  compact = false,
  onChat,
  onExpand,
}: {
  info: CallInfo;
  compact?: boolean;
  /** Show the room's chat (the full stage). */
  onChat?: () => void;
  /** Back to the full stage (the compact one). */
  onExpand?: () => void;
}) {
  const store = useAppStore();
  const palette = usePalette();
  const audio = useAudioRoutes();
  const route = audio.routes.find((r) => r.id === audio.current);
  const ios = Platform.OS === 'ios';

  const pickRoute = () => {
    const next = tapRoute(audio.routes, audio.current);

    if (next !== null) setAudioRoute(next);
    else
      choose(
        t('mobile.calls.audio_route'),
        audio.routes.map((r) => ({
          label: routeLabel(r, ios),
          onPress: () => setAudioRoute(r.id),
        })),
        t('actions.more'),
      );
  };

  const { microphone, camera } = controls(info, canShowVideo());
  const size = compact ? SMALL : CONTROL;

  const buttons = (
    <View style={[styles.controls, compact ? styles.compact : null]} collapsable={false}>
      <Control
        testID="call-mic"
        icon={microphone.on ? 'mic' : 'micOff'}
        label={microphone.label}
        on={microphone.on}
        size={size}
        onPress={() => void toggleMicrophone(store)}
      />
      {camera.shown ? (
        <Control
          testID="call-camera"
          icon={camera.on ? 'video' : 'videoOff'}
          label={camera.label}
          on={camera.on}
          size={size}
          onPress={() => void toggleCamera(store)}
        />
      ) : null}
      {!compact && canRouteAudio() && audio.routes.length > 1 ? (
        <Control
          testID="call-audio-route"
          icon={routeIcon(route)}
          label={`${t('mobile.calls.audio_route')} ${route ? routeLabel(route, ios) : ''}`.trim()}
          on={route?.kind !== 'speaker'}
          size={size}
          onPress={pickRoute}
        />
      ) : null}
      {onChat ? (
        <Control
          testID="call-chat"
          icon="chat"
          label={t('call.show_chat')}
          on
          size={size}
          onPress={onChat}
        />
      ) : null}
      {onExpand ? (
        <Control
          testID="call-back"
          icon="expand"
          label={t('call.show_stage')}
          on
          size={size}
          onPress={onExpand}
        />
      ) : null}
      <Pressable
        android_ripple={{ color: palette.hover }}
        testID="call-hang-up"
        accessibilityRole="button"
        accessibilityLabel={t('call.hang_up')}
        onPress={() => void hangUp(store)}
        style={({ pressed }) => [
          round(size),
          { backgroundColor: palette.dangerFill, opacity: pressed ? 0.8 : 1 },
        ]}
      >
        <Icon name="hangUp" size={size * 0.48} color="#ffffff" />
      </Pressable>
    </View>
  );

  return (
    <View testID="call-controls" style={compact ? undefined : styles.dock}>
      <CallToolbar>{buttons}</CallToolbar>
    </View>
  );
}

/** A round toggle: light while on, inverted while off (the desktop's call controls). */
function Control({
  icon,
  label,
  on,
  size,
  onPress,
  testID,
}: {
  icon: IconName;
  label: string;
  on: boolean;
  size: number;
  onPress: () => void;
  testID: string;
}) {
  const palette = usePalette();

  return (
    <Pressable
      testID={testID}
      android_ripple={{ color: palette.hover }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !on }}
      onPress={onPress}
      style={({ pressed }) => [
        round(size),
        {
          backgroundColor: on ? 'transparent' : palette.text,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <Icon name={icon} size={size * 0.44} color={on ? palette.text : palette.bg} />
    </Pressable>
  );
}

function round(size: number) {
  return {
    width: size,
    height: size,
    borderRadius: size / 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  } as const;
}

const styles = StyleSheet.create({
  dock: { alignItems: 'center', paddingVertical: 12 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  compact: { gap: 2 },
});
