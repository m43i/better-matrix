// The call plan on screen (the desktop's `ui::call::stage` viewport): every planned tile at its
// rectangle, the participant strip's divider, swiping between pages, and the paging row. Both
// the full stage (`app/call.tsx`) and the compact stage over the chat (`CompactCall`) draw with
// it; on a phone's full video stage (`phone`) tiles reach the edges, the self-view floats where
// it is dragged, and a face shows under each video until its frames come. Only planned tiles
// mount, and only a mounted `CallVideoView` watches its video, so hidden pages and a hidden
// self-view convert no frames (ADR 0010).

import type { CallInfo } from '@better-matrix/matrix-native/types';
import { type ReactNode, useLayoutEffect, useMemo, useState } from 'react';
import {
  type LayoutChangeEvent,
  PanResponder,
  type PanResponderInstance,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useCamera } from '../../engine/callMedia';
import { CallVideoView } from '../../../modules/call-media';
import { t } from '../../i18n';
import {
  moveSelfView,
  pageCall,
  pinCallTile,
  setCallStrip,
  switchCamera,
  toggleCallFit,
} from '../../state/actions/calls';
import {
  type CallPlan,
  type CallTile,
  type PlacedTile,
  sameTile,
  tileId,
} from '../../state/callLayout';
import {
  type CallView,
  callVideo,
  clampStrip,
  planCall,
  isCalling,
  outgoingPlan,
  showsFullVideo,
  withStrip,
} from '../../state/callView';
import { fillsStage, nearestCorner, type Reserve } from '../../state/phoneCallPlan';
import type { Store } from '../../state/store';
import { useAppStore, useStore } from '../../state/react';
import { account as accountOf, directPartner, room } from '../../state/selectors';
import { font } from '../../theme/palette';
import { offers } from '../a11y';
import { Avatar } from '../Avatar';
import { IconButton } from '../components';
import { Icon } from '../icons';
import { usePalette } from '../theme';
import { describeTile, switchableSelf, type Tile } from './stage';

/** The size of a face on a voice call's stage, at most. */
const FACE = 96;

/** How far a swipe goes before it turns the page. */
const SWIPE = 48;

/**
 * The plan for a viewport the caller measures with `onLayout`; `preview` shows a strip being
 * dragged. `phone` is a phone's full stage and what its self-view keeps clear of.
 */
export function useCallPlan(
  info: CallInfo,
  view: CallView,
  speaker: string | null,
  compact: boolean,
  phone: Reserve | null = null,
) {
  const [size, setSize] = useState<[number, number]>([0, 0]);
  const [dragged, preview] = useState<number | null>(null);
  const aspects = useStore((s) => s.call.aspects);

  const calling = useStore((s) => !compact && isCalling(s.call));

  const planned = useMemo(
    () =>
      calling
        ? outgoingPlan(info, view, size, aspects)
        : planCall(
            info,
            dragged === null ? view : withStrip(view, dragged),
            size,
            speaker,
            compact,
            aspects,
            phone,
          ),
    [calling, info, view, dragged, size, speaker, compact, aspects, phone],
  );

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((old) =>
      Math.abs(old[0] - width) < 0.5 && Math.abs(old[1] - height) < 0.5 ? old : [width, height],
    );
  };

  return { planned, size, onLayout, preview };
}

export function CallTiles({
  info,
  view,
  planned,
  size,
  flip = false,
  showControls = true,
  compact,
  onLayout,
  preview,
  onTilePress,
  phone = false,
}: {
  info: CallInfo;
  view: CallView;
  planned: CallPlan;
  size: [number, number];
  flip?: boolean;
  showControls?: boolean;
  compact: boolean;
  onLayout: (event: LayoutChangeEvent) => void;
  preview: (strip: number | null) => void;
  /**
   * Instead of pinning the tile (the compact stage opens the full one; a phone's full stage
   * shows or hides its controls, and a long press pins).
   */
  onTilePress?: () => void;
  /** A phone's full stage: edge to edge, the self-view dragged between corners. */
  phone?: boolean;
}) {
  const store = useAppStore();
  const video = callVideo(info);
  const [swipe] = useState(() => new CallSwipe(store, planned));
  useLayoutEffect(() => swipe.update(planned), [swipe, planned]);
  const aspects = useStore((s) => s.call.aspects);

  const camera = useCamera();

  const oneToOne = useStore(
    (s) => info.via === 'Direct' || !!directPartner(room(s, info.account, info.room_id)),
  );

  const self = flip && !compact ? switchableSelf(planned, size) : undefined;
  const [expanded, setOpened] = useState(false);

  if (expanded && !self) setOpened(false);

  const pin = view.layout.type === 'Focus' ? view.layout.pin : null;

  return (
    <View
      testID="call-viewport"
      style={styles.viewport}
      onLayout={onLayout}
      {...swipe.responder.panHandlers}
    >
      {planned.tiles.map((placed) => {
        const tile = describeTile(info, placed.key);
        const pinIt = video ? () => pinCallTile(store, placed.key) : undefined;
        const ownPreview = placed === self;

        const press = ownPreview
          ? () => setOpened(!expanded)
          : expanded
            ? () => setOpened(false)
            : (onTilePress ?? pinIt);

        const Place = tile.own && placed.inset ? SelfViewPlace : PlacedView;

        return (
          <Place
            key={tileId(placed.key)}
            placed={placed}
            size={size}
            expanded={ownPreview && expanded && oneToOne && info.participants.length <= 1}
            draggable={phone && placed.inset}
          >
            {video ? (
              <VideoTile
                info={info}
                tile={tile}
                callTile={placed.key}
                rect={placed.rect}
                inset={placed.inset}
                bleed={phone && fillsStage(placed.rect, size)}
                full={showsFullVideo(info, view, placed.key, aspects, phone)}
                mirror={tile.own && !camera?.startsWith('back')}
                expanded={ownPreview ? expanded : undefined}
                onFlip={() => {
                  setOpened(false);
                  void switchCamera(store);
                }}
                showControls={showControls}
                pinned={pin !== null && sameTile(pin, placed.key)}
                compact={compact}
                phone={phone}
                onPress={press}
                onLongPress={phone || ownPreview ? pinIt : undefined}
              />
            ) : (
              <VoiceTile info={info} tile={tile} rect={placed.rect} onPress={onTilePress} />
            )}
          </Place>
        );
      })}
      {planned.divider && !compact ? (
        <Divider
          rect={planned.divider}
          beside={planned.stripBeside}
          size={size}
          strip={view.strip}
          preview={preview}
        />
      ) : null}
    </View>
  );
}

interface PlaceProps {
  placed: PlacedTile;
  size: [number, number];
  children: ReactNode;
  expanded: boolean;
  draggable: boolean;
}

function PlacedView({ placed, children }: PlaceProps) {
  const [x, y, w, h] = placed.rect;

  return (
    <View style={{ position: 'absolute', left: x, top: y, width: w, height: h }}>{children}</View>
  );
}

/** The preview grows towards the inside of the stage, keeping its corner clear of the bars.
 * Dragging and scaling share one transform so the enlarged part also takes taps. */
function SelfViewPlace({ placed, size, expanded, draggable, children }: PlaceProps) {
  const store = useAppStore();
  const [x, y, w, h] = placed.rect;
  const left = x + w / 2 < size[0] / 2;
  const top = y + h / 2 < size[1] / 2;
  const still = useReducedMotion();
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  const zoom = expanded ? 1.22 : 1;

  const transform = useAnimatedStyle(() => ({
    transform: [
      { translateX: dx.get() },
      { translateY: dy.get() },
      {
        scale: still
          ? zoom
          : withSpring(zoom, { duration: 400, dampingRatio: 1, overshootClamping: true }),
      },
    ],
  }));

  const drop = (horizontal: number, vertical: number) => {
    moveSelfView(store, nearestCorner([x + w / 2 + horizontal, y + h / 2 + vertical], size));
    dx.set(0);
    dy.set(0);
  };

  const pan = Gesture.Pan()
    .enabled(draggable)
    .minDistance(6)
    .onUpdate((event) => {
      dx.set(event.translationX);
      dy.set(event.translationY);
    })
    .onFinalize((event, success) => {
      if (success) scheduleOnRN(drop, event.translationX, event.translationY);
      else {
        dx.set(0);
        dy.set(0);
      }
    });

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        testID="call-self-view"
        style={[
          styles.selfView,
          {
            left: x,
            top: y,
            width: w,
            height: h,
            zIndex: 1,
            transformOrigin: [left ? 0 : w, top ? 0 : h, 0],
          },
          transform,
        ]}
      >
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * One surface: shared screens show their whole image, cameras Full video or Fill tile. The face
 * lies under the video, so a camera whose frames haven't come yet shows who it is.
 */
function VideoTile({
  info,
  tile,
  callTile,
  rect,
  inset,
  bleed,
  full,
  mirror,
  expanded,
  onFlip,
  showControls,
  pinned,
  compact,
  phone,
  onPress,
  onLongPress,
}: {
  info: CallInfo;
  tile: Tile;
  callTile: CallTile;
  rect: PlacedTile['rect'];
  inset: boolean;
  /** The whole stage, edge to edge: no corners, and no name (the header says it). */
  bleed: boolean;
  /** Full video (the whole frame) rather than filling the tile. */
  full: boolean;
  mirror: boolean;
  expanded?: boolean;
  onFlip: () => void;
  showControls: boolean;
  pinned: boolean;
  compact: boolean;
  phone: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
}) {
  const store = useAppStore();
  const palette = usePalette();
  const [, , w, h] = rect;
  const video = tile.video;

  // A fit button on a tile too small to see it would cover the face.
  const fit =
    !expanded &&
    showControls &&
    !bleed &&
    !tile.screen &&
    video !== null &&
    !compact &&
    !inset &&
    w >= 120 &&
    h >= 80;

  const face = Math.min(Math.max(Math.min(w, h) * 0.4, 24), bleed ? 128 : 72);

  const focus = t('call.focus_on', { name: tile.name });
  // Over the chat a tile opens the call instead (`CompactCall`).
  const hint = compact ? t('call.show_stage') : focus;

  return (
    // The fit button stands beside the tile, over it: a screen reader reaches no control that is
    // inside another.
    <View style={styles.tileFrame}>
      <Pressable
        testID={`call-${tile.key}`}
        accessibilityRole={onPress ? 'button' : 'text'}
        accessibilityLabel={tile.muted ? `${tile.name}, ${t('call.muted')}` : tile.name}
        accessibilityHint={
          expanded === false
            ? t('mobile.calls.show_switch')
            : onPress && !onLongPress
              ? hint
              : undefined
        }
        accessibilityState={{ selected: pinned, expanded }}
        {...(onLongPress ? offers({ longpress: { label: focus, run: onLongPress } }) : null)}
        disabled={!onPress && !onLongPress}
        onPress={onPress}
        onLongPress={onLongPress}
        style={[
          styles.tile,
          bleed ? styles.bleed : null,
          inset ? { borderWidth: 1, borderColor: palette.divider } : null,
        ]}
      >
        <View style={styles.tileFace}>
          <TileAvatar info={info} tile={tile} size={face} />
        </View>
        {video !== null && CallVideoView ? (
          <CallVideoView
            // A new call numbers its videos afresh: a new view for each.
            key={`${info.call}-${video}`}
            video={video}
            contain={full}
            mirror={mirror}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        {w >= 72 && !bleed && !expanded && !(phone && inset) ? (
          <View style={[styles.tileLabel, { maxWidth: Math.max(w - 20, 0) }]}>
            <Text style={[font.meta, styles.white]} numberOfLines={1}>
              {tile.name}
            </Text>
            {tile.muted ? <Icon name="micOff" size={12} color="#ffffff" /> : null}
          </View>
        ) : null}
      </Pressable>
      {expanded ? (
        <View style={styles.flip}>
          <IconButton
            testID="call-flip"
            icon="flipCamera"
            label={t('mobile.calls.flip_camera')}
            color="#ffffff"
            background="#00000099"
            size={40}
            onPress={onFlip}
          />
        </View>
      ) : null}
      {fit ? (
        <View style={styles.fit}>
          <IconButton
            testID={`call-${tile.key}-fit`}
            icon={full ? 'cropVideo' : 'fullVideo'}
            label={full ? t('call.crop_video') : t('call.full_video')}
            color="#ffffff"
            background="#00000080"
            size={32}
            onPress={() => toggleCallFit(store, callTile, phone)}
          />
        </View>
      ) : null}
    </View>
  );
}

/** A voice call's face. */
function VoiceTile({
  info,
  tile,
  rect,
  onPress,
}: {
  info: CallInfo;
  tile: Tile;
  rect: PlacedTile['rect'];
  onPress?: () => void;
}) {
  const palette = usePalette();
  const [, , w, h] = rect;
  const size = Math.max(Math.min(FACE, w - 16, h - 40), 24);

  return (
    <Pressable
      testID={`call-face-${tile.key}`}
      disabled={!onPress}
      onPress={onPress}
      accessible
      accessibilityRole={onPress ? 'button' : 'text'}
      style={styles.face}
    >
      <TileAvatar info={info} tile={tile} size={size} />
      <View style={[styles.faceName, { maxWidth: Math.min(w, 160) }]}>
        <Text style={[font.bodyStrong, { color: palette.text, flexShrink: 1 }]} numberOfLines={1}>
          {tile.name}
        </Text>
        {tile.muted ? (
          <View accessibilityLabel={t('call.muted')}>
            <Icon name="micOff" size={14} color={palette.textMuted} />
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

export function TileAvatar({ info, tile, size }: { info: CallInfo; tile: Tile; size: number }) {
  const own = useStore((s) => accountOf(s, info.account)?.summary);

  if (tile.person) {
    return (
      <Avatar
        account={info.account}
        id={tile.person.id}
        name={tile.person.name}
        media={tile.person.avatar}
        size={size}
      />
    );
  }

  return (
    <Avatar
      account={info.account}
      id={info.account}
      name={own?.display_name ?? info.account}
      media={own?.avatar}
      size={size}
    />
  );
}

/** The participant strip's edge: drag it (or adjust it with a screen reader) within 18–40%. */
function Divider({
  rect,
  beside,
  size,
  strip,
  preview,
}: {
  rect: [number, number, number, number];
  beside: boolean;
  size: [number, number];
  strip: number;
  preview: (strip: number | null) => void;
}) {
  const store = useAppStore();
  const palette = usePalette();
  const [drag] = useState(() => new StripDrag(store, { beside, size, strip, preview }));
  useLayoutEffect(
    () => drag.update({ beside, size, strip, preview }),
    [drag, beside, size, strip, preview],
  );

  const [x, y, w, h] = rect;

  return (
    <View
      testID="call-divider"
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={t('call.resize_strip')}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) =>
        setCallStrip(store, strip + (event.nativeEvent.actionName === 'increment' ? 0.02 : -0.02))
      }
      hitSlop={10}
      style={[styles.divider, { left: x, top: y, width: w, height: h }]}
      {...drag.responder.panHandlers}
    >
      <View
        style={[
          { backgroundColor: palette.divider, borderRadius: 2 },
          beside ? { width: 3, height: 32 } : { width: 32, height: 3 },
        ]}
      />
    </View>
  );
}

/** A swipe keeps its native responder while reading the latest committed plan on release. */
class CallSwipe {
  readonly responder: PanResponderInstance;

  constructor(
    store: Store,
    private planned: CallPlan,
  ) {
    this.responder = PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        this.planned.pages > 1 &&
        Math.abs(gesture.dx) > 16 &&
        Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
      onPanResponderRelease: (_, gesture) => {
        if (Math.abs(gesture.dx) >= SWIPE && this.planned.pages > 1)
          pageCall(store, this.planned, gesture.dx < 0);
      },
    });
  }

  update(planned: CallPlan): void {
    this.planned = planned;
  }
}

interface StripPosition {
  beside: boolean;
  size: [number, number];
  strip: number;
  preview: (strip: number | null) => void;
}

/** Native dragging survives the preview renders it causes; updates arrive after each commit. */
class StripDrag {
  readonly responder: PanResponderInstance;

  constructor(
    store: Store,
    private position: StripPosition,
  ) {
    this.responder = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, gesture) =>
        this.position.preview(this.dragged(gesture.dx, gesture.dy)),
      onPanResponderRelease: (_, gesture) => {
        setCallStrip(store, this.dragged(gesture.dx, gesture.dy));
        this.position.preview(null);
      },
      onPanResponderTerminate: () => this.position.preview(null),
    });
  }

  update(position: StripPosition): void {
    this.position = position;
  }

  private dragged(dx: number, dy: number): number {
    const {
      beside,
      size: [width, height],
      strip,
    } = this.position;

    return clampStrip(strip - (beside ? dx : dy) / Math.max(beside ? width : height, 1));
  }
}

/**
 * The pages of a crowded call: previous, where it is, next. `floating` over a phone's video, on a
 * surface of its own and only while there are pages.
 */
export function Paging({
  planned,
  compact = false,
  floating = false,
}: {
  planned: CallPlan;
  compact?: boolean;
  floating?: boolean;
}) {
  const store = useAppStore();
  const palette = usePalette();

  if (planned.pages <= 1) return compact || floating ? null : <View style={styles.paging} />;
  const size = compact ? 32 : 36;

  return (
    <View
      testID="call-paging"
      style={[
        styles.paging,
        compact ? styles.pagingCompact : null,
        floating ? [styles.pagingFloating, { backgroundColor: palette.surface }] : null,
      ]}
    >
      <IconButton
        testID="call-page-previous"
        icon="chevronLeft"
        label={t('call.previous_page')}
        color={planned.page === 0 ? palette.textMuted : palette.text}
        size={size}
        onPress={() => pageCall(store, planned, false)}
      />
      <Text style={[font.meta, { color: palette.textMuted }]}>
        {t('call.page', { page: planned.page + 1, pages: planned.pages })}
      </Text>
      <IconButton
        testID="call-page-next"
        icon="chevronRight"
        label={t('call.next_page')}
        color={planned.page + 1 >= planned.pages ? palette.textMuted : palette.text}
        size={size}
        onPress={() => pageCall(store, planned, true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: { flex: 1, overflow: 'hidden' },
  tileFrame: { flex: 1 },
  tile: { flex: 1, borderRadius: 14, overflow: 'hidden', backgroundColor: '#0000008c' },
  bleed: { borderRadius: 0 },
  selfView: {
    position: 'absolute',
    borderRadius: 14,
    // Android draws an elevation's shadow from the view's own background.
    backgroundColor: '#000000',
    shadowColor: '#000000',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  tileFace: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileLabel: {
    position: 'absolute',
    left: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 26,
    paddingHorizontal: 10,
    borderRadius: 13,
    backgroundColor: '#00000080',
  },
  white: { color: '#ffffff', flexShrink: 1 },
  fit: { position: 'absolute', top: 6, right: 6 },
  flip: { position: 'absolute', bottom: 6, right: 6 },
  face: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  faceName: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  divider: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  paging: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  pagingCompact: { height: 36, gap: 4 },
  pagingFloating: { alignSelf: 'center', borderRadius: 20, paddingHorizontal: 4 },
});
