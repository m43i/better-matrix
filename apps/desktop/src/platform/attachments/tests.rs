use image::{DynamicImage, ImageBuffer, ImageFormat, Rgba};

use super::*;

#[test]
fn a_png_should_be_copied_as_it_is() {
    let png = include_bytes!("../../../../../packaging/icons/better-matrix-256.png");
    let offer = clipboard_offer(png).unwrap();
    assert_eq!(offer.formats(), ["image/png"]);
    assert_eq!(offer.resolve("image/png").as_deref(), Some(&png[..]));
}

fn jpeg() -> Vec<u8> {
    let mut jpeg = Cursor::new(Vec::new());
    image::DynamicImage::new_rgb8(3, 2).write_to(&mut jpeg, image::ImageFormat::Jpeg).unwrap();
    jpeg.into_inner()
}

#[test]
fn enter_right_after_pasting_a_gif_should_send_the_text_and_original_together() {
    use matrix_core::{Command, EngineHandle, Outgoing, Upload};
    use rune::ClipboardReadKind;

    let mut gif = Vec::new();
    let frames = [0, 255].map(|r| image::Frame::new(ImageBuffer::from_pixel(2, 2, Rgba([r, 0, 0, 255]))));
    image::codecs::gif::GifEncoder::new(&mut gif).encode_frames(frames).unwrap();
    let offer = clipboard_offer(&gif).unwrap();
    let png = ClipboardImage::from_png(offer.resolve("image/png").unwrap()).unwrap();
    let clipboard = rune::clipboard::memory();
    clipboard.set_offer(offer);
    // The OS paste delivers a PNG and advertises the other formats. Rune lists even GIF as PNG on macOS.
    let advertised = if cfg!(target_os = "macos") { vec!["image/png".into()] } else { clipboard.available_formats() };
    let (engine, mut commands) = EngineHandle::detached();
    let mut state = crate::state::State::new(engine, Shell::headless(), crate::state::Settings::fixed_english());
    crate::demo::seed(&mut state);
    state.select_room(crate::demo::DEMO_THREAD.0);
    state.composer.edit.insert("hello");
    let mut rt = rune::Runtime::new(state, crate::ui::view, (1000.0, 720.0), rune::Env::default());
    rt.frame(0.0);
    rt.paste_content(rune::ClipboardContent::new("").with_image(png).with_offered_types(advertised));
    rt.key(rune::KeyEvent { key: rune::Key::Enter, mods: rune::Mods::default() });
    rt.frame(0.02);
    assert_eq!(rt.state.composer.edit.text, "hello");
    let reads = rt.take_clipboard_read_requests();
    let [read] = reads.as_slice() else { panic!("expected one original image read") };
    let ClipboardReadKind::Format { mime } = &read.kind else { panic!("expected a format read") };
    rt.complete_clipboard_format_read(read.id, clipboard.read_format(mime));
    rt.frame(0.04);
    let sent: Vec<_> = std::iter::from_fn(|| commands.try_next())
        .filter_map(|(_, command)| match command {
            Command::Send { message, .. } => Some(message),
            _ => None,
        })
        .collect();
    let [Outgoing::Text { body, .. }, Outgoing::File(Upload::Bytes { name, bytes })] = sent.as_slice() else {
        panic!("expected one text and one image");
    };
    assert_eq!((body.as_str(), name.as_str(), bytes.as_ref()), ("hello", "image.gif", gif.as_slice()));
    assert!(rt.state.composer.is_empty());
}

#[test]
fn a_jpeg_should_be_offered_as_itself_before_its_png() {
    let jpeg = jpeg();
    let offer = clipboard_offer(&jpeg).unwrap();
    assert_eq!(offer.formats(), ["image/jpeg", "image/png"]);
    assert_eq!(offer.resolve("image/jpeg"), Some(jpeg));
}

#[test]
fn a_jpegs_png_should_keep_its_dimensions() {
    let png = clipboard_offer(&jpeg()).unwrap().resolve("image/png").unwrap();
    let decoded = image::load_from_memory(&png).unwrap();
    assert_eq!((decoded.width(), decoded.height()), (3, 2));
}

#[test]
fn invalid_image_bytes_should_fail_to_copy() {
    assert!(clipboard_offer(b"not an image").is_err());
}

#[test]
fn opening_attachments_should_keep_their_paths_inside_scratch() {
    let shell = Shell::headless();
    for name in ["../../photo.png", "C:\\users\\photo.png", "/photo.png"] {
        let path = shell.attachment_path(name);
        assert_eq!(path.parent(), Some(shell.scratch()));
        assert!(path.file_name().unwrap().to_str().unwrap().ends_with("-photo.png"));
    }
}

#[test]
fn files_with_the_same_name_should_have_separate_open_paths() {
    let shell = Shell::headless();
    assert_ne!(shell.attachment_path("photo.png"), shell.attachment_path("photo.png"));
}

#[test]
fn attachment_open_paths_should_replace_characters_windows_cannot_save() {
    let path = Shell::headless().attachment_path("Screenshot 12:30?.png ");
    assert!(path.file_name().unwrap().to_str().unwrap().ends_with("-Screenshot 12_30_.png"));
}

#[test]
fn an_upload_thumbnail_should_be_a_square_of_the_side_asked_for() {
    let square = square_thumbnail(&png(400, 200), 128).expect("a thumbnail");
    assert_eq!(square.dimensions(), (128, 128));
}

#[test]
fn an_upload_thumbnails_edges_should_not_darken_toward_transparent_pixels() {
    // Put the edge inside an output pixel so it mixes opaque white and transparent black.
    let image =
        ImageBuffer::from_fn(400, 400, |x, _| if x < 201 { Rgba([255, 255, 255, 255]) } else { Rgba([0, 0, 0, 0]) });
    let mut png = Cursor::new(Vec::new());
    DynamicImage::ImageRgba8(image).write_to(&mut png, ImageFormat::Png).expect("encodes");
    let square = square_thumbnail(&png.into_inner(), 128).expect("a thumbnail");
    let edge = square.get_pixel(64, 64);
    assert!((1..255).contains(&edge[3]) && edge[0] > 250, "the edge keeps its white: {edge:?}");
}

#[test]
fn a_small_upload_thumbnail_should_keep_its_size() {
    let square = square_thumbnail(&png(40, 90), 128).expect("a thumbnail");
    assert_eq!(square.dimensions(), (40, 40));
}

#[test]
fn an_upload_too_long_a_side_should_get_no_thumbnail() {
    assert!(square_thumbnail(&png(1, 8193), 128).is_none());
}

/// A 40×20 JPEG, red on its left half and blue on its right, whose EXIF says to show it
/// turned a quarter clockwise (orientation 6): upright, red above blue.
fn turned_jpeg() -> Vec<u8> {
    let image =
        ImageBuffer::from_fn(40, 20, |x, _| if x < 20 { image::Rgb([255, 0, 0]) } else { image::Rgb([0, 0, 255]) });
    let mut jpeg = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(image).write_to(&mut jpeg, ImageFormat::Jpeg).expect("encodes");
    let jpeg = jpeg.into_inner();
    // TIFF, little-endian: one IFD entry, Orientation (0x0112), a SHORT, 6.
    let tiff =
        [b"II*\0".as_slice(), &[8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]].concat();
    let exif = [b"Exif\0\0".as_slice(), &tiff].concat();
    let length = u16::try_from(exif.len() + 2).expect("short").to_be_bytes();
    [&jpeg[..2], &[0xFF, 0xE1], &length, &exif, &jpeg[2..]].concat()
}

#[test]
fn an_upload_thumbnail_should_be_upright_by_its_exif_orientation() {
    let square = square_thumbnail(&turned_jpeg(), 128).expect("a thumbnail");
    let (top, bottom) = (square.get_pixel(10, 2), square.get_pixel(10, 17));
    assert!(top[0] > 200 && bottom[2] > 200, "red above blue: {top:?} over {bottom:?}");
}

#[test]
fn an_upload_that_is_not_a_picture_should_get_no_thumbnail() {
    assert!(square_thumbnail(b"%PDF-1.7", 128).is_none());
}

fn png(width: u32, height: u32) -> Vec<u8> {
    let mut out = Cursor::new(Vec::new());
    DynamicImage::new_rgba8(width, height).write_to(&mut out, ImageFormat::Png).expect("encodes");
    out.into_inner()
}
