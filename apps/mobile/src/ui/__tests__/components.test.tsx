// What the shared controls tell assistive technology (ADR 0014).

import { detachedEngine } from '@better-matrix/matrix-native/client';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { type ReactElement } from 'react';
import { AccessibilityInfo, Text } from 'react-native';

import { StoreProvider } from '../../state/react';
import { Store } from '../../state/store';
import { audit } from '../../test/audit';
import { darkContrast, light } from '../../theme/palette';
import { Badge, ListRow, Problem, TextField, Touchable } from '../components';
import { PaletteProvider, paletteFor } from '../theme';

const show = (view: ReactElement) =>
  render(
    <StoreProvider store={new Store(detachedEngine().engine)}>
      <PaletteProvider>{view}</PaletteProvider>
    </StoreProvider>,
  );

const act = (name: string) => ({ nativeEvent: { actionName: name } });

describe('ListRow', () => {
  it('a row with a switch should be one switch, named by its words', async () => {
    const onChange = jest.fn();
    await show(<ListRow title="Sounds" toggle={{ value: true, onChange }} />);
    const row = screen.getByRole('switch', { name: 'Sounds', checked: true });
    await fireEvent(row, 'accessibilityTap');
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('a row to pick one of several should say whether it is picked', async () => {
    await show(<ListRow title="Dark" selected={false} onPress={jest.fn()} />);
    expect(screen.getByRole('radio', { name: 'Dark', checked: false })).toBeTruthy();
  });

  it('a row to tick should be a checkbox', async () => {
    await show(<ListRow title="Kai" checked onPress={jest.fn()} />);
    expect(screen.getByRole('checkbox', { name: 'Kai', checked: true })).toBeTruthy();
  });
});

describe('TextField', () => {
  it('a field should be called by its label and explain itself', async () => {
    await show(<TextField label="Homeserver" hint="Like matrix.org" />);
    const field = screen.getByLabelText('Homeserver');
    expect(field.props.accessibilityHint).toBe('Like matrix.org');
  });

  it('an error should be announced as it appears', async () => {
    const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions');
    await show(<TextField label="Homeserver" error="No such server" />);
    expect(said).toHaveBeenCalledWith('No such server', { queue: true });
  });
});

it('what went wrong should be announced as it appears', async () => {
  const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions');
  await show(<Problem text="Wrong password" />);
  expect(said).toHaveBeenCalledWith('Wrong password', { queue: true });
});

it('a long press should be offered as an action', async () => {
  const onLongPress = jest.fn();

  await show(
    <Touchable accessibilityRole="button" onLongPress={onLongPress}>
      <Text>general</Text>
    </Touchable>,
  );

  await fireEvent(screen.getByRole('button'), 'accessibilityAction', act('longpress'));
  expect(onLongPress).toHaveBeenCalledTimes(1);
});

it('a badge should say what it counts', async () => {
  await show(<Badge count={120} mention />);
  expect(screen.getByLabelText('120 mentions')).toBeTruthy();
});

describe('paletteFor', () => {
  it('should give more contrast when the system asks for it', () => {
    expect(paletteFor({ dark: true, contrast: true, glass: false })).toEqual(darkContrast);
  });

  it('should keep the chosen colours otherwise', () => {
    expect(paletteFor({ dark: false, contrast: false, glass: false })).toEqual(light);
  });
});

describe('audit', () => {
  it('a control without words should be found', async () => {
    const { container } = await show(<Touchable accessibilityRole="button">{null}</Touchable>);
    expect(audit(container)).toEqual(['View  "" has no name']);
  });

  it('a control inside another should be found', async () => {
    const { container } = await show(
      <Touchable accessibilityRole="button" onPress={jest.fn()}>
        <Text>Call</Text>
        <Touchable accessibilityRole="button" onPress={jest.fn()}>
          <Text>Mute</Text>
        </Touchable>
      </Touchable>,
    );

    expect(audit(container)).toEqual(['View  "Mute" can\'t be reached inside button "Call, Mute"']);
  });
});

it('a value should still be read with its row in large letters', async () => {
  await show(<ListRow title="In 1 hour" value="Tomorrow · 09:00" onPress={jest.fn()} />);
  expect(screen.getByRole('button', { name: /In 1 hour.*Tomorrow · 09:00/ })).toBeTruthy();
});
