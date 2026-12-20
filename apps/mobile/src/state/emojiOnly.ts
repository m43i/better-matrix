// Which messages are emoji only: one to four emoji and nothing else, which the timeline draws
// large (ADR 0006). The desktop's rule (apps/desktop/src/state/emoji_only.rs);
// `emoji_only.json` beside it holds the cases both must agree on.

import type { Block } from './html';

// One emoji: a flag (two letters), a keycap, or a pictograph that shows as one (by itself, or
// asked to by U+FE0F or a skin tone), with the pictographs joined to it and a flag's tags. No
// emoji joins more than four or has more than seven tags: the bounds keep a long hostile chain
// from costing seconds of backtracking. A pictograph with no character assigned (Cn) is an emoji
// newer than the engine's tables.
const EMOJI =
  /(?:\p{RI}{2}|[0-9#*]\u{FE0F}?\u{20E3}|(?:(?:(?!\p{RI})\p{Emoji_Presentation}|(?=\p{Cn})\p{Extended_Pictographic})(?:\p{Emoji_Modifier}|\u{FE0F})?|\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|\u{FE0F}))[\u{E0020}-\u{E007F}]{0,7}(?:\u{200D}\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|\u{FE0F})?){0,3})/u;

// With the literal's own flags: Babel rewrites a `u` literal into one without it.
const EMOJI_ONLY = new RegExp(`^(?:\\s*${EMOJI.source}){1,4}\\s*$`, EMOJI.flags);

const LEADING = new RegExp(`^${EMOJI.source}`, EMOJI.flags);

/** The emoji `text` starts with, if any. */
export function leadingEmoji(text: string): string | null {
  return LEADING.exec(text)?.[0] ?? null;
}

/** What a custom emoji counts as. */
const STAND_IN = '🙂';

/** Whether emoji-only `blocks` hold a custom emoji. */
export function holdsEmote(blocks: readonly Block[]): boolean {
  return blocks.some(
    (block) =>
      block.type === 'paragraph' && block.inlines.some((inline) => inline.type === 'emote'),
  );
}

/**
 * Whether a message's `blocks` are emoji only. A custom emoji counts as one; formatting of any
 * kind makes it words.
 */
export function emojiOnly(blocks: readonly Block[]): boolean {
  const words: string[] = [];

  for (const block of blocks) {
    if (block.type !== 'paragraph') return false;

    for (const inline of block.inlines) {
      if (inline.type === 'emote') words.push(STAND_IN);
      else if (inline.type === 'text' && Object.keys(inline.marks).length === 0)
        words.push(inline.text);
      else return false;
    }

    words.push('\n');
  }

  return EMOJI_ONLY.test(words.join(''));
}
