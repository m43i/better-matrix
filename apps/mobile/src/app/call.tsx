// The call's stage, full screen (the desktop's `ui::call::stage`): the native header with the
// call's title (declared with the route in `_layout.tsx`, so it is there from the first frame),
// the way back and the call options menu, the line saying where the
// call stands, the call plan (faces for a voice call; for video a gallery, a one-to-one view or a
// focused surface with the participant strip), and the controls. On a phone a video call fills
// the stage edge to edge (`state/phoneCallPlan`) with the controls floating over it, shown and
// hidden by a tap on the video. Chat shows the room's conversation under a compact stage
// (`ui/call/CompactCall`). Closing it leaves the call running behind the call bar; the stage
// closes itself when the call ends.

import type { CallInfo } from '@better-matrix/matrix-native/types';
import { Stack, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { cameraNames } from '../engine/callMedia';
import { useScreenReader } from '../ui/a11y';
import { type Key, t } from '../i18n';
import { routes } from '../routes';
import {
  setCallLayout,
  showCallChat,
  switchCamera,
  toggleCallFit,
  toggleCallSelf,
} from '../state/actions/calls';
import type { CallLayout, CallTile } from '../state/callLayout';
import { type CallView, isCalling, otherCaller, showsFullVideo, videoOf } from '../state/callView';
import { fillsStage, isPhoneStage, type Reserve } from '../state/phoneCallPlan';
import { useAppStore, useStore } from '../state/react';
import { callStageTitle, room } from '../state/selectors';
import { Avatar } from '../ui/Avatar';
import { font } from '../theme/palette';
import { CallControls } from '../ui/call/CallControls';
import { CallTiles, Paging, useCallPlan } from '../ui/call/CallTiles';
import { canToggleControls, switchableSelf, showsVideo, stageStatus } from '../ui/call/stage';
import { useCallAudio } from '../ui/call/useCallAudio';
import { GLASS_HEADERS, useHeaderInset } from '../ui/shell/header';
import { useToolbarIcon } from '../ui/shell/toolbarIcon';
import { usePalette } from '../ui/theme';

export default function CallScreen() {
  const router = useRouter();
  const palette = usePalette();
  const call = useStore((s) => s.call.current);
  // The call ended (or was never there): the stage goes.
  useEffect(() => {
    if (!call && router.canGoBack()) router.back();
  }, [call, router]);

  if (!call) return <View style={{ flex: 1, backgroundColor: palette.bg }} />;

  return <Stage key={call.call} info={call} />;
}

function Stage({ info }: { info: CallInfo }) {
  const window = useWindowDimensions();
  const filming = info.camera !== null;
  const flip = useMemo(() => filming && cameraNames().length > 1, [filming]);
  const view = useStore((s) => s.call.view);

  const calling = useStore((s) => isCalling(s.call));

  return !calling && showsVideo(info) && isPhoneStage([window.width, window.height]) ? (
    <PhoneVideoStage info={info} view={view} flip={flip} />
  ) : (
    <FramedStage calling={calling} info={info} view={view} flip={flip} />
  );
}

interface StageProps {
  info: CallInfo;
  view: CallView;
  flip: boolean;
}

/** Back to the call's room with its chat under a compact stage. */
function useShowChat(info: CallInfo): () => void {
  const store = useAppStore();
  const router = useRouter();

  return () => {
    showCallChat(store, true);
    router.dismissTo(routes.room(info.account, info.room_id));
  };
}

/** An outgoing invite has no remote video yet. Keep the person's identity visible
 * behind the preview, including on MatrixRTC before there is a remote participant. */
function OutgoingCall({ info, height }: { info: CallInfo; height: number }) {
  const palette = usePalette();
  const name = useStore(callStageTitle);
  const chat = useStore((s) => room(s, info.account, info.room_id));
  const person = otherCaller(info)?.person;

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.outgoing]}
      testID="call-outgoing"
    >
      {height >= 180 ? (
        <Avatar
          account={info.account}
          id={person?.id ?? chat?.dm_users[0] ?? info.room_id}
          name={name}
          media={person?.avatar ?? chat?.avatar}
          size={Math.min(120, Math.floor(height / 4))}
        />
      ) : null}
      <Text style={[font.title, styles.name, { color: palette.text }]} numberOfLines={2}>
        {name}
      </Text>
      <Text
        testID="call-status"
        accessibilityLiveRegion="polite"
        style={[font.body, { color: palette.textMuted }]}
      >
        {t('mobile.calls.calling')}
      </Text>
    </View>
  );
}

/** A voice call's faces, or video on a tablet: the plan inside the stage, the controls below. */
function FramedStage({ info, view, flip, calling }: StageProps & { calling: boolean }) {
  const palette = usePalette();
  const speaker = useCallAudio();
  const { planned, size, onLayout, preview } = useCallPlan(info, view, speaker, false);
  const status = calling ? null : stageStatus(info);
  // The header floats on glass over the stage (iOS 26): the stage starts below it.
  const top = useHeaderInset();

  return (
    <SafeAreaView
      edges={['left', 'right', 'bottom']}
      style={[styles.screen, { backgroundColor: palette.bg, paddingTop: top }]}
      testID="call-stage"
    >
      <Header info={info} view={view} flip={flip && !switchableSelf(planned, size)} />
      {status ? (
        <Text
          testID="call-status"
          style={[font.body, styles.status, { color: palette.textMuted }]}
          numberOfLines={1}
        >
          {status}
        </Text>
      ) : null}
      <View style={styles.stage}>
        {calling ? <OutgoingCall info={info} height={size[1]} /> : null}
        <CallTiles
          info={info}
          view={view}
          planned={planned}
          size={size}
          flip={flip}
          phone={calling}
          compact={false}
          onLayout={onLayout}
          preview={preview}
        />
      </View>
      <Paging planned={planned} />
      <CallControls info={info} onChat={useShowChat(info)} />
    </SafeAreaView>
  );
}

/**
 * A phone's video call (FaceTime, WhatsApp, Meet): the video fills the stage edge to edge, down
 * under the home indicator; the controls float at the bottom, and a tap on the video hides or
 * shows them (a long press pins a tile). The self-view keeps clear of the controls.
 */
function PhoneVideoStage({ info, view, flip }: StageProps) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  // The header floats on glass over the stage (iOS 26): tiles and the self-view keep below it.
  const top = Math.max(useHeaderInset(), GLASS_HEADERS ? insets.top : 0);
  const speaker = useCallAudio();
  const reader = useScreenReader();
  const [chrome, setChrome] = useState(true);
  const [controlsHeight, setControlsHeight] = useState(0);
  const shown = chrome || reader;

  const reserve = useMemo<Reserve>(
    () => ({
      top,
      left: insets.left,
      right: insets.right,
      bottom: insets.bottom + (shown ? controlsHeight : 0),
      paging: shown,
    }),
    [top, shown, controlsHeight, insets.bottom, insets.left, insets.right],
  );

  const { planned, size, onLayout, preview } = useCallPlan(info, view, speaker, false, reserve);

  const status = stageStatus(info);
  const chat = useShowChat(info);
  // A page may lose its last remote tile while the toolbar is hidden. Restore
  // both the buttons and the reserved space when no tap can bring them back.
  const controls = shown || !canToggleControls(planned, size, flip);

  if (controls && !shown) setChrome(true);
  // A full-bleed camera extends behind the header. Its fit action belongs in the header menu.
  const main = planned.tiles[0];

  const fit =
    main && fillsStage(main.rect, size) && !main.key.screen && videoOf(info, main.key) !== null
      ? main.key
      : undefined;

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]} testID="call-stage">
      <Header info={info} view={view} flip={flip && !switchableSelf(planned, size)} fit={fit} />
      <CallTiles
        info={info}
        view={view}
        planned={planned}
        size={size}
        flip={flip}
        showControls={controls}
        compact={false}
        onLayout={onLayout}
        preview={preview}
        onTilePress={() => setChrome((on) => !on)}
        phone
      />
      {status ? (
        <View pointerEvents="none" style={[styles.floatingStatus, { top: 12 + top }]}>
          <Text
            testID="call-status"
            style={[
              font.body,
              styles.pill,
              { color: palette.text, backgroundColor: palette.surface },
            ]}
            numberOfLines={1}
          >
            {status}
          </Text>
        </View>
      ) : null}
      {controls ? (
        <View
          testID="call-floating-controls"
          style={[
            styles.floatingControls,
            { paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right },
          ]}
        >
          <Paging planned={planned} floating />
          {/* The controls alone are measured: the planner keeps room for the paging row. */}
          <View
            onLayout={(event) => {
              const height = Math.round(event.nativeEvent.layout.height);
              setControlsHeight((old) => (old === height ? old : height));
            }}
          >
            <CallControls info={info} onChat={chat} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const LAYOUTS: ReadonlyArray<{ layout: CallLayout; label: Key; testID: string }> = [
  { layout: { type: 'Auto' }, label: 'call.layout_auto', testID: 'call-layout-auto' },
  { layout: { type: 'Grid' }, label: 'call.layout_grid', testID: 'call-layout-grid' },
  { layout: { type: 'Focus', pin: null }, label: 'call.layout_focus', testID: 'call-layout-focus' },
];

/**
 * The header's buttons: back to where the user was (the call keeps running), and the call layout
 * menu: Auto, Grid and Focus (following the speaker) for a video call, the current one checked;
 * hide or show self-view.
 */
function Header({ info, view, flip, fit }: StageProps & { fit?: CallTile }) {
  const video = showsVideo(info);
  const full = fit && showsFullVideo(info, view, fit, {}, true);
  const store = useAppStore();
  const router = useRouter();
  const palette = usePalette();
  const down = useToolbarIcon('chevronDown', palette.text);
  const more = useToolbarIcon('more', palette.text);
  const camera = useToolbarIcon('flipCamera', palette.text);
  const crop = useToolbarIcon(full ? 'cropVideo' : 'fullVideo', palette.text);
  const self = useToolbarIcon(view.showSelf ? 'eyeOff' : 'eye', palette.text);

  // Android needs the rendered Material icons before it can build a toolbar item.
  if (!down || !more) return null;

  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon={down}
          accessibilityLabel={t('mobile.calls.minimize')}
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu
          icon={more}
          accessibilityLabel={t('mobile.calls.options')}
          title={t('mobile.calls.options')}
        >
          {flip ? (
            <Stack.Toolbar.MenuAction icon={camera} onPress={() => void switchCamera(store)}>
              {t('mobile.calls.flip_camera')}
            </Stack.Toolbar.MenuAction>
          ) : null}
          {fit ? (
            <Stack.Toolbar.MenuAction icon={crop} onPress={() => toggleCallFit(store, fit, true)}>
              {full ? t('call.crop_video') : t('call.full_video')}
            </Stack.Toolbar.MenuAction>
          ) : null}
          <Stack.Toolbar.Menu inline hidden={!video} title={t('call.layout')}>
            {LAYOUTS.map((choice) => (
              <Stack.Toolbar.MenuAction
                key={choice.testID}
                isOn={choice.layout.type === view.layout.type}
                subtitle={choice.layout.type === 'Focus' ? t('call.follow_speaker') : undefined}
                onPress={() => setCallLayout(store, choice.layout)}
              >
                {t(choice.label)}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.MenuAction icon={self} onPress={() => toggleCallSelf(store)}>
            {view.showSelf ? t('call.hide_self') : t('call.show_self')}
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  outgoing: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 36, gap: 10 },
  name: { textAlign: 'center' },
  status: { textAlign: 'center', paddingHorizontal: 16, paddingTop: 4 },
  stage: { flex: 1, paddingHorizontal: 12, paddingTop: 12 },
  floatingStatus: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  pill: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, overflow: 'hidden' },
  floatingControls: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
