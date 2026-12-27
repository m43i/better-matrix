//! Finding and gathering people: the top bar with its search, the open room's member list and
//! info, and the invite dialog.

use matrix_core::{Person, RoomSummary};
use rune::{ChromeInsets, Color, El, ScrollSpec, col, el, icon, row, text, text_input};

use super::components::{ButtonKind, button, closable_dialog, field_input, media_avatar};
use super::icons;
use super::room::display_name;
use super::search::highlighted;
use super::theme::{Palette, font, legible, over};
use crate::i18n::{t, tf};
use crate::state::{AccountData, MediaCache, State};

/// The search field's key.
const SEARCH: &str = "top-search";
/// The search field's frame, which its results anchor to when there is no banner.
pub(super) const SEARCH_ANCHOR: &str = "search-anchor";
/// The members button's key, which the member list anchors to.
pub const MEMBERS: &str = "room-members";
/// The info button's key, which the room's info anchors to.
pub const INFO: &str = "room-info";

/// The top bar's height; the search's backdrop starts below it.
pub const TOP_BAR_HEIGHT: f32 = 44.0;
/// The account shortcuts beside the search.
pub const SAVED: &str = "top-saved";
pub const DRAFTS: &str = "top-drafts";
/// Both buttons and their gaps, balanced by a spacer to keep the search centered.
const ACTIONS_SPAN: f32 = 2.0 * (30.0 + 8.0);

/// The window's top bar with the account's search, saved messages and drafts.
pub fn top_bar(s: &State, account: &AccountData, p: &Palette, chrome: ChromeInsets) -> El {
    let placeholder = tf!("search.placeholder", account = s.settings.person_name(&account.summary.display_name));
    let pill_palette = *p;
    // The field's own ground is lighter than the bar the sidebar's quiet text is made for.
    let quiet = legible(p.sidebar_text_muted, &[over(p.sidebar_hover, p.rail_bg)]);
    let field = if s.popover == Some(crate::state::Popover::Search) {
        let input = text_input(&s.search.field, font::BODY)
            .key(SEARCH)
            .single_line()
            .label(placeholder.clone())
            .placeholder(placeholder, quiet)
            .color(p.sidebar_text)
            .grow(1.0)
            .min_h(24.0)
            .on_edit(|s: &mut State| &mut s.search.field)
            .on_input_key(State::search_input_key)
            .pill_style(move |id| super::search::limit_pill(id, &pill_palette))
            // Enter opens a pasted invitation link or a typed address; a limited search finds
            // messages only, and offers no link to open.
            .on_submit(|s: &mut State, tx| {
                if s.search.limited() {
                    return;
                }
                let typed = s.search.query();
                crate::state::navigate_now(s, tx, |s| s.open_typed_link(&typed));
            });
        match super::search::picked_limit(s) {
            Some((list, option)) => {
                input.auto_complete(rune::AutoComplete::List).expanded(true).controls(list).active_descendant(option)
            }
            None => input,
        }
    } else {
        // The closed search is a button: text fields consume their own pointer presses.
        let empty = s.search.field.text.trim().is_empty();
        let label = if empty { placeholder.as_str() } else { s.search.field.text.as_str() };
        row()
            .key(SEARCH)
            .grow(1.0)
            .h_full()
            .center_y()
            .role("button")
            .label(label.to_owned())
            .shortcut_hint(crate::state::Shortcut::Search.label())
            .focusable(true)
            .cursor(rune::Cursor::Pointer)
            .child(text(label.to_owned()).font(font::BODY).color(if empty { quiet } else { p.sidebar_text }).truncate())
            .on_press(State::open_search)
    };
    let search = row()
        .key(SEARCH_ANCHOR)
        .role("search")
        .on_press(State::open_search)
        .grow(1.0)
        .min_w(0.0)
        .max_w(640.0)
        .h(30.0)
        .px(10.0)
        .gap(8.0)
        .center_y()
        .radius(8.0)
        .fill(p.sidebar_hover)
        .border(1.0, p.sidebar_divider)
        .child(icon(&icons::SEARCH, 16.0).color(quiet))
        .children(super::search::active_filter(s, p))
        .child(field)
        .child(text(crate::state::Shortcut::Search.label()).font(font::META).color(quiet).a11y_hidden());
    // Keep search centered. The spacer already clears part of the left inset.
    let padding = 16.0 + (chrome.leading - ACTIONS_SPAN).max(chrome.trailing);
    row()
        .key("top-bar")
        .role("banner")
        .w_full()
        .h(TOP_BAR_HEIGHT)
        .px(padding)
        .center()
        .fill(p.rail_bg)
        .border_sides([0.0, 0.0, 1.0, 0.0], p.sidebar_divider)
        .child(el().w(ACTIONS_SPAN).h(30.0))
        .child(search)
        .child(
            top_button(
                SAVED,
                &icons::BOOKMARK,
                t!("saved.title"),
                matches!(s.modal, Some(crate::state::Modal::Saved(_))),
                p,
            )
            .on_press(State::open_saved),
        )
        .child(drafts_button(s, account, p))
}

fn top_button(key: &'static str, glyph: &'static rune::Icon, label: &str, open: bool, p: &Palette) -> El {
    el().key(key)
        .ml(8.0)
        .size(30.0, 30.0)
        .radius(8.0)
        .center()
        .fill(if open { p.sidebar_hover.alpha(p.sidebar_hover.a * 2.0) } else { Color::TRANSPARENT })
        .hover(p.sidebar_hover)
        .role("button")
        .label(label)
        .help(label)
        .focusable(true)
        .cursor(rune::Cursor::Pointer)
        .child(icon(glyph, 18.0).color(if open { p.sidebar_text } else { p.sidebar_text_muted }))
}

fn drafts_button(s: &State, account: &AccountData, p: &Palette) -> El {
    let count = s.listed_drafts(account).count();
    let button = top_button(DRAFTS, &icons::PENCIL, t!("drafts.title"), s.drafts_open(), p)
        .on_press(crate::state::navigate(State::open_drafts));
    if count == 0 {
        return button;
    }
    let shown = if count > 99 { "99+".to_owned() } else { count.to_string() };
    button.label(tf!("drafts.count", count = count)).child(
        el().key("top-drafts-count")
            .absolute(18.0, 18.0)
            .h(16.0)
            .min_w(16.0)
            .px(4.0)
            .radius(8.0)
            .center()
            .fill(p.accent_fill)
            .a11y_hidden()
            .child(text(shown).font(font::BADGE).color(p.on_accent)),
    )
}

/// One result or member: a picture, a name, and a line under it.
pub(super) fn person_row(key: String, person: &Person, media: &MediaCache, p: &Palette, query: &str, name: &str) -> El {
    row()
        .key(key)
        .w_full()
        .px(10.0)
        .py(6.0)
        .gap(10.0)
        .center_y()
        .radius(6.0)
        .hover(p.hover.alpha(p.hover.a * 2.0))
        .role("button")
        .focusable(true)
        .cursor(rune::Cursor::Pointer)
        .child(media_avatar(&person.id, name, person.avatar.as_ref(), media, 28.0))
        .child(
            col()
                .grow(1.0)
                .min_w(0.0)
                .child(highlighted(name, query, p))
                .child(highlighted(&person.id, query, p).font(font::META).color(p.text_muted)),
        )
}

/// The members button in a room's header: up to three faces and the count.
pub fn members_button(s: &State, account: &AccountData, room: &RoomSummary, p: &Palette) -> El {
    let count = account.member_count(room);
    let mut faces = row().center_y();
    if let Some(members) = account.members.get(&room.room_id) {
        for (index, person) in members.people.iter().take(3).map(|member| &member.person).enumerate() {
            let face =
                media_avatar(&person.id, &s.settings.person_name(&person.name), person.avatar.as_ref(), &s.media, 22.0)
                    .radius(6.0)
                    .border(1.5, p.bg);
            faces = faces.child(if index == 0 { face } else { face.ml(-6.0) });
        }
    }
    let open = s.side == Some(crate::state::SidePanel::Members);
    row()
        .key(MEMBERS)
        .h(32.0)
        .px(6.0)
        .gap(8.0)
        .center_y()
        .radius(8.0)
        .border(1.0, p.divider)
        .fill(if open { p.hover.alpha(p.hover.a * 2.0) } else { Color::TRANSPARENT })
        .hover(p.hover.alpha(p.hover.a * 2.0))
        .role("button")
        .cursor(rune::Cursor::Pointer)
        .focusable(true)
        .expanded(open)
        .label(tf!("members.count", count = count))
        .child(faces)
        .child(text(count.to_string()).font(font::BODY_STRONG).color(p.text))
        .on_press(State::toggle_members)
}

/// The invite dialog: search the directory (or type a user ID) and invite with a press.
pub fn invite_dialog(s: &State, account: &AccountData, room_id: &str, invited: &[String], p: &Palette) -> El {
    let room = account.room(room_id);
    let title =
        tf!("invite.title", room = room.map_or_else(|| room_id.to_owned(), |room| display_name(room, &s.settings)));
    let field = field_input(&s.invite_search.field, t!("invite.placeholder"), p)
        .key("invite-search")
        .on_edit(|s: &mut State| &mut s.invite_search.field);
    let members = account.members.get(room_id);
    let is_member =
        |id: &str| members.is_some_and(|members| members.people.iter().any(|member| member.person.id == id));
    let mut list = col().w_full().gap(2.0);
    for person in &s.invite_search.people {
        let id = person.id.clone();
        let status = if is_member(&id) {
            Some(t!("invite.member"))
        } else if invited.contains(&id) {
            Some(t!("invite.invited"))
        } else {
            None
        };
        let trailing = match status {
            Some(status) => text(status).font(font::META).color(p.text_muted),
            None => button(t!("invite.invite"), ButtonKind::Secondary, true, p)
                .key(format!("invite-{id}"))
                .label(format!("{}, {}", t!("invite.invite"), s.settings.person_name(&person.name)))
                .on_press(move |s: &mut State| s.invite(&id)),
        };
        list = list.child(
            person_row(
                format!("invitee-{}", person.id),
                person,
                &s.media,
                p,
                &s.invite_search.query(),
                &s.settings.person_name(&person.name),
            )
            // The button in it is what is pressed.
            .role("listitem")
            .focusable(false)
            .cursor(rune::Cursor::Default)
            .child(trailing),
        );
    }
    let content = col()
        .w_full()
        .gap(10.0)
        .child(field)
        .child(col().w_full().max_h(320.0).scroll(ScrollSpec { stick_bottom: false }).child(list));
    closable_dialog("invite-dialog", &title, content, Vec::new(), p)
}
