// The desktop's palette (apps/desktop/src/ui/theme.rs), as sRGB: the same roles, so both apps
// share one design. Views read roles, never raw colours.

export interface Palette {
  railBg: string;
  sidebarBg: string;
  sidebarText: string;
  sidebarTextMuted: string;
  sidebarHover: string;
  sidebarSelected: string;
  sidebarSelectedText: string;
  sidebarDivider: string;
  bg: string;
  /**
   * Behind a sheet's content: the background, or clear where the system draws the sheet's own
   * (iOS 26's glass, `PaletteProvider`).
   */
  sheet: string;
  surface: string;
  text: string;
  textMuted: string;
  divider: string;
  hover: string;
  /** Behind other people's messages in chat bubbles. */
  bubble: string;
  /** Behind the user's own messages in chat bubbles. */
  bubbleOwn: string;
  /** The time and status inside a bubble: muted, yet clear on either bubble. */
  bubbleMeta: string;
  accent: string;
  onAccent: string;
  mention: string;
  danger: string;
  success: string;
  warning: string;
  /**
   * The signal colours as words: as chosen where they read on every ground words stand on, else
   * as much lighter or darker as that takes. The plain ones are for graphics: lines, tints, icons.
   */
  accentText: string;
  dangerText: string;
  mentionText: string;
  successText: string;
  warningText: string;
  /** The signal colours under white words and icons: as chosen where those read, else darker. */
  accentFill: string;
  dangerFill: string;
  mentionFill: string;
  successFill: string;
  /** Dimmed backdrop behind dialogs and the attachment preview. */
  scrim: string;
  dark: boolean;
}

/** A palette before its text and fill roles are worked out from it. */
type Colors = Omit<Palette, `${Signal}Text` | `${Exclude<Signal, 'warning'>}Fill`>;

type Signal = 'accent' | 'danger' | 'mention' | 'success' | 'warning';

/** The contrast text needs against what it stands on (WCAG 2.2, 1.4.3). */
export const TEXT_CONTRAST = 4.5;

/** How strong a signal colour's tint gets behind words in it: a chip, a mention. */
const TINT = 0.16;

const common = {
  accent: '#3b82f6',
  onAccent: '#ffffff',
  mention: '#ef4444',
  danger: '#ef4444',
  success: '#45b164',
  warning: '#efa831',
};

const darkColors: Colors = {
  railBg: '#0f0f0f',
  sidebarBg: '#171717',
  sidebarText: '#e5e5e5',
  sidebarTextMuted: '#a3a3a3',
  sidebarHover: '#ffffff0f',
  sidebarSelected: '#1e3a8a',
  sidebarSelectedText: '#bfdbfe',
  sidebarDivider: '#404040',
  bg: '#171717',
  sheet: '#171717',
  surface: '#262626',
  text: '#e5e5e5',
  textMuted: '#a3a3a3',
  divider: '#404040',
  hover: '#ffffff0d',
  bubble: '#2b2b2b',
  bubbleOwn: '#1e2638',
  bubbleMeta: '#a3a3a3',
  scrim: '#000000b3',
  dark: true,
  ...common,
};

const lightColors: Colors = {
  railBg: '#f3f4f6',
  sidebarBg: '#f9fafb',
  sidebarText: '#333333',
  sidebarTextMuted: '#6b7280',
  sidebarHover: '#0000000d',
  sidebarSelected: '#e0f2fe',
  sidebarSelectedText: '#1e3a8a',
  sidebarDivider: '#e5e7eb',
  bg: '#ffffff',
  sheet: '#ffffff',
  surface: '#f9fafb',
  text: '#333333',
  textMuted: '#6b7280',
  divider: '#e5e7eb',
  hover: '#0000000a',
  bubble: '#eef0f3',
  bubbleOwn: '#dfe9fb',
  bubbleMeta: '#4b5563',
  scrim: '#00000080',
  dark: false,
  ...common,
};

export const dark = palette(darkColors);

export const light = palette(lightColors);

/** The same with more contrast, as the system asks (the desktop's `with_more_contrast`). */
export const darkContrast = palette(moreContrast(darkColors));

export const lightContrast = palette(moreContrast(lightColors));

function palette(colors: Colors): Palette {
  const panes = [colors.bg, colors.surface, colors.bubble, colors.bubbleOwn];

  const text = (color: string) =>
    legible(color, [...panes, ...panes.map((pane) => over(color, TINT, pane))]);

  const fill = (color: string) => legible(color, [colors.onAccent]);

  return {
    ...colors,
    accentText: text(colors.accent),
    dangerText: text(colors.danger),
    mentionText: text(colors.mention),
    successText: text(colors.success),
    warningText: text(colors.warning),
    accentFill: fill(colors.accent),
    dangerFill: fill(colors.danger),
    mentionFill: fill(colors.mention),
    successFill: fill(colors.success),
  };
}

/** Muted text, the time in a bubble and the dividers, drawn closer to the text they sit by. */
function moreContrast(colors: Colors): Colors {
  return {
    ...colors,
    textMuted: over(colors.text, 0.5, colors.textMuted),
    bubbleMeta: over(colors.text, 0.5, colors.bubbleMeta),
    sidebarTextMuted: over(colors.sidebarText, 0.5, colors.sidebarTextMuted),
    divider: over(colors.text, 0.25, colors.divider),
    sidebarDivider: over(colors.sidebarText, 0.25, colors.sidebarDivider),
  };
}

function channels(hex: string): [number, number, number] {
  const value = parseInt(hex.slice(1, 7), 16);

  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function hexOf(rgb: readonly number[]): string {
  return `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

/** `color` at `alpha` laid over the opaque `ground`. */
export function over(color: string, alpha: number, ground: string): string {
  const [top, under] = [channels(color), channels(ground)];

  return hexOf(top.map((v, i) => v * alpha + (under[i] ?? 0) * (1 - alpha)));
}

function luminance(hex: string): number {
  const light = (v: number) => {
    const c = v / 255;

    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };

  const [r, g, b] = channels(hex);

  return 0.2126 * light(r) + 0.7152 * light(g) + 0.0722 * light(b);
}

/** How far two opaque colours stand apart (WCAG's contrast ratio): 1 for the same, up to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a) + 0.05, luminance(b) + 0.05];

  return Math.max(x, y) / Math.min(x, y);
}

/**
 * `color` where it reads on all of `grounds`, else the nearest shade of it that does: mixed with
 * white on dark grounds, with black on light ones.
 */
export function legible(color: string, grounds: readonly string[]): string {
  const reads = (shade: string) => grounds.every((g) => contrast(shade, g) >= TEXT_CONTRAST);
  // Black reads better than white on a ground lighter than this.
  const toward = Math.min(...grounds.map(luminance)) > 0.179 ? '#000000' : '#ffffff';

  for (let step = 0; step < 100; step++) {
    const shade = over(toward, step / 100, color);

    if (reads(shade)) return shade;
  }

  return toward;
}

/** Sender names' colours, worked out once per person's hue and palette. */
const nameColors = new Map<string, string>();

/** A person's colour for their name on a message: `identityColor` where it reads there. */
export function nameColor(id: string, on: Palette): string {
  const color = identityColor(id);
  const key = `${color}${on.bg}`;
  const known = nameColors.get(key);

  if (known) return known;
  const readable = legible(color, [on.bg, on.surface, on.bubble]);
  nameColors.set(key, readable);

  return readable;
}

/**
 * A stable colour per Matrix ID, for avatars and sender names: the desktop's `identity_color`,
 * dark enough for the white initials on it.
 */
export function identityColor(id: string): string {
  // FNV-1a over UTF-8 bytes, as the desktop hashes, so a person has one colour everywhere.
  let hash = 0x811c9dc5;

  for (const byte of new TextEncoder().encode(id)) {
    hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  }

  return oklchToHex(0.535, 0.13, hash % 360);
}

/** OKLCH to `#rrggbb`, clamped to sRGB. */
export function oklchToHex(l: number, c: number, hue: number): string {
  const h = (hue * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const [L, M, S] = [l_ ** 3, m_ ** 3, s_ ** 3];

  const linear = [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ];

  return (
    '#' +
    linear
      .map((x) => {
        const v = Math.min(1, Math.max(0, x));
        const srgb = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;

        return Math.round(srgb * 255)
          .toString(16)
          .padStart(2, '0');
      })
      .join('')
  );
}

/** The desktop's type scale, at the same sizes: phones read them at arm's length too. */
export const font = {
  workspace: { fontSize: 17, fontWeight: '700' },
  header: { fontSize: 16, fontWeight: '700' },
  body: { fontSize: 15, fontWeight: '400', lineHeight: 22 },
  bodyStrong: { fontSize: 15, fontWeight: '700' },
  /** An emoji-only message: the body, three times as big. */
  emojiOnly: { fontSize: 45, fontWeight: '400', lineHeight: 54 },
  nav: { fontSize: 15, fontWeight: '400' },
  navStrong: { fontSize: 15, fontWeight: '700' },
  section: { fontSize: 13, fontWeight: '600' },
  meta: { fontSize: 12, fontWeight: '400' },
  badge: { fontSize: 11, fontWeight: '700' },
  title: { fontSize: 28, fontWeight: '700' },
} as const;
