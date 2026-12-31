import '../../test/native';

import { act, fireEvent, renderRouter } from 'expo-router/testing-library';

import { bootDemo } from '../../demo/boot';
import { ADA, GENERAL } from '../../demo/fixtures';
import { composer, updateComposer } from '../../state/composer';
import { StoreProvider } from '../../state/react';
import { roomKey, threadKey } from '../../state/timeline';
import { message } from '../../test/fixtures';
import { Composer } from '../composer/Composer';
import { PaletteProvider } from '../theme';

const key = threadKey(GENERAL, '$root');

const image = { uri: 'file:///cache/uploads/1/image.png', mime: 'image/png' };

async function openComposer(editing = false) {
  const store = bootDemo('room');

  updateComposer(store, ADA, key, (state) => ({
    ...state,
    draft: 'look',
    editing: editing ? message('$mine') : null,
  }));

  const screen = await renderRouter({
    index: () => (
      <StoreProvider store={store}>
        <PaletteProvider>
          <Composer account={ADA} timelineKey={key} roomName="general" />
        </PaletteProvider>
      </StoreProvider>
    ),
  });

  await act(() => jest.advanceTimersByTimeAsync(20));
  jest.useRealTimers();

  // Jest uses the plain View around the field. Deliver the native receiver's event there.
  const input = screen.getByTestId('composer-input');
  await fireEvent(input, 'files', { nativeEvent: { files: [image], error: null } });

  return { screen, store };
}

it('a pasted image should wait beside the text in the thread that received it', async () => {
  const { screen, store } = await openComposer();
  expect(composer(store.getState(), ADA, key)).toMatchObject({
    draft: 'look',
    attachments: [{ kind: 'image', uri: image.uri }],
  });
  expect(composer(store.getState(), ADA, roomKey(GENERAL)).attachments).toBeUndefined();
  await fireEvent.press(screen.getByTestId('composer-attachment-remove-image.png'));
  expect(composer(store.getState(), ADA, key).attachments).toEqual([]);
  await screen.unmount();
});

it('an edit should ignore an image that finishes pasting after the edit starts', async () => {
  const { screen, store } = await openComposer(true);
  expect(composer(store.getState(), ADA, key).attachments).toBeUndefined();
  await screen.unmount();
});
