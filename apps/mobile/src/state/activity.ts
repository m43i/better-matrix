// The account's activity feed, as the Activity tab lists it: the invitations waiting for an
// answer, then what concerns the user across its rooms (`Event::Activity`), newest first. The
// engine works the feed out and says which entries the user hasn't seen.

import type { Activity, Invitation } from '@better-matrix/matrix-native/types';

import { shownIgnored } from './selectors';
import { shownInvitations } from './safety';
import type { AccountData } from './types';

/** What the tab's filter leaves. */
export type ActivityFilter = 'all' | 'mentions' | 'threads' | 'reactions' | 'invitations' | 'calls';

export type ActivityItem =
  | { type: 'invitation'; invitation: Invitation }
  | { type: 'entry'; entry: Activity };

/** The invitations the user is shown: not strangers' they hide, nor ignored people's. */
function invitationsOf(account: AccountData): Invitation[] {
  return shownInvitations(account.invitations, account.safety, shownIgnored(account));
}

/** The filter that names an entry's kind. */
export function filterOf({ kind }: Activity): Exclude<ActivityFilter, 'all' | 'invitations'> {
  if (kind === 'Mention') return 'mentions';

  if (kind === 'Thread') return 'threads';

  return 'Reaction' in kind ? 'reactions' : 'calls';
}

/** The reaction's emoji (or custom emoji's address), for a reaction. */
export function reactionOf({ kind }: Activity): string | null {
  return kind !== 'Mention' && kind !== 'Thread' && 'Reaction' in kind ? kind.Reaction.key : null;
}

/** Which kind of call it was, for a missed call. */
export function missedCallOf({ kind }: Activity): { video: boolean } | null {
  return kind !== 'Mention' && kind !== 'Thread' && 'MissedCall' in kind ? kind.MissedCall : null;
}

/**
 * The feed as the tab shows it: nothing from people being ignored, whom the engine leaves out once
 * the ignore is saved.
 */
export function shownActivity(account: AccountData): Activity[] {
  const ignored = shownIgnored(account) ?? [];

  return account.activity.filter((entry) => !ignored.includes(entry.person.id));
}

/** A mention in a thread is listed under both: answering someone there mentions them. */
function listedUnder(filter: ActivityFilter, entry: Activity): boolean {
  return (
    filter === 'all' ||
    filterOf(entry) === filter ||
    (filter === 'threads' && entry.kind === 'Mention' && entry.thread !== null)
  );
}

/** What the tab lists under `filter`. */
export function activityItems(account: AccountData, filter: ActivityFilter): ActivityItem[] {
  const invitations =
    filter === 'all' || filter === 'invitations'
      ? invitationsOf(account).map((invitation) => ({ type: 'invitation', invitation }) as const)
      : [];

  const entries = shownActivity(account)
    .filter((entry) => listedUnder(filter, entry))
    .map((entry) => ({ type: 'entry', entry }) as const);

  return [...invitations, ...entries];
}

/**
 * How far looking at the tab under `filter` sees the feed: its newest unseen entry there, short of
 * any the filter hides, since what is seen is seen up to a time. `null` when nothing new is.
 */
export function seenUpTo(entries: readonly Activity[], filter: ActivityFilter): number | null {
  const unseen = entries.filter((entry) => entry.unseen);
  const hidden = unseen.findLast((entry) => !listedUnder(filter, entry))?.timestamp_ms ?? Infinity;

  return unseen.find((entry) => entry.timestamp_ms < hidden)?.timestamp_ms ?? null;
}

/**
 * The entries marked new while the tab is looked at: `marked` and what is unseen now under
 * `filter`. The same set when that adds nothing.
 */
export function markNew(
  marked: ReadonlySet<string>,
  entries: readonly Activity[],
  filter: ActivityFilter,
): ReadonlySet<string> {
  const added = entries.filter(
    (entry) => entry.unseen && listedUnder(filter, entry) && !marked.has(entry.event_id),
  );

  return added.length === 0
    ? marked
    : new Set([...marked, ...added.map((entry) => entry.event_id)]);
}

/** The tab's badge: the entries not seen yet and the invitations not answered. */
export function activityCount(account: AccountData): number {
  return (
    invitationsOf(account).length + shownActivity(account).filter((entry) => entry.unseen).length
  );
}

/** How many replies in threads the user hasn't seen, for Home's Threads card. */
export function unseenThreads(account: AccountData): number {
  return shownActivity(account).filter((entry) => entry.unseen && listedUnder('threads', entry))
    .length;
}
