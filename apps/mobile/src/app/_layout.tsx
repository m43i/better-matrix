// The root: the store, the theme and every route with how it is presented. Screens push on a
// native stack; actions open as native sheets (iOS form sheets, Android bottom sheets), and the
// call, a running widget, the location map and the attachment preview cover the screen. Signed
// out, only sign-in is reachable.

import {
  DarkTheme,
  DefaultTheme,
  type NativeStackNavigationOptions,
  Stack,
  ThemeProvider,
} from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as Linking from 'expo-linking';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { bootDemo } from '../demo/boot';
import { demoScene } from '../demo/link';
import { DemoNavigation } from '../demo/navigation';
import type { SceneName } from '../demo/scenes';
import { boot } from '../engine/boot';
import { runningStore } from '../engine/notifications';
import { t } from '../i18n';
import { StoreProvider, useStore } from '../state/react';
import { isCalling } from '../state/callView';
import { callStageTitle } from '../state/selectors';
import type { Store } from '../state/store';
import { VerificationPrompt } from '../ui/accounts/VerificationPrompt';
import { Rings } from '../ui/call/Rings';
import { LinkOpener } from '../ui/links/LinkOpener';
import { Notices } from '../ui/Notices';
import { ScannerPlaceholder } from '../ui/qr/QrScanner';
import { headerOptions, solidHeader } from '../ui/shell/header';
import { PaletteProvider, usePalette } from '../ui/theme';

void SplashScreen.preventAutoHideAsync();

/**
 * Sheets for actions: half height first, full on a drag, like Slack's message actions. iOS draws
 * its own sheet, with the system's corner radius and, on iOS 26, its glass behind content kept
 * clear (`palette.sheet`); Android's bottom sheet takes the app's rounding.
 */
function sheetOptions(background: string): NativeStackNavigationOptions {
  return {
    presentation: 'formSheet',
    sheetAllowedDetents: [0.5, 1],
    sheetGrabberVisible: true,
    ...(Platform.OS === 'android' ? { sheetCornerRadius: 16 } : null),
    contentStyle: { backgroundColor: background },
    headerShown: false,
  };
}

function Routes({ scene }: { scene: SceneName | null }) {
  const palette = usePalette();
  const started = useStore((s) => s.started);
  const restoring = useStore((s) => s.restoring.length > 0);
  const signedIn = useStore((s) => s.accounts.length > 0);

  const callTitle = useStore((s) =>
    isCalling(s.call)
      ? t(s.call.current?.video ? 'call.card.video' : 'call.card.voice')
      : callStageTitle(s),
  );

  // Launch is over once the engine said what it restores and the first account (if any) is back.
  const ready = started && (signedIn || !restoring);
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  const base = palette.dark ? DarkTheme : DefaultTheme;
  const sheet = sheetOptions(palette.sheet);

  /** Sheets that fit their content (menus). */
  const fittedSheet: NativeStackNavigationOptions = {
    ...sheet,
    sheetAllowedDetents: 'fitToContents',
  };

  const theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: palette.accent,
      background: palette.bg,
      card: palette.bg,
      text: palette.text,
      border: palette.divider,
      notification: palette.mention,
    },
  };

  if (!ready) return null;

  return (
    <ThemeProvider value={theme}>
      <StatusBar style={palette.dark ? 'light' : 'dark'} />
      <Stack screenOptions={headerOptions(palette)}>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: t('app.name') }} />
          <Stack.Screen name="room/[account]/[roomId]" />
          <Stack.Screen name="thread/[account]/[roomId]/[root]" />
          <Stack.Screen name="room-info/[account]/[roomId]" />
          <Stack.Screen name="room-people" />
          <Stack.Screen name="room-threads" />
          <Stack.Screen name="room-files" />
          <Stack.Screen name="room-search" />
          <Stack.Screen name="account-menu" options={fittedSheet} />
          <Stack.Screen name="status-message" options={{ presentation: 'modal' }} />
          <Stack.Screen name="room-menu" options={fittedSheet} />
          <Stack.Screen name="invitation" options={fittedSheet} />
          <Stack.Screen name="message-actions" options={sheet} />
          <Stack.Screen name="attachment-actions" options={fittedSheet} />
          <Stack.Screen name="forward-message" options={{ presentation: 'modal' }} />
          <Stack.Screen name="pinned-messages" />
          <Stack.Screen name="room-log" />
          <Stack.Screen name="drafts" />
          {/* Swiping right marks a card read, so on iOS only the back button leaves. */}
          <Stack.Screen name="catch-up" options={{ gestureEnabled: false }} />
          <Stack.Screen name="saved-messages" />
          <Stack.Screen name="widgets" />
          <Stack.Screen
            name="widget"
            options={{ presentation: 'fullScreenModal', ...solidHeader(palette) }}
          />
          <Stack.Screen name="add-widget" options={{ presentation: 'modal' }} />
          <Stack.Screen name="event-source" options={sheet} />
          <Stack.Screen name="typst-source" options={sheet} />
          <Stack.Screen name="emoji" options={sheet} />
          <Stack.Screen name="save-emoji" options={sheet} />
          <Stack.Screen name="member" options={fittedSheet} />
          <Stack.Screen name="readers" options={sheet} />
          <Stack.Screen name="reactors" options={sheet} />
          <Stack.Screen name="link" options={fittedSheet} />
          <Stack.Screen name="new-poll" options={{ presentation: 'modal' }} />
          <Stack.Screen name="edit-history" options={sheet} />
          <Stack.Screen name="stickers" options={{ ...sheet, sheetAllowedDetents: [0.6, 1] }} />
          <Stack.Screen name="packs" />
          <Stack.Screen name="pack" />
          <Stack.Screen name="pack-image" options={{ ...sheet, sheetAllowedDetents: [0.75, 1] }} />
          <Stack.Screen name="new-pack" options={{ presentation: 'modal' }} />
          <Stack.Screen
            name="location-map"
            options={{
              presentation: 'fullScreenModal',
              headerBackVisible: false,
              ...solidHeader(palette),
            }}
          />
          <Stack.Screen name="location" options={{ ...sheet, sheetAllowedDetents: [0.75, 1] }} />
          <Stack.Screen name="schedule" options={fittedSheet} />
          <Stack.Screen name="scheduled" options={sheet} />
          <Stack.Screen name="new-chat" options={{ presentation: 'modal' }} />
          <Stack.Screen name="new-room" options={{ presentation: 'modal' }} />
          <Stack.Screen name="new-space" options={{ presentation: 'modal' }} />
          <Stack.Screen name="report" options={{ presentation: 'modal' }} />
          <Stack.Screen name="room-settings/[account]/[roomId]" />
          <Stack.Screen name="room-permissions" />
          <Stack.Screen name="space-menu" options={fittedSheet} />
          <Stack.Screen name="space-rooms" />
          <Stack.Screen name="leave-space" options={{ presentation: 'modal' }} />
          <Stack.Screen name="invite" options={{ presentation: 'modal' }} />
          <Stack.Screen name="settings" options={{ headerShown: false }} />
          <Stack.Screen name="verify" options={{ ...sheet, sheetAllowedDetents: [0.75, 1] }} />
          <Stack.Screen name="recovery" options={{ presentation: 'modal' }} />
          <Stack.Screen name="link-device" options={{ presentation: 'modal' }} />
          <Stack.Screen
            name="preview"
            options={{ presentation: 'fullScreenModal', headerShown: false, animation: 'fade' }}
          />
          {/* The call stage's header is here, shown and titled from the first frame. Shown later
              by the screen, iOS (which puts a modal's header in a stack of its own) remounts the
              screen and draws the header before the title arrives, so it read "call". */}
          <Stack.Screen
            name="call"
            options={{
              presentation: 'fullScreenModal',
              headerShown: true,
              title: callTitle,
              headerTintColor: palette.text,
              headerShadowVisible: false,
            }}
          />
        </Stack.Protected>
        <Stack.Screen
          name="sign-in"
          options={{
            headerShown: false,
            presentation: signedIn ? 'fullScreenModal' : 'card',
            animation: signedIn ? 'default' : 'none',
          }}
        />
      </Stack>
      <Rings />
      <VerificationPrompt />
      <Notices />
      <LinkOpener />
      {scene ? <DemoNavigation scene={scene} /> : null}
    </ThemeProvider>
  );
}

interface App {
  store: Store;
  /** The demo scene on screen, in a dev build opened with `bettermatrix://demo/<scene>`. */
  scene: SceneName | null;
  /** Bumped per scene, so a new scene starts from fresh screens. */
  generation: number;
}

function launch(): App {
  const scene = __DEV__ ? demoScene(Linking.getLinkingURL()) : null;

  return scene
    ? { store: bootDemo(scene), scene, generation: 0 }
    : { store: runningStore() ?? boot(), scene: null, generation: 0 };
}

export default function RootLayout() {
  const [app, setApp] = useState(launch);
  // Dev builds switch scenes while running: `adb shell am start -d bettermatrix://demo/<scene>`.
  useEffect(() => {
    if (!__DEV__) return;

    const subscription = Linking.addEventListener('url', ({ url }) => {
      const scene = demoScene(url);

      if (scene)
        setApp((current) => ({
          store: bootDemo(scene),
          scene,
          generation: current.generation + 1,
        }));
    });

    return () => subscription.remove();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <StoreProvider store={app.store}>
          <PaletteProvider>
            {/* Demo scenes have no camera to point at a code. */}
            <ScannerPlaceholder value={app.scene !== null}>
              <Routes key={app.generation} scene={app.scene} />
            </ScannerPlaceholder>
          </PaletteProvider>
        </StoreProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
