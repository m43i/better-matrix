import { GRACE, message, messageEntry, person } from '../../test/fixtures';
import { unreadThreads } from '../unreadThreads';

const reply = { ...message('$reply'), unread_thread: '$root', timestamp_ms: 10 };

const thread = { latest: person('@kai:x'), latest_at: 10, unread: true, replies: 2 };

const root = messageEntry('$root', { thread });

it('should lead with the newest reply even when its thread started earlier', () => {
  const other = messageEntry('$other', { thread: { ...thread, latest_at: 5 } });
  expect(unreadThreads([root, other], [], reply)).toMatchObject({
    root: '$root',
    preview: { event_id: '$root' },
    count: 2,
  });
});

it('should open the right thread before its root has loaded', () => {
  expect(unreadThreads([], [], reply)).toEqual({ root: '$root', preview: reply, count: 1 });
});

it('a stale preview should not bring a read thread back', () => {
  const read = messageEntry('$root', { thread: { ...thread, unread: false } });
  expect(unreadThreads([read], [], reply)).toBeNull();
});

it('should leave out a thread started by someone ignored', () => {
  expect(unreadThreads([root], [GRACE])).toBeNull();
});

it('should leave out a reply from someone ignored', () => {
  expect(unreadThreads([root], ['@kai:x'])).toBeNull();
});
