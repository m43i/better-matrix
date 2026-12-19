use std::path::Path;
use std::sync::Arc;

use image::{DynamicImage, ImageDecoder, ImageEncoder, ImageReader, Rgb, RgbImage};
use matrix_core::{DetachedCommands, EngineHandle};
use rune_kit::image_zoom::math::FIT_VIEW;

use super::*;
use crate::demo;
use crate::platform::Shell;
use crate::state::{PickFor, Settings, SettingsSection};

/// A photo taken turned: stored 60×40 with its left third red, it stands 40×60 with the red on
/// top, as its orientation tag says.
fn photo() -> Vec<u8> {
    let picture = RgbImage::from_fn(60, 40, |x, _| if x < 20 { Rgb([250, 0, 0]) } else { Rgb([0, 0, 250]) });
    let turned =
        [b"II*\0\x08\0\0\0".as_slice(), &[1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]].concat();
    let mut bytes = Vec::new();
    let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut bytes, 100);
    encoder.set_exif_metadata(turned).unwrap();
    encoder.write_image(&picture, 60, 40, image::ExtendedColorType::Rgb8).unwrap();
    bytes
}

/// A picture cut to a file: its size, whether it still says how it was taken, and the colours at
/// its top and bottom.
fn cut_to(path: &Path) -> ((u32, u32), bool, [char; 2]) {
    let mut decoder = ImageReader::open(path).unwrap().into_decoder().unwrap();
    let tagged = decoder.exif_metadata().unwrap().is_some();
    let picture = DynamicImage::from_decoder(decoder).unwrap().to_rgb8();
    let (width, height) = picture.dimensions();
    let colour = |y: u32| if picture.get_pixel(width / 2, y)[0] > 125 { 'r' } else { 'b' };
    ((width, height), tagged, [colour(0), colour(height - 1)])
}

fn state() -> (State, DetachedCommands) {
    let (engine, commands) = EngineHandle::detached();
    let mut s = State::new(engine, Shell::headless(), Settings::fixed_english());
    demo::seed(&mut s);
    s.media.attach(Arc::new(|| {}));
    (s, commands)
}

fn ada() -> AccountId {
    AccountId::new("@ada:example.org")
}

/// [`photo`] as a file of its own for one test.
fn photo_file(name: &str) -> PathBuf {
    let path = std::env::temp_dir().join(format!("better-matrix-crop-{}-{name}.jpg", std::process::id()));
    std::fs::write(&path, photo()).unwrap();
    path
}

fn decoded(s: &mut State) {
    if let ImageStatus::Decoding(image) = &s.crop.as_ref().unwrap().picture {
        crate::state::wait_for_image(image);
    }
    assert!(s.crop.as_mut().unwrap().picture.poll());
}

/// The crop dialog on [`photo`] for Ada's profile picture, over Settings.
fn cropping_avatar(name: &str) -> (State, DetachedCommands, PathBuf) {
    let (mut s, mut commands) = state();
    s.show_settings_section(SettingsSection::Profile);
    let path = photo_file(name);
    s.files_picked(PickFor::Avatar(ada()), std::slice::from_ref(&path));
    decoded(&mut s);
    while commands.try_next().is_some() {}
    (s, commands, path)
}

fn avatar_set(commands: &mut DetachedCommands) -> Option<PathBuf> {
    std::iter::from_fn(|| commands.try_next()).find_map(|(_, command)| match command {
        Command::SetAvatar { file, .. } => file,
        _ => None,
    })
}

const BOUNDS: ZoomBounds = ZoomBounds {
    width: 400.0,
    height: 200.0,
    viewport_width: 200.0,
    viewport_height: 200.0,
    max_scale: 8.0,
    fit_bias: [0.0, 0.0],
};

#[test]
fn a_wide_picture_untouched_should_keep_its_middle() {
    assert_eq!(Part::shown(FIT_VIEW, &BOUNDS), Part { left: 0.25, top: 0.0, width: 0.5, height: 1.0 });
}

#[test]
fn a_picture_moved_right_should_keep_its_left() {
    let part = Part::shown(ZoomView { scale: 1.0, x: 100.0, y: 0.0 }, &BOUNDS);
    assert_eq!(part, Part { left: 0.0, top: 0.0, width: 0.5, height: 1.0 });
}

#[test]
fn a_picture_zoomed_in_should_keep_less_of_it() {
    let part = Part::shown(ZoomView { scale: 2.0, x: 0.0, y: 0.0 }, &BOUNDS);
    assert_eq!(part, Part { left: 0.375, top: 0.25, width: 0.25, height: 0.5 });
}

#[test]
fn a_part_should_stay_inside_the_picture_however_small() {
    let part = Part { left: 1.0, top: 0.999, width: 0.5, height: 0.0 };
    assert_eq!(part.pixels(3, 1), rune::CropRect::new(2, 0, 1, 1));
}

#[test]
fn a_picked_profile_picture_should_be_cut_upright_before_it_uploads() {
    let (mut s, mut commands, _) = cropping_avatar("avatar");
    let bounds = s.crop.as_ref().unwrap().bounds().unwrap();
    // Twice as large, from the frame's top: the picture's rows 10 to 30.
    s.crop.as_mut().unwrap().view.zoom(2.0, [0.0, -bounds.viewport_height / 2.0], &bounds);
    s.cut_picture();
    let path = avatar_set(&mut commands).expect("the picture uploads");
    assert_eq!(cut_to(&path), ((20, 20), false, ['r', 'b']));
}

#[test]
fn a_cut_profile_picture_should_return_to_settings() {
    let (mut s, ..) = cropping_avatar("return");
    s.cut_picture();
    assert!(s.crop.is_none() && matches!(s.modal, Some(Modal::Settings(SettingsSection::Profile))));
}

#[test]
fn cancelling_should_return_to_settings_and_upload_nothing() {
    let (mut s, mut commands, _) = cropping_avatar("cancel");
    s.close_modal();
    assert!(s.crop.is_none() && matches!(s.modal, Some(Modal::Settings(SettingsSection::Profile))));
    assert_eq!(avatar_set(&mut commands), None);
}

#[test]
fn the_original_should_upload_as_it_was_picked() {
    let (mut s, mut commands, path) = cropping_avatar("original");
    s.use_original_picture();
    assert_eq!(avatar_set(&mut commands), Some(path));
}

#[test]
fn a_picture_cut_after_its_dialog_closed_should_upload_nothing() {
    let (mut s, mut commands, path) = cropping_avatar("late");
    s.crop.as_mut().unwrap().cutting = Cutting::Running(7);
    s.close_modal();
    s.picture_cut(7, Ok(path));
    assert_eq!(avatar_set(&mut commands), None);
}

#[test]
fn a_picture_that_cant_be_cut_should_say_why_and_stay_open() {
    let (mut s, mut commands, path) = cropping_avatar("gone");
    std::fs::remove_file(&path).unwrap();
    s.cut_picture();
    assert!(matches!(&s.crop.as_ref().unwrap().cutting, Cutting::Failed(_)));
    assert!(matches!(s.modal, Some(Modal::Crop)));
    assert_eq!(avatar_set(&mut commands), None);
}

#[test]
fn a_picked_room_picture_should_return_to_the_rooms_settings() {
    let (mut s, mut commands) = state();
    s.open_room_settings(demo::DEMO_THREAD.0);
    let target = PickFor::RoomAvatar { account: ada(), room_id: demo::DEMO_THREAD.0.into() };
    s.files_picked(target, &[photo_file("room")]);
    decoded(&mut s);
    s.cut_picture();
    assert!(matches!(s.modal, Some(Modal::RoomSettings(_))));
    assert!(
        std::iter::from_fn(|| commands.try_next())
            .any(|(_, command)| matches!(command, Command::ChangeRoom { setting: RoomSetting::Avatar(Some(_)), .. }))
    );
}

#[test]
fn a_picture_picked_once_another_dialog_opened_should_leave_that_dialog() {
    let (mut s, _) = state();
    s.modal = Some(Modal::Poll);
    s.files_picked(PickFor::Avatar(ada()), &[photo_file("poll")]);
    assert!(s.crop.is_none() && s.notice.is_some() && matches!(s.modal, Some(Modal::Poll)));
}

/// Ada's composer holding [`photo`] between two other files, the photo being cropped.
fn cropping_upload(name: &str) -> State {
    let (mut s, _) = state();
    s.select_room(demo::DEMO_THREAD.0);
    s.composer.attach([PathBuf::from("a.pdf"), photo_file(name), PathBuf::from("b.pdf")]);
    s.crop_upload(ComposerTarget::Room, 1);
    decoded(&mut s);
    s
}

#[test]
fn a_cropped_upload_should_take_the_originals_place_under_its_name() {
    let mut s = cropping_upload("upload");
    let name = s.composer.attachments[1].name();
    s.cut_picture();
    let uploads = &s.composer.attachments;
    assert_eq!((uploads.len(), uploads[1].name()), (3, name));
    let Upload::Path(path) = &uploads[1] else { panic!("a file") };
    assert_eq!(cut_to(path), ((40, 60), false, ['r', 'b']));
}

#[test]
fn an_upload_removed_while_it_was_cut_should_stay_removed() {
    let mut s = cropping_upload("removed");
    s.composer.remove_attachment(1);
    s.cut_picture();
    let names: Vec<_> = s.composer.attachments.iter().map(Upload::name).collect();
    assert_eq!(names, ["a.pdf", "b.pdf"]);
}

#[test]
fn only_photos_and_screenshots_should_be_cropped() {
    let crops =
        ["a.jpg", "a.JPEG", "a.png", "a.gif", "a.svg", "a.pdf"].map(|name| can_crop(&Upload::Path(name.into())));
    assert_eq!(crops, [true, true, true, false, false, false]);
}

#[test]
fn a_pasted_picture_should_be_cropped_too() {
    let (mut s, _) = state();
    s.select_room(demo::DEMO_THREAD.0);
    s.composer.attach_pasted_image(include_bytes!("../../../../../packaging/icons/better-matrix-256.png"));
    s.crop_upload(ComposerTarget::Room, 0);
    decoded(&mut s);
    let bounds = s.crop.as_ref().unwrap().bounds().unwrap();
    s.crop.as_mut().unwrap().view.zoom(2.0, [0.0; 2], &bounds);
    s.cut_picture();
    let Upload::Path(path) = &s.composer.attachments[0] else { panic!("a file") };
    assert_eq!(image::image_dimensions(path).unwrap(), (128, 128));
}
