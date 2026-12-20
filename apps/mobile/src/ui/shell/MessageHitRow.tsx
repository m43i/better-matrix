// A message a search found: its words with what matched marked, then where (when the search
// spans rooms), who and when. Tapping opens it in its room, or its thread.

import type { AccountId, MessageHit } from '@better-matrix/matrix-native/types';
import { router } from 'expo-router';

import { routes } from '../../routes';
import { listTime } from '../../state/lists';
import { useStore } from '../../state/react';
import { account as accountOf } from '../../state/selectors';
import { ListRow } from '../components';
import { SearchHighlight } from './SearchHighlight';

export function MessageHitRow({
  account,
  hit,
  place,
  now,
  onPicked,
}: {
  account: AccountId;
  hit: MessageHit;
  place?: string;
  now: number;
  onPicked?: () => void;
}) {
  const sender = useStore(
    (s) =>
      accountOf(s, account)?.members[hit.room_id]?.people.find((m) => m.person.id === hit.sender)
        ?.person.name ?? hit.sender,
  );

  return (
    <ListRow
      testID={`search-message-${hit.event_id}`}
      title={hit.body}
      titleContent={<SearchHighlight text={hit.body} positions={hit.highlights} />}
      subtitle={[...(place ? [place] : []), sender, listTime(hit.timestamp_ms, now)].join(' · ')}
      onPress={() => {
        onPicked?.();
        router.push(
          hit.thread
            ? routes.thread(account, hit.room_id, hit.thread, hit.event_id, 'local')
            : routes.room(account, hit.room_id, hit.event_id, 'local'),
        );
      }}
    />
  );
}
