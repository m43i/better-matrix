//! What the main pane shows when no room is open: the current scope at a glance.

use std::rc::Rc;

use matrix_core::{Activity, ActivityKind, Message, NotificationKind, RoomKind, RoomSummary};
use rune::{El, Icon, ScrollSpec, col, el, icon, row, text};

use super::components::{ButtonKind, account_avatar, badge, button, clock_time, icon_button, local_ms, media_avatar};
use super::icons;
use super::theme::{Palette, font};
use crate::i18n::{t, tf, tp};
use crate::state::{AccountData, Scope, State, navigate};

/// How many entries the Activity card lists before Show more, so Unread below stays in sight.
const ACTIVITY_SHOWN: usize = 3;

pub fn overview(s: &State, account: &AccountData, width: f32, sidebar_shown: bool, p: &Palette) -> El {
    let scope = s.active_scope();
    let data = account.overview(&scope);
    let [gutter, inset] = if width >= 700.0 { [32.0, 28.0] } else { [16.0, 18.0] };
    let home = scope == Scope::Home;
    let (title, greeting, detail, avatar) = match &scope {
        Scope::Home => (
            t!("common.home").to_owned(),
            tf!("overview.welcome", name = s.settings.person_name(&account.summary.display_name)),
            account.summary.id.to_string(),
            account_avatar(&account.summary, &s.media, 52.0),
        ),
        Scope::Space(id) => {
            let space = account.space(id);
            let name = space.map_or_else(|| id.clone(), |space| space.name.clone());
            let members = space.map_or(0, |space| space.members.len());
            (
                name.clone(),
                name.clone(),
                format!("{} · {}", tp!("overview.rooms", data.rooms), tp!("overview.members", members)),
                media_avatar(id, &name, space.and_then(|space| space.avatar.as_ref()), &s.media, 52.0),
            )
        }
    };

    let header = row()
        .key("overview-header")
        .w_full()
        .h(super::theme::HEADER_HEIGHT)
        .px(20.0)
        .center_y()
        .border_sides([0.0, 0.0, 1.0, 0.0], p.divider)
        .child(text(title).font(font::HEADER).color(p.text).truncate());

    let mut hero = col()
        .w_full()
        .padding(inset)
        .gap(18.0)
        .radius(16.0)
        .border(1.0, p.accent.alpha(0.22))
        .gradient(p.surface.mix(p.accent, 0.16), p.bg.mix(p.accent, 0.07))
        .child(
            row().w_full().gap(14.0).center_y().child(avatar).child(
                col()
                    .grow(1.0)
                    .min_w(0.0)
                    .gap(5.0)
                    .child(text(greeting).key("overview-hero").font(font::TITLE).color(p.text).wrap())
                    .child(text(detail).font(font::BODY).color(p.text_muted).truncate()),
            ),
        );
    if home {
        let actions = if width >= 420.0 { row() } else { col() };
        hero = hero.child(
            actions
                .gap(8.0)
                .items_start()
                .children(sidebar_shown.then(|| {
                    shortcut("overview-new-chat", &icons::CHAT, t!("create.chat"), p).on_press(State::open_new_chat)
                }))
                .child(shortcut("overview-saved", &icons::BOOKMARK, t!("saved.title"), p).on_press(State::open_saved)),
        );
    }

    let unread = if data.unread.is_empty() {
        empty_row(&icons::CHECK, t!("overview.caught_up"), t!("overview.caught_up_hint"), p)
    } else {
        data.unread.iter().fold(col().w_full(), |list, room| {
            let message = account.last_message(&room.room_id);
            list.child(room_card(room, message, message.map(|last| last.timestamp_ms), true, s, account, p))
        })
    };
    let unread_count = u64::try_from(data.unread.len()).unwrap_or_default();
    let unread = section(&icons::UNREAD, t!("overview.unread"), unread_count, None, unread, p);

    let recent = if data.recent.is_empty() {
        empty_row(&icons::HISTORY, t!("overview.no_recent"), t!("overview.no_recent_hint"), p)
    } else {
        data.recent.iter().fold(col().w_full(), |list, entry| {
            list.child(room_card(
                entry.room,
                entry.message,
                (entry.activity > 0).then_some(entry.activity),
                false,
                s,
                account,
                p,
            ))
        })
    };
    let recent = section(&icons::CLOCK, t!("overview.recent"), 0, None, recent, p);
    let conversations = if width >= 760.0 {
        row().w_full().gap(18.0).items_start().child(unread.grow(1.0).min_w(0.0)).child(recent.grow(1.0).min_w(0.0))
    } else {
        col().w_full().gap(16.0).child(unread).child(recent)
    };

    let mut body = col().w_full().max_w(1180.0).padding(gutter).gap(22.0).child(hero);
    if home {
        body = body.child(activity_card(s, account, p));
    }
    body = body.child(conversations);
    if let Scope::Space(space) = &scope {
        body = body.child(super::room_discovery::suggestions(s, account, space, p));
    }

    col().key("overview").grow(1.0).h_full().min_w(0.0).fill(p.bg).child(header).child(
        col()
            .key("overview-body")
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .items_center()
            .scroll(ScrollSpec { stick_bottom: false })
            .child(body),
    )
}

fn shortcut(key: &str, glyph: &'static Icon, title: &str, p: &Palette) -> El {
    row()
        .key(key.to_owned())
        .min_h(36.0)
        .px(12.0)
        .gap(8.0)
        .center_y()
        .radius(8.0)
        .fill(p.surface)
        .border(1.0, p.divider)
        .hover(p.hover)
        .role("button")
        .cursor(rune::Cursor::Pointer)
        .focusable(true)
        .label(title.to_owned())
        .child(icon(glyph, 16.0).color(p.accent))
        .child(text(title.to_owned()).font(font::BODY_STRONG).color(p.text))
}

/// A card with a heading: how many it counts, and what `action` does with them.
fn section(glyph: &'static Icon, title: &str, count: u64, action: Option<El>, content: El, p: &Palette) -> El {
    col()
        .w_full()
        .padding(8.0)
        .gap(3.0)
        .radius(12.0)
        .fill(p.surface)
        .border(1.0, p.divider)
        .child(
            row()
                .w_full()
                .center_y()
                .gap(8.0)
                .px(8.0)
                .py(8.0)
                .child(icon(glyph, 17.0).color(p.accent))
                .child(text(title.to_owned()).font(font::HEADER).color(p.text).grow(1.0).min_w(0.0).wrap())
                .children((count > 0).then(|| {
                    text(count.to_string())
                        .font(font::BADGE)
                        .color(p.text)
                        .px(7.0)
                        .py(3.0)
                        .radius(8.0)
                        .fill(p.accent.alpha(0.16))
                }))
                .children(action),
        )
        .child(content)
}

fn empty_row(glyph: &'static Icon, title: &str, hint: &str, p: &Palette) -> El {
    row()
        .w_full()
        .padding(11.0)
        .gap(11.0)
        .radius(8.0)
        .fill(p.bg)
        .center_y()
        .child(
            el().size(34.0, 34.0)
                .radius(9.0)
                .fill(p.accent.alpha(0.12))
                .center()
                .child(icon(glyph, 18.0).color(p.accent)),
        )
        .child(
            col()
                .grow(1.0)
                .min_w(0.0)
                .gap(4.0)
                .child(text(title.to_owned()).font(font::BODY_STRONG).color(p.text).wrap())
                .child(text(hint.to_owned()).font(font::META).color(p.text_muted).wrap()),
        )
}

/// The room name, latest message and attention count. Opens the room in its scope.
fn room_card(
    room: &RoomSummary,
    last: Option<&Message>,
    activity: Option<u64>,
    unread: bool,
    s: &State,
    account: &AccountData,
    p: &Palette,
) -> El {
    let mark = if room.note_to_self {
        room_mark(icon(&icons::NOTE, 18.0).color(p.accent), p)
    } else if room.avatar.is_some() || room.kind == RoomKind::Direct {
        media_avatar(
            room.dm_users.first().unwrap_or(&room.room_id),
            &s.settings.room_name(room),
            room.avatar.as_ref(),
            &s.media,
            34.0,
        )
    } else {
        room_mark(text("#").font(font::HEADER).color(p.accent), p)
    };
    let name = if room.note_to_self { t!("note_to_self.name").into() } else { s.settings.room_name(room) };
    let mut titles =
        col().grow(1.0).min_w(0.0).gap(3.0).child(text(name.as_ref()).font(font::BODY_STRONG).color(p.text).truncate());
    if let Some(message) = last {
        let body = crate::state::preview_text(message);
        let preview = if super::sidebar::dm_partner(room) == Some(message.sender_id.as_str()) {
            body.into_owned()
        } else {
            let sender = if message.sender_id == account.summary.id.as_str() {
                t!("overview.you").into()
            } else {
                s.settings.person_name(&message.sender_name)
            };
            tf!("overview.preview", sender = sender, body = body)
        };
        let kind = NotificationKind::of(&message.content).0;
        titles = titles.child(with_kind(kind, text(preview).font(font::META).color(p.text_muted).truncate(), p));
    }
    let time = activity.map(|at| text(clock_time(local_ms(at))).font(font::META).color(p.text_muted));
    let counts = unread.then(|| badge(room.mentions, p)).flatten();
    let room_id = room.room_id.clone();
    pressable_row(format!("overview-{}{}", if unread { "unread-" } else { "recent-" }, room.room_id), p)
        .label(name)
        .child(mark)
        .child(titles)
        .children(time)
        .children(counts)
        .child(icon(&icons::CHEVRON_RIGHT, 14.0).color(p.text_muted))
        .on_press(crate::state::navigate(move |s| s.select_room(&room_id)))
}

/// `words` previewing a message of `kind`, after its icon unless it is text.
pub(super) fn with_kind(kind: NotificationKind, words: El, p: &Palette) -> El {
    let mark = match kind {
        NotificationKind::Text | NotificationKind::Emote => return words,
        NotificationKind::Image => &icons::IMAGE,
        NotificationKind::Video => &icons::VIDEO,
        NotificationKind::Audio => &icons::AUDIO,
        NotificationKind::Voice => &icons::MIC,
        NotificationKind::File => &icons::FILE,
        NotificationKind::Sticker => &icons::STICKER,
        NotificationKind::Location => &icons::MAP_PIN,
        NotificationKind::Poll => &icons::POLL,
    };
    row().gap(5.0).center_y().min_w(0.0).child(icon(mark, 13.0).color(p.text_muted)).child(words.shrink())
}

/// A card's row: something to press, across the card.
fn pressable_row(key: String, p: &Palette) -> El {
    row()
        .key(key)
        .w_full()
        .px(8.0)
        .py(8.0)
        .gap(10.0)
        .center_y()
        .radius(7.0)
        .hover(p.hover.alpha(p.hover.a * 2.0))
        .role("button")
        .cursor(rune::Cursor::Pointer)
        .focusable(true)
}

/// A card's row with a picture and a title above its detail.
pub(super) fn card_row(key: String, title: String, picture: El, detail: El, p: &Palette) -> El {
    pressable_row(key, p).label(title.clone()).child(picture).child(
        col()
            .grow(1.0)
            .min_w(0.0)
            .gap(3.0)
            .child(text(title).font(font::BODY_STRONG).color(p.text).truncate())
            .child(detail),
    )
}

/// Invitations come first and share the same row budget as the feed, even on Home.
#[derive(Clone, Copy)]
enum ActivityItem {
    Invitation(usize),
    Entry(usize),
}

impl ActivityItem {
    fn key(self, account: &AccountData) -> Option<String> {
        match self {
            Self::Invitation(i) => Some(format!("overview-invitation-{}", account.invitations.get(i)?.room_id)),
            Self::Entry(i) => Some(format!("activity-{}", account.activity.get(i)?.event_id)),
        }
    }

    fn row(self, s: &State, account: &AccountData, p: &Palette) -> El {
        match self {
            Self::Invitation(i) => account
                .invitations
                .get(i)
                .map_or_else(el, |invite| super::room_discovery::invitation_row(s, account, invite, p)),
            Self::Entry(i) => account.activity.get(i).map_or_else(el, |entry| activity_row(s, account, entry, p)),
        }
    }
}

fn activity_items(account: &AccountData) -> impl Iterator<Item = ActivityItem> {
    account
        .shown_invitation_indices()
        .map(ActivityItem::Invitation)
        .chain(account.shown_activity_indices().map(ActivityItem::Entry))
}

fn empty_activity(p: &Palette) -> El {
    empty_row(&icons::BELL, t!("activity.empty"), t!("activity.empty_hint"), p)
}

fn see_all(p: &Palette) -> El {
    icon_button(&icons::CHECK, t!("activity.see_all"), false, p.text_muted, p)
        .key("activity-see-all")
        .help(t!("activity.see_all"))
        .on_press(State::see_all_activity)
}

fn activity_card(s: &State, account: &AccountData, p: &Palette) -> El {
    let invitations = account.shown_invitations().count();
    let unseen = account.shown_activity().filter(|entry| entry.unseen).count();
    let count = u64::try_from(invitations + unseen).unwrap_or_default();
    let see = (unseen > 0).then(|| see_all(p));
    let mut items = activity_items(account).peekable();
    let list = if items.peek().is_none() {
        empty_activity(p)
    } else {
        let rows = col().w_full().children(items.by_ref().take(ACTIVITY_SHOWN).map(|item| item.row(s, account, p)));
        rows.children(items.next().map(|_| {
            row().px(8.0).child(
                button(t!("activity.show_more"), ButtonKind::Link, true, p)
                    .key("activity-show-all")
                    .on_press(navigate(State::open_activity_list)),
            )
        }))
    };
    section(&icons::BELL, t!("activity.title"), count, see, list, p).key("overview-activity")
}

/// Keep just the indices of loaded entries. Rune builds the rows in and around the viewport.
pub fn activity_page(account: &AccountData, limit: usize, p: &Palette) -> El {
    let items: Rc<[_]> = activity_items(account).take(limit).collect();
    let rows = if items.is_empty() {
        empty_activity(p)
    } else {
        let keys = Rc::clone(&items);
        let palette = *p;
        col()
            .key("activity-list")
            .w_full()
            .growth(rune::GrowthSpec::default())
            .virtual_rows(
                items.len(),
                53.0,
                move |s: &State, i| s.active_account().and_then(|a| keys[i].key(a)).unwrap_or_default().into(),
                move |s: &State, i| s.active_account().map_or_else(el, |a| items[i].row(s, a, &palette)),
            )
            .on_visible_rows(|s: &mut State, range| s.activity_visible(range.end))
    };
    let header = row()
        .key("activity-header")
        .w_full()
        .h(super::theme::HEADER_HEIGHT)
        .px(16.0)
        .gap(8.0)
        .center_y()
        .border_sides([0.0, 0.0, 1.0, 0.0], p.divider)
        .child(
            icon_button(&icons::CHEVRON_LEFT, t!("activity.back"), false, p.text, p)
                .key("activity-back")
                .help(t!("activity.back"))
                .on_press(navigate(State::show_overview)),
        )
        .child(text(t!("activity.title")).font(font::HEADER).color(p.text).grow(1.0).min_w(0.0).truncate())
        .children(account.shown_activity().any(|entry| entry.unseen).then(|| see_all(p)));
    col().key("activity").grow(1.0).h_full().min_w(0.0).fill(p.bg).child(header).child(
        col()
            .key("activity-body")
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .items_center()
            .scroll(ScrollSpec { stick_bottom: false })
            .child(
                col()
                    .w_full()
                    .max_w(880.0)
                    .padding(16.0)
                    .child(rows.padding(8.0).radius(12.0).fill(p.surface).border(1.0, p.divider)),
            ),
    )
}

/// One entry: who did what and where, then the message's words; pressing it opens the message.
fn activity_row(s: &State, account: &AccountData, entry: &Activity, p: &Palette) -> El {
    let name = s.settings.person_name(&entry.person.name);
    let room = account.room(&entry.room_id);
    // A chat with that person alone goes by their name already.
    let place = room.filter(|room| room.kind != RoomKind::Direct).map(|room| s.settings.room_name(room));
    let title = match (&entry.kind, place) {
        (ActivityKind::Mention, Some(room)) => tf!("activity.mention_in", name = name, room = room),
        (ActivityKind::Mention, None) => tf!("activity.mention", name = name),
        (ActivityKind::Thread, Some(room)) => tf!("activity.thread_in", name = name, room = room),
        (ActivityKind::Thread, None) => tf!("activity.thread", name = name),
        (ActivityKind::Reaction { .. }, Some(room)) => tf!("activity.reaction_in", name = name, room = room),
        (ActivityKind::Reaction { .. }, None) => tf!("activity.reaction", name = name),
        (ActivityKind::MissedCall { .. }, Some(room)) => tf!("activity.missed_call_in", name = name, room = room),
        (ActivityKind::MissedCall { .. }, None) => tf!("activity.missed_call", name = name),
    };
    let words = match &entry.kind {
        ActivityKind::MissedCall { video } => {
            if *video { t!("call.card.video") } else { t!("call.card.voice") }.to_owned()
        }
        // A reaction is to the user's own message, the others are that person's.
        ActivityKind::Reaction { .. } => {
            crate::state::message_text(entry.message, true, t!("overview.you"), &entry.body)
        }
        _ => crate::state::message_text(entry.message, true, &name, &entry.body),
    };
    let when = super::components::when(entry.timestamp_ms);
    let mut spoken = vec![title.clone(), words.clone(), when.clone()];
    let said = with_kind(entry.message, text(words).font(font::META).color(p.text_muted).truncate(), p);
    let detail = match &entry.kind {
        ActivityKind::Reaction { key } => {
            let custom = key.starts_with("mxc://");
            spoken.insert(1, if custom { t!("emoji.image").to_owned() } else { key.clone() });
            let picture = if custom {
                super::readers::reaction_picture(account, &entry.room_id, key, false, &s.media, p)
            } else {
                text(key.clone()).font(font::BODY).color(p.text).max_w(120.0).truncate()
            };
            row().gap(6.0).center_y().child(picture).child(said.shrink())
        }
        _ => said,
    };
    let picture = media_avatar(
        &entry.person.id,
        &s.settings.person_name(&entry.person.name),
        entry.person.avatar.as_ref(),
        &s.media,
        34.0,
    );
    let opened = entry.clone();
    let mut entry_row = card_row(format!("activity-{}", entry.event_id), title, picture, detail, p)
        .child(text(when).font(font::META).color(p.text_muted));
    if entry.unseen {
        spoken.push(t!("activity.unseen").to_owned());
        entry_row = entry_row.child(el().size(8.0, 8.0).radius(4.0).fill(p.accent));
    }
    spoken.retain(|part| !part.is_empty());
    let entry_row = entry_row.label(spoken.join(", "));
    entry_row.on_press(crate::state::navigate(move |s| s.open_activity(&opened)))
}

pub(super) fn room_mark(content: El, p: &Palette) -> El {
    el().size(34.0, 34.0).radius(8.0).fill(p.accent.alpha(0.12)).center().child(content)
}
