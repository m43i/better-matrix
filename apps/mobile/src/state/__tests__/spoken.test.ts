import { ADA, message, roomSummary, withContent } from '../../test/fixtures';
import { htmlBlocks } from '../html';
import { holdsControls, messageHeading, messageSpoken, roomStates, type Speaker } from '../spoken';
import { clockTime } from '../timelineText';

const speaker: Speaker = {
  sender: 'Grace',
  service: false,
  quoted: '',
  account: ADA,
  pinned: false,
};

const time = clockTime(1_700_000_000_000);

describe('roomStates', () => {
  it('a direct chat should say how many messages its badge counts', () => {
    const room = { ...roomSummary('!r'), kind: 'Direct' as const, unread: 3 };
    expect(roomStates(room)).toEqual(['3 unread']);
  });

  it('a room with nothing new should add nothing to its name', () => {
    expect(roomStates(roomSummary('!r'))).toEqual([]);
  });

  it('a room should say its mentions', () => {
    const room = { ...roomSummary('!r'), unread: 3, mentions: 2 };
    expect(roomStates(room)).toEqual(['Unread', '2 mentions']);
  });

  it('a muted room should say so', () => {
    expect(roomStates({ ...roomSummary('!r'), notifications: 'Mute' })).toEqual(['muted']);
  });
});

describe('messageSpoken', () => {
  it('a message should say who wrote it, when and what', () => {
    expect(messageSpoken(message('$1', 'hi'), speaker)).toBe(`Grace, ${time}: hi`);
  });

  it('an answer should say whom it answers', () => {
    expect(messageSpoken(message('$1', 'yes'), { ...speaker, quoted: 'Kai' })).toBe(
      `Grace, ${time}: yes, in reply to Kai`,
    );
  });

  it('what tints and icons show should be said', () => {
    const marked = { ...message('$1', 'hi'), highlighted: true, edited: true, pending: true };
    const said = messageSpoken(marked, { ...speaker, pinned: true });
    expect(said).toBe(`Grace, ${time}: hi, mentions you, (edited), Sending…, Pinned`);
  });

  it("a service's message should say it is one's", () => {
    const said = messageSpoken(message('$1', 'hi'), { ...speaker, service: true });
    expect(said).toBe(`Grace, ${time}: hi, Service account`);
  });

  it("a spoiler's words should stay hidden", () => {
    const html = 'The killer is <span data-mx-spoiler>the butler</span>';

    const spoiler = withContent('$1', {
      type: 'Text',
      data: { body: 'The killer is the butler', html },
    });

    expect(messageSpoken(spoiler, speaker)).not.toContain('butler');
  });
});

it('a heading should leave out the words, which are read on their own', () => {
  expect(messageHeading(message('$1', 'hi'), speaker)).toBe(`Grace, ${time}`);
});

describe('holdsControls', () => {
  it.each([
    ['plain words', '<p>See <b>you</b> there</p>', false],
    ['a rule', '<hr>', false],
    ['a link', '<p><a href="https://example.org">notes</a></p>', true],
    ['a spoiler', '<p><span data-mx-spoiler>shh</span></p>', true],
    ['code', '<pre><code>cargo test</code></pre>', true],
    ['a link in a list', '<ul><li><a href="https://example.org">notes</a></li></ul>', true],
    ['a link in a quote', '<blockquote><a href="https://example.org">n</a></blockquote>', true],
    [
      'a link in a table',
      '<table><tr><td><a href="https://example.org">n</a></td></tr></table>',
      true,
    ],
  ])('%s', (_, html, holds) => {
    expect(holdsControls(htmlBlocks(html))).toBe(holds);
  });
});
