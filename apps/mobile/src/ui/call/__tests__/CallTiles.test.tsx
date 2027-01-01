import '../../../test/native';

import { detachedEngine } from '@better-matrix/matrix-native/client';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { callInfo } from '../../../demo/fixtures';
import * as media from '../../../engine/callMedia';
import { initialCallView, planCall } from '../../../state/callView';
import { StoreProvider } from '../../../state/react';
import { Store } from '../../../state/store';
import { PaletteProvider } from '../../theme';
import { CallTiles } from '../CallTiles';

async function show(others = 1) {
  const { engine, sent } = detachedEngine();
  const store = new Store(engine);
  const call = callInfo(true);

  const info = {
    ...call,
    participants: call.participants.slice(0, others).map((person) => ({ ...person, screen: null })),
  };

  const view = initialCallView();
  const size: [number, number] = [390, 740];
  const planned = planCall(info, view, size, null, false, {}, { top: 0, bottom: 90, paging: true });
  const tap = jest.fn();

  await render(
    <GestureHandlerRootView>
      <StoreProvider store={store}>
        <PaletteProvider>
          <CallTiles
            info={info}
            view={view}
            planned={planned}
            size={size}
            phone
            flip
            compact={false}
            onLayout={jest.fn()}
            preview={jest.fn()}
            onTilePress={tap}
          />
        </PaletteProvider>
      </StoreProvider>
    </GestureHandlerRootView>,
  );

  return { tap, sent };
}

it('tapping the self-view should reveal camera switching without hiding the toolbar', async () => {
  const { tap } = await show();
  expect(screen.queryByTestId('call-flip')).toBeNull();
  await fireEvent.press(screen.getByTestId('call-tile-you'));
  expect(screen.getByRole('button', { name: 'Switch camera' })).toBeTruthy();
  expect(tap).not.toHaveBeenCalled();
});

it('tapping the other person should dismiss the switch button first', async () => {
  const { tap } = await show();
  await fireEvent.press(screen.getByTestId('call-tile-you'));
  await fireEvent.press(screen.getByTestId('call-tile-grace'));
  expect(screen.queryByTestId('call-flip')).toBeNull();
  expect(tap).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('call-tile-grace'));
  expect(tap).toHaveBeenCalledTimes(1);
});

it('switching the camera should request the rear camera and close the preview controls', async () => {
  jest.spyOn(media, 'cameraNames').mockReturnValue(['front', 'front 2', 'back']);
  const { sent } = await show();
  await fireEvent.press(screen.getByTestId('call-tile-you'));
  await fireEvent.press(screen.getByTestId('call-flip'));
  expect(sent[0]?.command).toEqual({
    type: 'ChooseCallDevice',
    data: { kind: 'Camera', id: 'back' },
  });
  expect(screen.queryByTestId('call-flip')).toBeNull();
});

it('a full-screen camera should leave the fit button to the header', async () => {
  await show();
  expect(screen.queryByTestId('call-tile-grace-fit')).toBeNull();
});

it('a group should reveal the switch on the existing grid tile', async () => {
  await show(3);
  await fireEvent.press(screen.getByTestId('call-tile-you'));
  expect(screen.queryByTestId('call-self-view')).toBeNull();
  expect(screen.getByTestId('call-flip')).toBeTruthy();
});
