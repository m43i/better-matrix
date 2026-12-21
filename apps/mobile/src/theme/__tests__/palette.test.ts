import {
  contrast,
  dark,
  darkContrast,
  identityColor,
  legible,
  light,
  lightContrast,
  nameColor,
  over,
  type Palette,
  TEXT_CONTRAST,
} from '../palette';

const palettes: [string, Palette][] = [
  ['dark', dark],
  ['light', light],
  ['dark with more contrast', darkContrast],
  ['light with more contrast', lightContrast],
];

/** Plenty of Matrix IDs: between them, their hues go round the wheel. */
const people = Array.from({ length: 400 }, (_, n) => `@person-${n}:example.org`);

const worst = (color: string, grounds: string[]) =>
  Math.min(...grounds.map((ground) => contrast(color, ground)));

describe.each(palettes)('%s', (_, p) => {
  const panes = [p.bg, p.surface, p.bubble, p.bubbleOwn];

  it('body text should read on every pane', () => {
    expect(worst(p.text, panes)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });

  it('muted text should read where it stands', () => {
    expect(worst(p.textMuted, [p.bg, p.surface])).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    expect(worst(p.bubbleMeta, [p.bubble, p.bubbleOwn])).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    expect(worst(p.sidebarTextMuted, [p.sidebarBg])).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });

  it('a signal colour in words should read on every pane and on its own tint', () => {
    const words = [
      [p.accentText, p.accent],
      [p.dangerText, p.danger],
      [p.mentionText, p.mention],
      [p.successText, p.success],
      [p.warningText, p.warning],
    ] as const;

    for (const [text, signal] of words) {
      const grounds = [...panes, ...panes.map((pane) => over(signal, 0.16, pane))];
      expect(worst(text, grounds)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    }
  });

  it('words on a filled button or badge should read', () => {
    const fills = [p.accentFill, p.dangerFill, p.mentionFill, p.successFill];
    expect(worst(p.onAccent, fills)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });

  it("everyone's name should read in their colour", () => {
    const least = people.map((id) => worst(nameColor(id, p), [p.bg, p.surface, p.bubble]));
    expect(Math.min(...least)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });
});

it('white initials should read on everyone’s colour', () => {
  const least = people.map((id) => contrast('#ffffff', identityColor(id)));
  expect(Math.min(...least)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
});

it('more contrast should set muted text and dividers further off the background', () => {
  for (const [plain, more] of [
    [dark, darkContrast],
    [light, lightContrast],
  ] as const) {
    expect(contrast(more.textMuted, more.bg)).toBeGreaterThan(contrast(plain.textMuted, plain.bg));
    expect(contrast(more.divider, more.bg)).toBeGreaterThan(contrast(plain.divider, plain.bg));
  }
});

it('a colour that reads already should stay as chosen', () => {
  expect(legible('#1d4ed8', ['#ffffff'])).toBe('#1d4ed8');
});
