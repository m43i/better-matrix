//! Preparing image copies and opening downloaded files, always off the UI thread.

use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use matrix_core::Upload;
use rune::ClipboardOffer;
use rune::clipboard::ClipboardImage;

use super::Shell;
use crate::i18n::{t, tf};
use crate::state::{Cue, Part, State};

/// What the system is asked to do with a saved file.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PathUse {
    Open,
    Reveal,
    /// Previewed over the app, on macOS.
    QuickLook,
}

/// Whether the system has Quick Look.
pub const QUICK_LOOK: bool = cfg!(target_os = "macos");

impl Shell {
    /// A fresh path under our private scratch folder, preserving only the file's basename.
    pub fn attachment_path(&self, name: &str) -> PathBuf {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let id = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let name =
            name.rsplit(['/', '\\']).find(|part| !part.is_empty() && *part != "." && *part != "..").unwrap_or("file");
        let name: String = name
            .trim_end_matches(['.', ' '])
            .chars()
            .map(|c| if c.is_control() || "<>:\"|?*".contains(c) { '_' } else { c })
            .collect();
        self.scratch.join(format!("attachment-{id}-{name}"))
    }

    /// Copies the original image in its own format and as PNG ([`clipboard_offer`]), converted
    /// on a worker, then hands the clipboard write to Rune.
    pub fn copy_image(&self, bytes: Arc<[u8]>) {
        let Some(app) = self.app.clone() else { return };
        let spawned = std::thread::Builder::new().name("copy-image".into()).spawn(move || {
            let result = clipboard_offer(&bytes);
            app.update(move |s, tx| match result {
                Ok(offer) => tx.copy_formats(offer),
                Err(error) => s.notice = Some(crate::state::Notice::problem(tf!("notice.copy_image", error = error))),
            });
        });
        if let Err(error) = spawned
            && let Some(app) = &self.app
        {
            let message = tf!("notice.copy_image", error = error);
            app.update(move |s, _| s.notice = Some(crate::state::Notice::problem(message)));
        }
    }

    /// What a drop into another app does when its file couldn't be written: a notice says why.
    /// Runs off the UI thread.
    pub fn drop_failed(&self) -> impl FnOnce(&std::io::Error) + Send + 'static {
        let app = self.app.clone();
        move |error| {
            let message = tf!("notice.drop_attachment", error = error);
            if let Some(app) = app {
                app.update(move |s, _| s.notice = Some(crate::state::Notice::problem(message)));
            }
        }
    }

    /// Opens a downloaded file with the platform's default application (Rune's `open_path`,
    /// which launches it off the UI thread). Headless, the request is only kept.
    pub fn open_path(&self, path: &Path) -> Result<(), rune::OpenPathError> {
        self.path_request(path, PathUse::Open)
    }

    /// Shows a downloaded file selected in the system's file manager (Rune's `reveal_path`).
    /// Headless, the request is only kept.
    pub fn reveal_path(&self, path: &Path) -> Result<(), rune::OpenPathError> {
        self.path_request(path, PathUse::Reveal)
    }

    /// Previews a saved file in Quick Look (Rune's `quick_look_path`), on macOS only.
    /// Headless, the request is only kept.
    pub fn quick_look(&self, path: &Path) -> Result<(), rune::OpenPathError> {
        self.path_request(path, PathUse::QuickLook)
    }

    fn path_request(&self, path: &Path, used: PathUse) -> Result<(), rune::OpenPathError> {
        if self.app.is_none() {
            if let Ok(mut asked) = self.path_requests.lock() {
                asked.push((path.to_path_buf(), used));
            }
            return Ok(());
        }
        match used {
            PathUse::Open => rune::open_path(path),
            PathUse::Reveal => rune::reveal_path(path),
            PathUse::QuickLook => rune::quick_look_path(path),
        }
    }

    /// What the system was asked to do with files, headless.
    #[cfg(test)]
    pub fn path_requests(&self) -> Vec<(PathBuf, PathUse)> {
        self.path_requests.lock().map(|asked| asked.clone()).unwrap_or_default()
    }

    /// Cuts `part` out of `source` ([`cut`]) on a worker and saves it under the source's name in
    /// the scratch folder; it arrives through [`State::picture_cut`] with the job's number, which
    /// this returns. Headless, at once, beside the number.
    pub fn cut_picture(&self, source: Upload, part: Part, max_side: u32) -> (u64, Option<Result<PathBuf, String>>) {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
        let job = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let folder = self.scratch.join(format!("cut-{job}"));
        let Some(app) = self.app.clone() else { return (job, Some(cut(&source, part, max_side, &folder))) };
        let spawned = std::thread::Builder::new().name("cut-picture".into()).spawn(move || {
            let result = cut(&source, part, max_side, &folder);
            app.update(move |s: &mut State, _| s.picture_cut(job, result));
        });
        (job, spawned.err().map(|error| Err(error.to_string())))
    }

    /// Reads the captions file at `path` on a worker; its cues arrive through
    /// [`State::captions_read`] for showing `visit` of the preview. Headless, returned at once.
    pub fn read_captions(&self, path: PathBuf, visit: u64) -> Option<Result<Vec<Cue>, String>> {
        let Some(app) = self.app.clone() else { return Some(captions(&path)) };
        let spawned = std::thread::Builder::new().name("captions".into()).spawn(move || {
            let read = captions(&path);
            app.update(move |s: &mut State, _| s.captions_read(visit, read));
        });
        spawned.err().map(|error| Err(error.to_string()))
    }
}

/// The cues of the captions file at `path`.
fn captions(path: &Path) -> Result<Vec<Cue>, String> {
    let bytes = crate::state::read_file(path, crate::state::MAX_CAPTIONS).map_err(|error| error.to_string())?;
    crate::state::read_captions(&bytes).ok_or_else(|| t!("preview.captions_unreadable").to_owned())
}

/// `part` of a picture, turned upright and scaled down to `max_side` a side, saved in `folder`
/// under the picture's own name: a JPEG stays one, anything else becomes a PNG, as it may be
/// see-through. What else the file told (where and with what it was taken) goes.
fn cut(source: &Upload, part: Part, max_side: u32, folder: &Path) -> Result<PathBuf, String> {
    const QUALITY: u8 = 90;
    let bytes: Arc<[u8]> = match source {
        Upload::Path(path) => {
            crate::state::read_file(path, crate::state::MAX_PICTURE).map_err(|error| error.to_string())?.into()
        }
        Upload::Bytes { bytes, .. } => Arc::clone(bytes),
    };
    let limits = rune::ImageLimits::new();
    let (info, format) = rune::probe_raster_with_format(&bytes, limits).map_err(|error| error.to_string())?;
    let [width, height] = info.upright_size.unwrap_or(info.encoded_size);
    let (format, extension) = match format {
        rune::RasterFormat::Jpeg => (rune::EncodeFormat::jpeg(QUALITY), "jpg"),
        _ => (rune::EncodeFormat::Png, "png"),
    };
    let cut = rune::crop_and_encode(bytes, Some(part.pixels(width, height)), max_side, format, limits);
    let cut = rune::task::block_on(cut).map_err(|error| error.to_string())?;
    let path = folder.join(Path::new(&source.name()).with_extension(extension));
    std::fs::create_dir_all(folder).and_then(|()| std::fs::write(&path, cut)).map_err(|error| error.to_string())?;
    Ok(path)
}

/// A composer thumbnail or notification picture. Keep smaller images at their own size.
/// Run on a worker and treat a codec panic like any other failed decode.
pub(crate) fn square_thumbnail(bytes: &[u8], max_side: u32) -> Option<image::RgbaImage> {
    std::panic::catch_unwind(|| {
        let limits = rune::ImageLimits::new();
        let [width, height] = rune::probe_raster(bytes, limits).ok()?.encoded_size;
        let side = max_side.min(width).min(height);
        let rgba = rune::raster_rgba_cover(bytes, side, limits).ok()?;
        image::RgbaImage::from_raw(side, side, rgba)
    })
    .ok()
    .flatten()
}

/// Rune passes custom types through verbatim. AppKit expects a UTI for a GIF.
pub(crate) const GIF_FORMAT: &str = if cfg!(target_os = "macos") { "com.compuserve.gif" } else { "image/gif" };

/// Offer the original first, then a PNG for apps that only paste still images.
fn clipboard_offer(bytes: &[u8]) -> Result<ClipboardOffer, String> {
    let format = image::guess_format(bytes).map_err(|e| e.to_string())?;
    let png = if format == image::ImageFormat::Png { bytes.to_vec() } else { png_of(bytes, format)? };
    let png = ClipboardImage::from_png(png).ok_or_else(|| t!("attachment.copy_too_large").to_owned())?;
    let offer = match format {
        image::ImageFormat::Png => ClipboardOffer::new(),
        image::ImageFormat::Gif => ClipboardOffer::new().mime(GIF_FORMAT, bytes.to_vec()),
        // A file past the clipboard's limit for one form is left out by Rune: PNG carries it.
        format => ClipboardOffer::new().mime(format.to_mime_type(), bytes.to_vec()),
    };
    Ok(offer.image(&png))
}

/// `bytes` in `format`, decoded within 128 MiB and encoded as PNG.
fn png_of(bytes: &[u8], format: image::ImageFormat) -> Result<Vec<u8>, String> {
    let mut reader = image::ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits);
    let image = reader.decode().map_err(|e| e.to_string())?;
    let mut png = Cursor::new(Vec::new());
    image.write_to(&mut png, image::ImageFormat::Png).map_err(|e| e.to_string())?;
    Ok(png.into_inner())
}

#[cfg(test)]
mod tests;
