import '../../test/native';

import { render, screen } from '@testing-library/react-native';
import * as Reanimated from 'react-native-reanimated';

import { Picture } from '../Picture';

it.each([
  ['an animated picture should play', false, true],
  ['an animated picture should hold still while the system asks for less motion', true, false],
])('%s', async (_, lessMotion, plays) => {
  jest.spyOn(Reanimated, 'useReducedMotion').mockReturnValue(lessMotion);
  await render(<Picture testID="picture" source={{ uri: 'file:///party.gif' }} />);
  expect(screen.getByTestId('picture').props.autoplay).toBe(plays);
});
