//! Preparing image copies and opening downloaded files, always off the UI thread.

use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use rune::clipboard::{ClipboardContent, ClipboardImage};

use super::Shell;
use crate::i18n::{t, tf};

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

    /// Converts the original image to PNG, then hands the clipboard write to Rune.
    pub fn copy_image(&self, bytes: Arc<[u8]>) {
        let Some(app) = self.app.clone() else { return };
        let spawned = std::thread::Builder::new().name("copy-image".into()).spawn(move || {
            let result = clipboard_image(&bytes);
            app.update(move |s, tx| match result {
                Ok(image) => tx.copy_rich(ClipboardContent::default().with_image(image)),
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

    /// Opens a downloaded file with the platform's default application (Rune's `open_path`,
    /// which launches it off the UI thread). Headless, the request is only kept.
    pub fn open_path(&self, path: &Path) -> Result<(), rune::OpenPathError> {
        self.path_request(path, rune::PathAction::Open)
    }

    /// Shows a downloaded file selected in the system's file manager (Rune's `reveal_path`).
    /// Headless, the request is only kept.
    pub fn reveal_path(&self, path: &Path) -> Result<(), rune::OpenPathError> {
        self.path_request(path, rune::PathAction::Reveal)
    }

    fn path_request(&self, path: &Path, action: rune::PathAction) -> Result<(), rune::OpenPathError> {
        if self.app.is_none() {
            if let Ok(mut asked) = self.path_requests.lock() {
                asked.push(rune::PathRequest { path: path.to_path_buf(), action });
            }
            return Ok(());
        }
        match action {
            rune::PathAction::Open => rune::open_path(path),
            rune::PathAction::Reveal => rune::reveal_path(path),
        }
    }

    /// What was asked to be opened or revealed, headless.
    #[cfg(test)]
    pub fn path_requests(&self) -> Vec<rune::PathRequest> {
        self.path_requests.lock().map(|asked| asked.clone()).unwrap_or_default()
    }
}

fn clipboard_image(bytes: &[u8]) -> Result<ClipboardImage, String> {
    let mut reader = image::ImageReader::new(Cursor::new(bytes)).with_guessed_format().map_err(|e| e.to_string())?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits);
    let image = reader.decode().map_err(|e| e.to_string())?;
    let mut png = Cursor::new(Vec::new());
    image.write_to(&mut png, image::ImageFormat::Png).map_err(|e| e.to_string())?;
    ClipboardImage::from_png(png.into_inner()).ok_or_else(|| t!("attachment.copy_too_large").to_owned())
}

#[cfg(test)]
mod tests;
