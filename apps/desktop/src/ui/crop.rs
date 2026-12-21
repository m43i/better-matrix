//! The crop dialog: a picture moved and zoomed behind a frame, which shows the part that is used.

use rune::{Color, El, SurfaceFit, col, el, icon, row, text};
use rune_kit::image_zoom::math::{STEP, ZoomBounds, wheel_zoom_factor};

use super::components::{ButtonKind, button, dialog, icon_button};
use super::icons;
use super::theme::{Palette, font};
use crate::i18n::{t, tf};
use crate::state::{CropFor, Cutting, ImageStatus, PictureCrop, State};

/// The frame before the picture is here.
const WAITING: f32 = 320.0;

pub fn dialog_for(s: &State, p: &Palette) -> Option<El> {
    let crop = s.crop.as_ref()?;
    let upload = matches!(crop.crop_for, CropFor::Upload { .. });
    let bounds = crop.bounds();
    let ready = bounds.is_some() && !crop.busy();
    let frame = match (&crop.picture, bounds) {
        (ImageStatus::Ready(image), Some(bounds)) => picture(crop, image, bounds),
        _ => el()
            .key("crop-waiting")
            .size(WAITING, WAITING)
            .radius(8.0)
            .fill(p.bg)
            .center()
            .child(icon(&icons::IMAGE, 32.0).color(p.text_muted)),
    };
    let problem = match (&crop.picture, &crop.cutting) {
        (ImageStatus::Failed(error), _) | (_, Cutting::Failed(error)) => Some(tf!("crop.failed", error = error)),
        _ => None,
    };
    let hint = if upload { t!("crop.upload_hint") } else { t!("crop.hint") };
    let content = col()
        .w_full()
        .items_center()
        .gap(12.0)
        .child(frame)
        .child(zoom_buttons(bounds.filter(|_| !crop.busy()), p))
        .children(problem.map(|problem| super::components::problem(&problem, p).key("crop-problem").font(font::META)))
        .child(text(hint).font(font::META).color(p.text_muted).wrap());
    let mut buttons = vec![
        button(t!("common.cancel"), ButtonKind::Secondary, true, p).key("crop-cancel").on_press(State::close_modal),
    ];
    if crop.offers_original() {
        buttons.push(
            button(t!("crop.original"), ButtonKind::Secondary, !crop.busy(), p)
                .key("crop-original")
                .on_press(State::use_original_picture),
        );
    }
    let save = if crop.busy() { t!("packs.saving") } else { t!("crop.use") };
    buttons.push(button(save, ButtonKind::Primary, ready, p).key("crop-use").on_press(State::cut_picture));
    Some(dialog("crop", t!("crop.title"), content, buttons, p).w(488.0))
}

/// The frame with the picture behind it: dragging moves it, the wheel zooms at the pointer.
fn picture(crop: &PictureCrop, image: &rune::Image, bounds: ZoomBounds) -> El {
    let (w, h) = (bounds.viewport_width, bounds.viewport_height);
    let view = crop.view.shown(&bounds);
    let (width, height) = (bounds.width * view.scale, bounds.height * view.scale);
    // A profile or room picture shows with the corners it will have.
    let radius = if matches!(crop.crop_for, CropFor::Upload { .. }) { 8.0 } else { w * 0.22 };
    let picture = el()
        .key("crop-picture")
        .absolute((w - width) / 2.0 + view.x, (h - height) / 2.0 + view.y)
        .size(width, height)
        .role("img")
        .label(t!("crop.title"))
        .pixels_fit(image.pixels(), SurfaceFit::Fit)
        .cursor(rune::Cursor::Grab)
        .on_drag(move |s: &mut State, drag, tx| {
            if let Some(crop) = s.crop.as_mut().filter(|crop| !crop.busy()) {
                tx.instant();
                crop.view.pan(drag, &bounds);
            }
        });
    el().key("crop-frame")
        .size(w, h)
        .clip_rounded(radius)
        .fill(Color::BLACK.alpha(0.2))
        .on_wheel(move |s: &mut State, wheel, tx| {
            if let Some(crop) = s.crop.as_mut().filter(|crop| !crop.busy()) {
                tx.instant();
                let anchor = [wheel.x - w / 2.0, wheel.y - h / 2.0];
                crop.view.zoom(wheel_zoom_factor(-wheel.dy), anchor, &bounds);
            }
            true
        })
        .child(picture)
}

fn zoom_buttons(bounds: Option<ZoomBounds>, p: &Palette) -> El {
    let step = |glyph, label: &str, key: &str, factor: f32| {
        icon_button(glyph, label, false, p.text_muted, p)
            .key(key.to_owned())
            .focusable(bounds.is_some())
            .opacity(if bounds.is_some() { 1.0 } else { 0.55 })
            .on_press(move |s: &mut State, tx: &mut rune::Tx| {
                if let (Some(crop), Some(bounds)) = (&mut s.crop, bounds) {
                    tx.instant();
                    crop.view.zoom(factor, [0.0; 2], &bounds);
                }
            })
    };
    row().gap(8.0).child(step(&icons::MINUS, t!("location.zoom_out"), "crop-zoom-out", 1.0 / STEP)).child(step(
        &icons::PLUS,
        t!("location.zoom_in"),
        "crop-zoom-in",
        STEP,
    ))
}
