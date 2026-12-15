import type { Message, TimelineEntry } from '@better-matrix/matrix-native/types';

export interface UnreadThreads {
  root: string;
  preview: Message;
  count: number;
}

/** Lead with the most recently active thread. A reply in the room preview supplies the
 * destination even when the root hasn't been paged in. A loaded summary wins over a stale preview. */
export function unreadThreads(
  entries: readonly TimelineEntry[],
  ignored: readonly string[],
  latest?: Message,
): UnreadThreads | null {
  let fallback = latest?.unread_thread;
  let newest: UnreadThreads | null = null;
  let at = -1;
  let count = 0;

  for (const { kind } of entries) {
    if (kind.type !== 'Message') continue;
    const message = kind.data;
    const { thread } = message;

    if (message.event_id === fallback && thread) fallback = undefined;

    if (
      !thread?.unread ||
      message.pending ||
      message.content.type === 'Call' ||
      ignored.includes(message.sender_id) ||
      (thread.latest && ignored.includes(thread.latest.id))
    )
      continue;

    count++;
    const time = thread.latest_at ?? message.timestamp_ms;

    if (time >= at) {
      at = time;
      newest = { root: message.event_id, preview: message, count };
    }
  }

  if (fallback && latest && !ignored.includes(latest.sender_id)) {
    count++;

    if (latest.timestamp_ms >= at) return { root: fallback, preview: latest, count };
  }

  return newest && { ...newest, count };
}
