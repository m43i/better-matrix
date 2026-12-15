import {
  type Block,
  blocksText,
  htmlBlocks,
  hasInlineEmoji,
  plainBlocks,
  typedBlocks,
} from '../html';

const paragraph = (blocks: Block[]) => {
  const first = blocks[0];

  if (first?.type !== 'paragraph') throw new Error(`not a paragraph: ${JSON.stringify(first)}`);

  return first.inlines;
};

describe('htmlBlocks', () => {
  it('should read bold and italic as marks', () => {
    expect(paragraph(htmlBlocks('<b>a</b><em>b</em>'))).toEqual([
      { type: 'text', text: 'a', marks: { bold: true } },
      { type: 'text', text: 'b', marks: { italic: true } },
    ]);
  });

  it('should nest marks', () => {
    expect(paragraph(htmlBlocks('<strong><del>gone</del></strong>'))).toEqual([
      { type: 'text', text: 'gone', marks: { bold: true, strike: true } },
    ]);
  });

  it('should keep a web link', () => {
    expect(paragraph(htmlBlocks('<a href="https://matrix.org">Matrix</a>'))).toEqual([
      { type: 'text', text: 'Matrix', marks: { link: 'https://matrix.org' } },
    ]);
  });

  it('should drop a link that runs script', () => {
    expect(paragraph(htmlBlocks('<a href="javascript:alert(1)">x</a>'))).toEqual([
      { type: 'text', text: 'x', marks: {} },
    ]);
  });

  it('should show a script as nothing', () => {
    expect(htmlBlocks('<script>alert(1)</script>')).toEqual([]);
  });

  it('should show unknown tags as their text', () => {
    expect(paragraph(htmlBlocks('<marquee>hi</marquee>'))).toEqual([
      { type: 'text', text: 'hi', marks: {} },
    ]);
  });

  it('should read a stray angle bracket as text', () => {
    expect(paragraph(htmlBlocks('1 < 2'))).toEqual([{ type: 'text', text: '1 < 2', marks: {} }]);
  });

  it('should decode entities', () => {
    expect(paragraph(htmlBlocks('a &amp; b &#x1F600; &lt;3'))).toEqual([
      { type: 'text', text: 'a & b 😀 <3', marks: {} },
    ]);
  });

  it('should leave out the reply fallback', () => {
    expect(paragraph(htmlBlocks('<mx-reply><blockquote>old</blockquote></mx-reply>new'))).toEqual([
      { type: 'text', text: 'new', marks: {} },
    ]);
  });

  it('should make a matrix.to link to a person a mention', () => {
    expect(
      paragraph(htmlBlocks('hi <a href="https://matrix.to/#/%40ada%3Aexample.org">Ada</a>')),
    ).toEqual([
      { type: 'text', text: 'hi ', marks: {} },
      { type: 'mention', kind: 'user', id: '@ada:example.org', label: 'Ada' },
    ]);
  });

  it('should make a matrix.to link to a room a mention', () => {
    expect(
      paragraph(htmlBlocks('<a href="https://matrix.to/#/#general:example.org">#general</a>')),
    ).toEqual([{ type: 'mention', kind: 'room', id: '#general:example.org', label: '#general' }]);
  });

  it('should keep a matrix.to link to a message a link, so it opens at the message', () => {
    const href = 'https://matrix.to/#/!lab:example.org/$event?via=example.org';
    expect(paragraph(htmlBlocks(`<a href="${href}">that</a>`))).toEqual([
      { type: 'text', text: 'that', marks: { link: href } },
    ]);
  });

  it('should make a matrix: URI to a person a mention', () => {
    expect(paragraph(htmlBlocks('<a href="matrix:u/ada:example.org">Ada</a>'))).toEqual([
      { type: 'mention', kind: 'user', id: '@ada:example.org', label: 'Ada' },
    ]);
  });

  it('should collapse spaces from the markup', () => {
    expect(paragraph(htmlBlocks('<p>\n  one\n  two  </p>'))).toEqual([
      { type: 'text', text: 'one two', marks: {} },
    ]);
  });

  it('should keep line breaks', () => {
    expect(paragraph(htmlBlocks('one<br>two'))).toEqual([
      { type: 'text', text: 'one\ntwo', marks: {} },
    ]);
  });

  it('should keep a code block as written', () => {
    expect(
      htmlBlocks('<pre><code class="language-rust">fn main() {\n    run();\n}\n</code></pre>'),
    ).toEqual([{ type: 'code', text: 'fn main() {\n    run();\n}', language: 'rust' }]);
  });

  it('should read paragraphs as blocks', () => {
    expect(htmlBlocks('<p>one</p><p>two</p>').map((b) => b.type)).toEqual([
      'paragraph',
      'paragraph',
    ]);
  });

  it('should read a list with its items', () => {
    expect(htmlBlocks('<ol start="3"><li>a</li><li>b</li></ol>')).toEqual([
      {
        type: 'list',
        ordered: true,
        start: 3,
        items: [
          [{ type: 'paragraph', inlines: [{ type: 'text', text: 'a', marks: {} }] }],
          [{ type: 'paragraph', inlines: [{ type: 'text', text: 'b', marks: {} }] }],
        ],
      },
    ]);
  });

  it('should read a quote with its blocks', () => {
    expect(htmlBlocks('<blockquote><p>said</p></blockquote>')).toEqual([
      {
        type: 'quote',
        blocks: [{ type: 'paragraph', inlines: [{ type: 'text', text: 'said', marks: {} }] }],
      },
    ]);
  });

  it('should read a heading with its level', () => {
    expect(htmlBlocks('<h2>Title</h2>')).toEqual([
      { type: 'heading', level: 2, inlines: [{ type: 'text', text: 'Title', marks: {} }] },
    ]);
  });

  it('should make bare addresses links', () => {
    expect(paragraph(htmlBlocks('see https://matrix.org now'))).toEqual([
      { type: 'text', text: 'see ', marks: {} },
      { type: 'text', text: 'https://matrix.org', marks: { link: 'https://matrix.org' } },
      { type: 'text', text: ' now', marks: {} },
    ]);
  });

  it('should not make addresses in code links', () => {
    expect(paragraph(htmlBlocks('<code>https://matrix.org</code>'))).toEqual([
      { type: 'text', text: 'https://matrix.org', marks: { code: true } },
    ]);
  });

  it('should survive deep nesting', () => {
    const html = '<b>'.repeat(5000) + 'deep' + '</b>'.repeat(5000);
    expect(blocksText(htmlBlocks(html))).toBe('deep');
  });
});

describe('plainBlocks', () => {
  it('should keep the text as written', () => {
    expect(paragraph(plainBlocks('one\n  two'))).toEqual([
      { type: 'text', text: 'one\n  two', marks: {} },
    ]);
  });

  it('should make addresses links', () => {
    expect(paragraph(plainBlocks('https://matrix.org'))).toEqual([
      { type: 'text', text: 'https://matrix.org', marks: { link: 'https://matrix.org' } },
    ]);
  });
});

describe('blocksText', () => {
  it('should read mentions by their label', () => {
    expect(
      blocksText(htmlBlocks('hi <a href="https://matrix.to/#/@ada:example.org">Ada</a>')),
    ).toBe('hi Ada');
  });
});

describe('htmlBlocks with Matrix’s inline objects', () => {
  it('should hide a spoiler’s words behind a spoiler', () => {
    expect(paragraph(htmlBlocks('he <span data-mx-spoiler="plot">dies</span>'))).toEqual([
      { type: 'text', text: 'he ', marks: {} },
      { type: 'spoiler', reason: 'plot', text: 'dies' },
    ]);
  });

  it('should read a formula as Unicode, keeping its LaTeX', () => {
    expect(paragraph(htmlBlocks('<span data-mx-maths="x^2"><code>x^2</code></span>'))).toEqual([
      { type: 'math', latex: 'x^2', text: 'x²', block: false },
    ]);
  });

  it('should give a block formula a line of its own', () => {
    expect(
      htmlBlocks('a<div data-mx-maths="\\frac{1}{2}"><pre><code>\\frac{1}{2}</code></pre></div>b'),
    ).toEqual([
      { type: 'paragraph', inlines: [{ type: 'text', text: 'a', marks: {} }] },
      {
        type: 'paragraph',
        inlines: [{ type: 'math', latex: '\\frac{1}{2}', text: '1/2', block: true }],
      },
      { type: 'paragraph', inlines: [{ type: 'text', text: 'b', marks: {} }] },
    ]);
  });

  it('should match the pressed emoji by both image and label, excluding spoilers', () => {
    const blocks = htmlBlocks(
      '<blockquote><ul><li><img src="mxc://x.org/a" alt=":first:"></li></ul></blockquote>' +
        '<img src="mxc://x.org/a" alt=":again:"><span data-mx-spoiler><img src="mxc://x.org/hidden" alt=":hidden:"></span>' +
        '<table><tr><td><img src="mxc://x.org/b" alt=":second:"></td></tr></table>',
    );

    expect(hasInlineEmoji(blocks, 'mxc://x.org/a', ':first:')).toBe(true);
    expect(hasInlineEmoji(blocks, 'mxc://x.org/a', ':again:')).toBe(true);
    expect(hasInlineEmoji(blocks, 'mxc://x.org/b', ':second:')).toBe(true);
    expect(hasInlineEmoji(blocks, 'mxc://x.org/a', ':second:')).toBe(false);
    expect(hasInlineEmoji(blocks, 'mxc://x.org/hidden', ':hidden:')).toBe(false);
  });

  it('should show a custom emoji by its image', () => {
    expect(
      paragraph(htmlBlocks('<img data-mx-emoticon src="mxc://x.org/cat" alt=":cat:" height="32">')),
    ).toEqual([{ type: 'emote', url: 'mxc://x.org/cat', label: ':cat:' }]);
  });

  it('should show a custom emoji the sanitiser left unmarked by its image', () => {
    expect(
      paragraph(htmlBlocks('<img src="mxc://x.org/cat" alt=":blobcat:" height="32">')),
    ).toEqual([{ type: 'emote', url: 'mxc://x.org/cat', label: ':blobcat:' }]);
  });

  it('should label a custom emoji without a description by its title', () => {
    expect(paragraph(htmlBlocks('<img src="mxc://x.org/cat" title=":blobcat:">'))).toEqual([
      { type: 'emote', url: 'mxc://x.org/cat', label: ':blobcat:' },
    ]);
  });

  it('should show an image from the web by its description', () => {
    expect(paragraph(htmlBlocks('<img src="https://x.org/a.png" alt="a cat">'))).toEqual([
      { type: 'text', text: 'a cat', marks: {} },
    ]);
  });

  it('should read a spoiler’s words as text for copying', () => {
    expect(
      blocksText(
        htmlBlocks('a <span data-mx-spoiler>b</span> <span data-mx-maths="\\pi">π</span>'),
      ),
    ).toBe('a b π');
  });

  it('should read each spoiler as [Spoiler] when spoilers are hidden', () => {
    expect(
      blocksText(
        htmlBlocks(
          '<p>a <span data-mx-spoiler>b</span></p><blockquote><span data-mx-spoiler="why">c</span></blockquote><ul><li><span data-mx-spoiler>d</span></li></ul>',
        ),
        'hidden',
      ),
    ).toBe('a [Spoiler]\n[Spoiler]\n[Spoiler]');
  });

  it('should read a spoiler as plain words, its links, mentions and pictures as text', () => {
    expect(
      paragraph(
        htmlBlocks(
          '<span data-mx-spoiler><a href="https://matrix.to/#/@grace:x.org">Grace</a> at <a href="https://x.org">x.org</a> <img src="mxc://x.org/c" alt=":cat:"></span>',
        ),
      ),
    ).toEqual([{ type: 'spoiler', reason: '', text: 'Grace at x.org :cat:' }]);
  });

  it('should keep a spoiler’s formatting and line breaks out of it but its words', () => {
    expect(
      paragraph(htmlBlocks('<span data-mx-spoiler>he <b>dies</b><br />  sadly</span>')),
    ).toEqual([{ type: 'spoiler', reason: '', text: 'he dies\nsadly' }]);
  });

  it('should not make a mention of a link around a spoiler, keeping the spoiler hidden', () => {
    expect(
      paragraph(
        htmlBlocks(
          '<a href="https://matrix.to/#/@x:y.org"><span data-mx-spoiler>secret</span></a>',
        ),
      ),
    ).toEqual([{ type: 'spoiler', reason: '', text: 'secret' }]);
  });

  it('should not make a link of a web link around a spoiler', () => {
    expect(
      paragraph(
        htmlBlocks('<a href="https://x.org/secret">see <span data-mx-spoiler>it</span></a>'),
      ),
    ).toEqual([
      { type: 'text', text: 'see ', marks: {} },
      { type: 'spoiler', reason: '', text: 'it' },
    ]);
  });

  it('should not show a mention or custom emoji inside a spoiler, nor link a web address there', () => {
    const inlines = paragraph(
      htmlBlocks(
        '<span data-mx-spoiler><a href="https://matrix.to/#/@x:y.org">X</a> <img src="mxc://y.org/e" alt=":e:"> https://y.org</span>',
      ),
    );

    expect(inlines.map((inline) => inline.type)).toEqual(['spoiler']);
  });

  it('should read a span marked both spoiler and formula as a spoiler', () => {
    expect(
      paragraph(htmlBlocks('<span data-mx-spoiler data-mx-maths="x^2"><code>x^2</code></span>')),
    ).toEqual([{ type: 'spoiler', reason: '', text: 'x^2' }]);
  });

  it('should read a block marked both spoiler and formula as a spoiler', () => {
    expect(paragraph(htmlBlocks('<div data-mx-maths="x^2" data-mx-spoiler>x^2</div>'))).toEqual([
      { type: 'spoiler', reason: '', text: 'x^2' },
    ]);
  });

  it('should read a code block holding a spoiler as its lines of text, the spoiler hidden', () => {
    expect(htmlBlocks('<pre><code>a <span data-mx-spoiler>b</span>\nc\n</code></pre>')).toEqual([
      {
        type: 'paragraph',
        inlines: [
          { type: 'text', text: 'a ', marks: {} },
          { type: 'spoiler', reason: '', text: 'b' },
          { type: 'text', text: '\nc', marks: {} },
        ],
      },
    ]);
  });

  it('should keep a code block without a spoiler code', () => {
    expect(htmlBlocks('<pre><code>a <b>b</b>\nc</code></pre>')).toEqual([
      { type: 'code', text: 'a b\nc', language: null },
    ]);
  });
});

const text = (words: string) => ({ type: 'text', text: words, marks: {} });

describe('numbered lists set apart', () => {
  const starts = (html: string) =>
    htmlBlocks(html).flatMap((block) => (block.type === 'list' ? [block.start] : []));

  it('should count on one-item lists with words between', () => {
    expect(
      starts(
        '<ol><li>a</li></ol><p>about a</p><ol><li>b</li></ol><p>about b</p><ol><li>c</li></ol>',
      ),
    ).toEqual([1, 2, 3]);
  });

  it('should keep a list of several items to its own numbers', () => {
    expect(starts('<ol><li>a</li><li>b</li></ol><p>then</p><ol><li>c</li></ol>')).toEqual([1, 1]);
  });

  it('should keep a list after a heading to its own numbers', () => {
    expect(starts('<ol><li>a</li></ol><h2>Next</h2><ol><li>b</li></ol>')).toEqual([1, 1]);
  });
});

describe('tables', () => {
  it('should read a table as its head and rows of cells', () => {
    expect(
      htmlBlocks(
        '<table><thead><tr><th>OS</th><th>Time</th></tr></thead>' +
          '<tbody><tr><td>Linux</td><td>180 ms</td></tr><tr><td>Mac</td></tr></tbody></table>',
      ),
    ).toEqual([
      {
        type: 'table',
        head: [[text('OS')], [text('Time')]],
        rows: [
          [[text('Linux')], [text('180 ms')]],
          [[text('Mac')], []],
        ],
      },
    ]);
  });

  it('should read a table too big for a grid as lines of its cells', () => {
    const wide = `<tr>${'<td>x</td>'.repeat(200)}</tr>`;
    const blocks = htmlBlocks(`<table>${wide}${'<tr><td>y</td></tr>'.repeat(10)}</table>`);

    expect(blocks.every((block) => block.type === 'paragraph')).toBe(true);
    expect(blocks).toHaveLength(11);
  });

  it("should show a table's caption above it", () => {
    expect(
      htmlBlocks('<table><caption>Amounts in EUR</caption><tr><td>12</td></tr></table>'),
    ).toEqual([
      { type: 'paragraph', inlines: [text('Amounts in EUR')] },
      { type: 'table', head: null, rows: [[[text('12')]]] },
    ]);
  });

  it('should read a Markdown table too big for a grid without the cells padding it out', () => {
    const head = `|${' h |'.repeat(120)}\n|${' - |'.repeat(120)}\n`;
    const blocks = typedBlocks(`${head}${'| y |\n'.repeat(20)}`);

    expect(blocks).toHaveLength(21);
    expect(blocks[1]).toEqual({ type: 'paragraph', inlines: [text('y')] });
  });

  it('should head a table without a thead by its first row of header cells', () => {
    const [table] = htmlBlocks('<table><tr><th>a</th></tr><tr><td>1</td></tr></table>');

    expect(table).toEqual({ type: 'table', head: [[text('a')]], rows: [[[text('1')]]] });
  });

  it('should copy a table as tab separated lines', () => {
    expect(
      blocksText(
        htmlBlocks('<table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table>'),
      ),
    ).toBe('a\tb\n1\t2');
  });
});

describe('typedBlocks', () => {
  it('should show plain words as they are', () => {
    expect(typedBlocks('5 * 3 = 15, see https://matrix.org')).toEqual(
      plainBlocks('5 * 3 = 15, see https://matrix.org'),
    );
  });

  it('should format Markdown sent without HTML', () => {
    expect(typedBlocks('**hi** there')).toEqual([
      {
        type: 'paragraph',
        inlines: [{ type: 'text', text: 'hi', marks: { bold: true } }, text(' there')],
      },
    ]);
  });

  it('should number a list written with 1. on every item', () => {
    const [list] = typedBlocks('1. a\n1. b\n1. c');

    expect(list).toMatchObject({ type: 'list', ordered: true, start: 1 });
    expect(list?.type === 'list' && list.items.length).toBe(3);
  });

  it('should read a Markdown table', () => {
    expect(typedBlocks('| a | b |\n| - | - |\n| 1 | 2 |')).toEqual([
      { type: 'table', head: [[text('a')], [text('b')]], rows: [[[text('1')], [text('2')]]] },
    ]);
  });

  it('should show typed HTML as text', () => {
    expect(blocksText(typedBlocks('**x** <b>y</b>'))).toBe('x <b>y</b>');
  });

  it('should keep the lines of a paragraph', () => {
    expect(blocksText(typedBlocks('_a_\nb'))).toBe('a\nb');
  });

  it("should show a task list's boxes", () => {
    expect(blocksText(typedBlocks('- [ ] todo\n- [x] done'))).toBe('☐ todo\n☑ done');
  });
});
