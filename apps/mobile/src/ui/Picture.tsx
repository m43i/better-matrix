// A picture, which moves only while the system doesn't ask for less motion, as on the desktop. The
// full-screen preview draws its own: whoever opens an animated picture there asked to see it move.

import { Image, type ImageProps } from 'expo-image';
import { useReducedMotion } from 'react-native-reanimated';

export function Picture(props: ImageProps) {
  return <Image autoplay={!useReducedMotion()} {...props} />;
}
