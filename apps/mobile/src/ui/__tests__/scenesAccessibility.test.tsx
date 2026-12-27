// Every demo scene's screens, opened with the app's own router and read as a screen reader meets
// them (ADR 0014).

import '../../test/native';

import { router, Stack } from 'expo-router';
import { act, renderRouter, within } from 'expo-router/testing-library';
import type { ReactNode } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import type { TestInstance } from 'test-renderer';

import { DM_GRACE } from '../../demo/fixtures';
import { bootDemo } from '../../demo/boot';
import { isScene, type Scene, scenes } from '../../demo/scenes';
import { StoreProvider } from '../../state/react';
import { audit } from '../../test/audit';
import { PaletteProvider } from '../theme';

interface Files {
  readdirSync(directory: string, options: { recursive: true }): string[];
}

/**
 * Every route by its file, but the root, which starts the engine: a plain stack stands in for it.
 * A `+` file is none.
 */
const routes = Object.fromEntries(
  jest
    .requireActual<Files>('node:fs')
    .readdirSync('src/app', { recursive: true })
    .filter((file) => file.endsWith('.tsx'))
    .map((file) => file.replace('.tsx', ''))
    .map((file) => [file, file === '_layout' ? () => <Stack /> : require(`../../app/${file}`)]),
);

const PHONE = { x: 0, y: 0, width: 390, height: 844 };

/** Gives every view that asks for its size a phone's, as the native layout would. */
function layOut(node: TestInstance) {
  node.props.onLayout?.({ nativeEvent: { layout: PHONE } });

  for (const child of node.children) if (child instanceof Object) layOut(child);
}

/** The screens of scene `name`, settled. */
async function open(name: keyof typeof scenes) {
  const scene: Scene = scenes[name];
  const store = bootDemo(name, async () => '/picture.png');
  const steps = scene.routes instanceof Function ? scene.routes() : (scene.routes ?? []);

  const wrapper = ({ children }: { children: ReactNode }) => (
    <StoreProvider store={store}>
      <GestureHandlerRootView>
        <KeyboardProvider>
          <PaletteProvider>{children}</PaletteProvider>
        </KeyboardProvider>
      </GestureHandlerRootView>
    </StoreProvider>
  );

  const screen = await renderRouter(routes, { wrapper });
  // The router's renderer stops the clock, which the demo engine answers by.
  await act(() => jest.advanceTimersByTimeAsync(20));
  jest.useRealTimers();

  for (const href of steps) await act(() => router.push(href));

  await act(() => layOut(screen.container));
  // The demo engine answers what the screens asked.
  await act(() => new Promise((done) => setTimeout(done, 20)));

  return screen;
}

it.each(Object.keys(scenes).filter(isScene))(
  '%s should be clear to a screen reader',
  async (name) => {
    const screen = await open(name);
    expect(audit(screen.container)).toEqual([]);
    await screen.unmount();
  },
);

it('a bubble that holds its thread should not have its words said twice', async () => {
  const screen = await open('room-bubbles');
  const [footer] = screen.getAllByTestId(/^thread-footer-/);
  const root = footer?.props.testID.replace('thread-footer-', '');
  // Who and when, at its time; the words are read on their own.
  const heading = within(screen.getByTestId(`bubble-${root}`)).getByLabelText(/, \d\d:\d\d/);
  expect(heading.props.accessibilityLabel).toMatch(/^[^,]+, \d\d:\d\d, Offline, Pinned$/);
  await screen.unmount();
});

it('a bubble that is no control should be passed by, as Android keeps its last label', async () => {
  const screen = await open('room-bubbles');
  const [footer] = screen.getAllByTestId(/^thread-footer-/);
  const root = footer?.props.testID.replace('thread-footer-', '');
  expect(screen.getByTestId(`bubble-${root}`).props.importantForAccessibility).toBe('no');
  await screen.unmount();
});

it('a direct chat should show the status emoji and read the full presence', async () => {
  const screen = await open('dms');

  for (const row of screen.getAllByTestId(`room-${DM_GRACE}`)) {
    expect(within(row).getByText('🎧')).toBeTruthy();
    expect(row.props.accessibilityLabel).toContain('Online · 🎧 Writing release notes');
  }

  await screen.unmount();
});

it('Home should name the number of drafts beside Saved', async () => {
  const screen = await open('home-drafts');
  const drafts = screen.getByTestId('home-drafts');
  expect(drafts.props.accessibilityLabel).toBe('Drafts, 2');
  expect(within(drafts).getByLabelText('Drafts (2)')).toBeTruthy();
  await screen.unmount();
});
