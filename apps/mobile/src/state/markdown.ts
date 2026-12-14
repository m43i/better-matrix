// Markdown in text that came without HTML (a message's plain body, a room's topic), read as the
// desktop reads it (matrix-core's `markdown::to_html`): CommonMark with tables and strikethrough,
// a task list's boxes as ☐ and ☑, and raw HTML shown as typed. Text using no Markdown beyond
// paragraphs stays plain, so `5 * 3 = 15` or a bare address reads as written.

import MarkdownIt from 'markdown-it';

const parser = new MarkdownIt('commonmark', { html: false, linkify: true, typographer: false })
  .enable(['table', 'strikethrough', 'linkify'])
  // Line breaks inside a paragraph stay, as the desktop shows a plain body's lines.
  .set({ breaks: true });

// A bare web address is read whole before its `_`, `*` or `~` could be emphasis
// (`…/src/__tests__/…`), as the engine's `addresses_as_typed` keeps it; words without a scheme
// (`example.org`) stay words.
parser.core.ruler.disable('linkify');

// An image goes as a link to it, as the engine sends one: Matrix HTML shows only its own media.
parser.renderer.rules.image = (tokens, index, options, env, renderer) => {
  const token = tokens[index];
  const src = parser.utils.escapeHtml(String(token?.attrGet('src') ?? ''));
  const words = renderer.renderInlineAsText(token?.children ?? [], options, env);

  return `<a href="${src}">${words ? parser.utils.escapeHtml(words) : src}</a>`;
};

/** Characters some Markdown needs: text without any is plain, and isn't parsed at all. */
const MAYBE_MARKDOWN = /[*_`~#>|[<\\&=+-]|^ {0,3}\d{1,9}[.)](?:\s|$)|^(?: {4}| {0,3}\t)/m;

/** Block tokens of plain paragraphs. */
const PLAIN_BLOCKS = new Set(['paragraph_open', 'paragraph_close', 'inline']);

/** Inline tokens of plain words. */
const PLAIN_INLINES = new Set(['text', 'softbreak', 'hardbreak']);

/** `text` as Matrix HTML, or `null` when it uses no Markdown (plain words, a bare address). */
export function markdownHtml(text: string): string | null {
  if (!MAYBE_MARKDOWN.test(text)) return null;
  const env = {};
  const tokens = parser.parse(text, env);

  // A bare address is plain: plain text links it too.
  const formatted = tokens.some(
    (token) =>
      !PLAIN_BLOCKS.has(token.type) ||
      (token.children ?? []).some(
        (child) => !PLAIN_INLINES.has(child.type) && child.markup !== 'linkify',
      ),
  );

  if (!formatted) return null;

  return parser.renderer
    .render(tokens, parser.options, env)
    .replace(/<li>(\s*<p>)?\[ \] /g, '<li>$1☐ ')
    .replace(/<li>(\s*<p>)?\[[xX]\] /g, '<li>$1☑ ');
}
