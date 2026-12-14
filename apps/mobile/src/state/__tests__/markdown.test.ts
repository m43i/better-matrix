import { markdownHtml } from '../markdown';

describe('markdownHtml', () => {
  it("should leave a bare address's underscores as typed", () => {
    expect(markdownHtml('https://example.org/src/__tests__/a.ts')).toBeNull();
  });

  it('should link a bare address whole beside formatting', () => {
    expect(markdownHtml('**see** https://example.org/src/__tests__/a.ts')).toBe(
      '<p><strong>see</strong> <a href="https://example.org/src/__tests__/a.ts">' +
        'https://example.org/src/__tests__/a.ts</a></p>\n',
    );
  });

  it('should send an image as a link to it', () => {
    expect(markdownHtml('![diagram](https://example.org/d.png)')).toBe(
      '<p><a href="https://example.org/d.png">diagram</a></p>\n',
    );
  });

  it('should name an image without words by its address', () => {
    expect(markdownHtml('![](https://example.org/d.png)')).toBe(
      '<p><a href="https://example.org/d.png">https://example.org/d.png</a></p>\n',
    );
  });

  it('should read an indented line as code, whatever it holds', () => {
    expect(markdownHtml('    print(1)')).toBe('<pre><code>print(1)\n</code></pre>\n');
  });

  it('should read a line indented by spaces and a tab as code', () => {
    expect(markdownHtml(' \tprint(1)')).toBe('<pre><code>print(1)\n</code></pre>\n');
  });

  it('should leave words without a scheme as words', () => {
    expect(markdownHtml('example.org/a_b_c')).toBeNull();
  });
});
