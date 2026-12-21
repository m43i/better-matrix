import type { AccountId } from '@better-matrix/matrix-native/types';

import { Picture } from '../Picture';
import { useStore } from '../../state/react';
import { reactionPicture } from '../../state/selectors';
import { Icon } from '../icons';
import { AVATAR_SIZE, useMedia } from '../media';
import { usePalette } from '../theme';

/** The same picture on the chip and in the list of people, even without the pack. */
export function ReactionImage({
  account,
  roomId,
  url,
  mine,
}: {
  account: AccountId;
  roomId: string;
  url: string;
  mine: boolean;
}) {
  const palette = usePalette();
  const media = useStore((s) => reactionPicture(s, account, roomId, url, mine));
  const uri = useMedia(account, media, AVATAR_SIZE);

  return uri ? (
    <Picture source={{ uri }} style={{ width: 18, height: 18 }} contentFit="contain" />
  ) : (
    <Icon name="image" size={18} color={palette.textMuted} />
  );
}
