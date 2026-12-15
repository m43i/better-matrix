import cases from '../../../../desktop/src/state/emoji_only.json';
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

  it.each(['<b>👍</b>', '<h1>👍</h1>', '<ul><li>👍</li></ul>', '<span data-mx-spoiler>👍</span>'])(
    'should read %s as words',
    (html) => expect(emojiOnly(htmlBlocks(html))).toBe(false),
  );
});
