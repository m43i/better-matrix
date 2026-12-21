// A notice is said once, whichever windows show it (ADR 0014).

import '../../test/native';

import { detachedEngine } from '@better-matrix/matrix-native/client';
import { render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { StoreProvider } from '../../state/react';
import { Store } from '../../state/store';
import { ModalNotices, Notices } from '../Notices';
import { PaletteProvider } from '../theme';

it('a notice over an open window on Android should be said once', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions');
  const store = new Store(detachedEngine().engine);
  store.update((s) => ({ ...s, notices: [{ id: 1, message: 'Couldn’t save', account: null }] }));

  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, right: 0, bottom: 0, left: 0 },
      }}
    >
      <StoreProvider store={store}>
        <PaletteProvider>
          <Notices />
          <ModalNotices />
        </PaletteProvider>
      </StoreProvider>
    </SafeAreaProvider>,
  );

  expect(screen.getAllByText('Couldn’t save')).toHaveLength(2);
  expect(said).toHaveBeenCalledTimes(1);
});
