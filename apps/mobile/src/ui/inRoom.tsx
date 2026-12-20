// A screen about a room the user is in: once they left it, on any device, it shows and loads
// nothing.

import type { AccountId } from '@better-matrix/matrix-native/types';
import { useLocalSearchParams } from 'expo-router';
import type { ComponentType } from 'react';

import { useStore } from '../state/react';
import { room } from '../state/selectors';

export interface InRoomProps {
  account: AccountId;
  roomId: string;
}

export function inRoom(Screen: ComponentType<InRoomProps>) {
  return function InRoom() {
    const { account, roomId } = useLocalSearchParams<{ account: string; roomId: string }>();
    const joined = useStore((s) => room(s, account, roomId) !== undefined);

    // A link may bring another room or account to the same screen: nothing of the last one stays.
    return joined ? (
      <Screen key={`${account} ${roomId}`} account={account} roomId={roomId} />
    ) : null;
  };
}
