import cases from '../../../../desktop/src/state/emoji_only.json';
import { emojiIn, GROUPS } from '../emoji';
import { emojiOnly } from '../emojiOnly';
import { htmlBlocks, typedBlocks } from '../html';

const PARTY = '<img data-mx-emoticon src="mxc://x/party" alt=":party:">';

describe('emojiOnly', () => {
  it.each(cases)('should read $why as the desktop does', ({ text, only }) =>
    expect(emojiOnly(typedBlocks(text))).toBe(only),
  );

  it('should count custom emoji beside Unicode ones', () => {
    expect(emojiOnly(htmlBlocks(`<p>${PARTY} 🎉${PARTY}${PARTY}</p>`))).toBe(true);
    expect(emojiOnly(htmlBlocks(`${PARTY}${PARTY}🎉${PARTY}${PARTY}`))).toBe(false);
    expect(emojiOnly(htmlBlocks(`${PARTY} time`))).toBe(false);
  });

  it('should count every emoji the picker offers', () => {
    const offered = GROUPS.flatMap((group) => emojiIn(group)).map(({ emoji }) => emoji);
    expect(offered.filter((emoji) => !emojiOnly(typedBlocks(emoji)))).toEqual([]);
  });

  it('should turn down a long chain of joined emoji without backtracking over it', () => {
    const blocks = typedBlocks(`👩${'\u200D👩🏽'.repeat(20_000)}`);
    const started = performance.now();
    expect(emojiOnly(blocks)).toBe(false);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it.each([
    '<b>👍</b>',
    '<h1>👍</h1>',
    '<ul><li>👍</li></ul>',
    '<blockquote>👍</blockquote>',
    '<pre><code>👍</code></pre>',
    '<span data-mx-spoiler>👍</span>',
    '<table><tr><th>😀</th><th>😃</th></tr><tr><td>😄</td><td>😁</td></tr></table>',
  ])('should read %s as words', (html) => expect(emojiOnly(htmlBlocks(html))).toBe(false));
});
