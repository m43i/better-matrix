// The user saw the Activity tab: its entries are no longer unseen, on every device.

import type { AccountId } from '@better-matrix/matrix-native/types';

import type { Store } from '../store';

/** Marks an account's entries seen up to one of `upToMs`. The engine reports them again. */
export function seeActivity(store: Store, account: AccountId, upToMs: number): void {
  store.send({ type: 'SeeActivity', data: { account, up_to_ms: upToMs } }, { quiet: true });
}
