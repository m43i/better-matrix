//! Semantic colours for the whole app. Views read roles (`sidebar_text`, `unread`, …), never
//! raw colours; the theme chosen for the mode showing fills them ([`Palette::new`]).

use rune::{Color, oklch, oklcha_mapped};

use crate::state::{Colors, Role};

/// Every colour role the UI paints with.
#[derive(Clone, Copy, Debug)]
pub struct Palette {
    /// Which colours these are ([`Colors::identity`]), for a memo's version.
    pub identity: u64,
    pub dark: bool,
    pub rail_bg: Color,
    pub sidebar_bg: Color,
    pub sidebar_text: Color,
    pub sidebar_text_muted: Color,
    pub sidebar_hover: Color,
    pub sidebar_selected: Color,
    pub sidebar_selected_text: Color,
    /// Behind a room or direct chat with something new in it.
    pub sidebar_unread: Color,
    pub sidebar_divider: Color,
    pub bg: Color,
    pub surface: Color,
    pub text: Color,
    pub text_muted: Color,
    pub divider: Color,
    pub hover: Color,
    /// Behind other people's messages in chat bubbles.
    pub bubble: Color,
    /// Behind the user's own messages in chat bubbles.
    pub bubble_own: Color,
    /// The time and status inside a bubble: muted, yet clear on either bubble.
    pub bubble_meta: Color,
    /// The sidebar's muted text at its dimmest: a muted room's name.
    pub sidebar_text_dim: Color,
    /// The theme's accent as chosen, for graphics: rings, marks, tints. Words in it take
    /// [`Palette::accent_text`], and a fill words stand on [`Palette::accent_fill`].
    pub accent: Color,
    pub on_accent: Color,
    pub mention: Color,
    pub danger: Color,
    pub success: Color,
    pub warning: Color,
    /// The accent, the danger and the mention colour as text: as chosen where they read on every
    /// ground messages and panels have, else as much lighter or darker as that takes.
    pub accent_text: Color,
    pub danger_text: Color,
    pub mention_text: Color,
    /// The accent under [`Palette::on_accent`], and the other signal colours under white: as
    /// chosen where the words on them read, else as much darker or lighter as that takes.
    pub accent_fill: Color,
    pub danger_fill: Color,
    pub mention_fill: Color,
    pub success_fill: Color,
    /// The colours of code in a known language, by kind of token.
    pub syntax: rune_kit::syntax::SyntaxTheme,
}

impl Palette {
    /// The roles views paint with, from a theme's colours ([`crate::state::themes`]). Whether
    /// it is dark goes by the background, so a dark theme chosen for light mode still draws
    /// code and the sign-in backdrop for a dark background.
    pub fn new(c: &Colors) -> Palette {
        let dark = c.dark();
        // What signal-coloured words stand on: the panes, the bubbles, and the tint a chip or
        // a selected row lays over them.
        let accent = c[Role::Accent];
        let panes = [c[Role::Background], c[Role::Surface], c[Role::Bubble], c[Role::OwnBubble]];
        let tinted = |ground: Color| over(accent.alpha(ACCENT_TINT), ground);
        let grounds = [
            panes[0],
            panes[1],
            panes[2],
            panes[3],
            tinted(panes[0]),
            tinted(panes[1]),
            tinted(panes[2]),
            tinted(panes[3]),
        ];
        let dim = |by: f32| c[Role::SidebarTextMuted].alpha(c[Role::SidebarTextMuted].a * by);
        let sidebar = c[Role::Sidebar];
        Palette {
            identity: c.identity(),
            dark,
            syntax: rune_kit::syntax::SyntaxTheme::neutral(dark),
            rail_bg: c[Role::Rail],
            sidebar_bg: c[Role::Sidebar],
            sidebar_text: c[Role::SidebarText],
            sidebar_text_muted: c[Role::SidebarTextMuted],
            sidebar_hover: c[Role::SidebarHover],
            sidebar_selected: c[Role::SidebarSelected],
            sidebar_unread: c[Role::SidebarUnread],
            sidebar_selected_text: c[Role::SidebarSelectedText],
            sidebar_divider: c[Role::SidebarDivider],
            bg: c[Role::Background],
            surface: c[Role::Surface],
            text: c[Role::Text],
            text_muted: c[Role::TextMuted],
            divider: c[Role::Divider],
            hover: c[Role::Hover],
            bubble: c[Role::Bubble],
            bubble_own: c[Role::OwnBubble],
            bubble_meta: c[Role::BubbleMeta],
            accent: c[Role::Accent],
            on_accent: c[Role::OnAccent],
            mention: c[Role::Mention],
            danger: c[Role::Danger],
            success: c[Role::Success],
            warning: c[Role::Warning],
            sidebar_text_dim: [0.6, 0.7, 0.8, 0.9]
                .map(dim)
                .into_iter()
                .find(|&color| contrast(over(color, sidebar), sidebar) >= TEXT_CONTRAST)
                .unwrap_or(c[Role::SidebarTextMuted]),
            accent_text: legible(accent, &grounds),
            danger_text: legible(c[Role::Danger], &panes),
            mention_text: legible(c[Role::Mention], &panes[..1]),
            accent_fill: legible(accent, &[c[Role::OnAccent]]),
            danger_fill: legible(c[Role::Danger], &[Color::WHITE]),
            mention_fill: legible(c[Role::Mention], &[Color::WHITE]),
            success_fill: legible(c[Role::Success], &[Color::WHITE]),
        }
    }

    /// The palette for words standing on `fill` over a pane or a panel, as a picked row's and a
    /// marked message's do: its text roles as they are where they read there, else as much
    /// lighter or darker as that takes.
    pub fn on(&self, fill: Color) -> Palette {
        let grounds = [self.bg, self.surface].map(|ground| over(fill, ground));
        let tinted = grounds.map(|ground| over(self.accent.alpha(ACCENT_TINT), ground));
        Palette {
            text: legible(self.text, &grounds),
            text_muted: legible(self.text_muted, &grounds),
            accent_text: legible(self.accent_text, &tinted),
            ..*self
        }
    }

    /// `color` for words on a pane tinted with `tint` of it: a chip saying a state in its colour.
    pub fn on_tint(&self, color: Color, tint: f32) -> Color {
        legible(color, &[self.bg, self.surface].map(|ground| over(color.alpha(tint), ground)))
    }
}

/// The Default theme's palette, light or dark.
#[cfg(test)]
pub fn palette(dark: bool) -> Palette {
    Palette::new(&crate::state::default_colors(dark))
}

/// The contrast text needs against what it stands on (WCAG 2.2, 1.4.3).
pub const TEXT_CONTRAST: f32 = 4.5;

/// How strong the accent's tint gets behind words in the accent: a chip, a mention.
pub const ACCENT_TINT: f32 = 0.16;

/// How far two opaque colours stand apart (WCAG's contrast ratio): 1 for the same, 21 for black
/// on white.
pub fn contrast(a: Color, b: Color) -> f32 {
    let (a, b) = (a.luminance() + 0.05, b.luminance() + 0.05);
    a.max(b) / a.min(b)
}

/// `top` laid over the opaque `ground`.
pub(super) fn over(top: Color, ground: Color) -> Color {
    let lay = |top_light: f32, light: f32| top_light * top.a + light * (1.0 - top.a);
    Color { r: lay(top.r, ground.r), g: lay(top.g, ground.g), b: lay(top.b, ground.b), a: 1.0 }
}

/// `color` where it reads on all of `grounds` ([`TEXT_CONTRAST`]); else the nearest shade of it
/// that does, keeping its hue: lighter on dark grounds, darker on light ones.
pub fn legible(color: Color, grounds: &[Color]) -> Color {
    // A see-through colour shows as what it makes with the ground.
    let worst = |color: Color| {
        grounds.iter().map(|&ground| contrast(over(color, ground), ground)).fold(f32::INFINITY, f32::min)
    };
    if worst(color) >= TEXT_CONTRAST {
        return color;
    }
    // Black reads better than white on a ground lighter than this.
    const MIDDLE: f32 = 0.179;
    let darkest = grounds.iter().map(|ground| ground.luminance()).fold(f32::INFINITY, f32::min);
    let step = if darkest > MIDDLE { -0.01 } else { 0.01 };
    let [lightness, a, b, alpha] = color.to_oklab();
    let (chroma, hue) = (a.hypot(b), b.atan2(a).to_degrees());
    (1..=100u8)
        .map(|steps| oklcha_mapped((lightness + step * f32::from(steps)).clamp(0.0, 1.0), chroma, hue, alpha))
        .find(|&shade| worst(shade) >= TEXT_CONTRAST)
        .unwrap_or(if step < 0.0 { Color::BLACK } else { Color::WHITE })
}

/// A stable colour per Matrix ID, for avatars and sender names. White initials read on it at
/// every hue.
pub fn identity_color(id: &str) -> Color {
    // FNV-1a: stable across runs and platforms, unlike `DefaultHasher`.
    let hash = id.bytes().fold(0x811c_9dc5_u32, |h, b| (h ^ u32::from(b)).wrapping_mul(0x0100_0193));
    let hue = (hash % 360) as f32;
    oklch(0.535, 0.13, hue)
}

/// Type scale.
/// The height of every pane's header (sidebar, room, thread, overview), so their dividers meet
/// in one line across the window.
pub const HEADER_HEIGHT: f32 = 56.0;

pub mod font {
    use rune::TextStyle;

    pub const WORKSPACE: TextStyle = TextStyle::new(17.0, 700.0);
    pub const HEADER: TextStyle = TextStyle::new(16.0, 700.0);
    pub const BODY: TextStyle = TextStyle::new(15.0, 400.0).lh(22.0);
    pub const BODY_STRONG: TextStyle = TextStyle::new(15.0, 700.0);
    /// An emoji-only message: the body, three times as big.
    pub const EMOJI_ONLY: TextStyle = TextStyle::new(45.0, 400.0).lh(54.0);
    pub const NAV: TextStyle = TextStyle::new(15.0, 400.0);
    pub const NAV_STRONG: TextStyle = TextStyle::new(15.0, 700.0);
    pub const SECTION: TextStyle = TextStyle::new(13.0, 600.0);
    /// A section title with something new in it.
    pub const SECTION_STRONG: TextStyle = TextStyle::new(13.0, 700.0);
    pub const META: TextStyle = TextStyle::new(12.0, 400.0);
    pub const BADGE: TextStyle = TextStyle::new(11.0, 700.0);
    /// A tag beside a name, such as the space a room on Home comes from.
    pub const TAG: TextStyle = TextStyle::new(11.0, 500.0);
    pub const TITLE: TextStyle = TextStyle::new(28.0, 700.0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_color_should_be_stable_per_id() {
        assert_eq!(identity_color("@a:example.org"), identity_color("@a:example.org"));
    }

    #[test]
    fn a_see_through_colour_should_be_made_to_read_as_it_shows() {
        let faint = Color::BLACK.alpha(0.1);
        let shown = over(legible(faint, &[Color::WHITE]), Color::WHITE);
        assert!(contrast(shown, Color::WHITE) >= TEXT_CONTRAST, "{shown:?}");
    }

    #[test]
    fn identity_color_should_differ_between_ids() {
        assert_ne!(identity_color("@a:example.org"), identity_color("@b:example.org"));
    }

    #[test]
    fn initials_should_read_on_every_identity_colour() {
        for id in 0..720 {
            let ratio = contrast(Color::WHITE, identity_color(&format!("@person{id}:example.org")));
            assert!(ratio >= TEXT_CONTRAST, "{ratio}");
        }
    }

    #[test]
    fn signal_colours_should_read_as_text_and_under_text_in_every_theme() {
        for preset in crate::state::Preset::ALL {
            for dark in [true, false] {
                let p = Palette::new(&preset.colors(dark));
                for ground in [p.bg, p.surface, p.bubble, p.bubble_own] {
                    for color in [p.accent_text, p.danger_text] {
                        assert!(contrast(color, ground) >= TEXT_CONTRAST, "{} dark: {dark}", preset.id());
                    }
                }
                assert!(contrast(p.on_accent, p.accent_fill) >= TEXT_CONTRAST, "{} dark: {dark}", preset.id());
                for fill in [p.danger_fill, p.mention_fill, p.success_fill] {
                    assert!(contrast(Color::WHITE, fill) >= TEXT_CONTRAST, "{} dark: {dark}", preset.id());
                }
            }
        }
    }

    #[test]
    fn a_colour_that_reads_should_stay_as_chosen() {
        let chosen = oklch(0.4, 0.1, 260.0);
        assert_eq!(legible(chosen, &[Color::WHITE]), chosen);
    }
}
