//! Typesets a chat snippet with bundled fonts and packages from Typst Universe.

mod packages;

use std::path::Path;
use std::sync::{Arc, LazyLock};

use typst::diag::FileResult;
use typst::foundations::{Bytes, Datetime, Duration};
use typst::syntax::{FileId, Source};
use typst::text::{Font, FontBook};
use typst::utils::LazyHash;
use typst::{Library, LibraryExt, World};
use typst_kit::files::FileStore;
use typst_layout::PagedDocument;
use typst_render::RenderOptions;

const PREAMBLE: &str = "#set page(width: 360pt, height: auto, margin: 12pt, fill: white)\n#set text(size: 12pt)\n";
const PIXELS_PER_POINT: f32 = 2.0;
// Match the image decoder's longest side and cap each RGBA buffer at 64 MiB.
const MAX_SIDE_PX: f64 = 8192.0;
const MAX_PIXELS: f64 = 16_777_216.0;

#[derive(Debug)]
pub struct Rendering {
    pub png: Arc<[u8]>,
    pub pixels: rune::Pixels,
    pub width: f32,
    pub height: f32,
}

#[derive(Debug)]
pub enum RenderError {
    Empty,
    TooLong,
    Diagnostics(String),
    MultiplePages,
    Image,
}

pub fn render(source: &str, package_cache: Option<&Path>) -> Result<Rendering, RenderError> {
    if source.trim().is_empty() {
        return Err(RenderError::Empty);
    }
    if !matrix_core::typst::source_fits(source) {
        return Err(RenderError::TooLong);
    }

    let world = Snippet {
        main: Source::detached(format!("{PREAMBLE}{source}")),
        files: FileStore::new(packages::PackageFiles::new(package_cache)),
    };
    let document = typst::compile::<PagedDocument>(&world).output.map_err(|errors| {
        let message = errors.iter().take(5).map(|error| error.message.as_str()).collect::<Vec<_>>().join("\n");
        RenderError::Diagnostics(message)
    })?;
    let [page] = document.pages() else { return Err(RenderError::MultiplePages) };
    let pixel_per_pt = raster_scale(page.frame.width().to_pt() as f32, page.frame.height().to_pt() as f32)?;
    let options = RenderOptions { pixel_per_pt: pixel_per_pt.into(), ..RenderOptions::default() };
    let pixmap = typst_render::render(page, &options);
    let png = pixmap.encode_png().map_err(|_| RenderError::Image)?;
    let pixels = rune::Pixels::new();
    let rgba = pixmap
        .pixels()
        .iter()
        .flat_map(|pixel| {
            let color = pixel.demultiply();
            [color.red(), color.green(), color.blue(), color.alpha()]
        })
        .collect();
    pixels.set(pixmap.width(), pixmap.height(), rgba);
    Ok(Rendering {
        png: png.into(),
        pixels,
        width: pixmap.width() as f32 / PIXELS_PER_POINT,
        height: pixmap.height() as f32 / PIXELS_PER_POINT,
    })
}

fn raster_scale(width: f32, height: f32) -> Result<f64, RenderError> {
    if [width, height].iter().any(|side| !side.is_finite() || *side < 0.0) {
        return Err(RenderError::Image);
    }
    let (width, height) = (f64::from(width).max(0.5), f64::from(height).max(0.5));
    // Typst rounds each side to the nearest pixel, with a minimum of one.
    let area_before_rounding = MAX_PIXELS - 2.0 * MAX_SIDE_PX - 1.0;
    Ok(f64::from(PIXELS_PER_POINT)
        .min(MAX_SIDE_PX / width.max(height))
        .min((area_before_rounding / (width * height)).sqrt()))
}

struct Snippet {
    main: Source,
    files: FileStore<packages::PackageFiles>,
}

static LIBRARY: LazyLock<LazyHash<Library>> = LazyLock::new(|| LazyHash::new(Library::builder().build()));
static FONTS: LazyLock<Vec<Font>> =
    LazyLock::new(|| typst_assets::fonts().flat_map(|data| Font::iter(Bytes::new(data))).collect());
static BOOK: LazyLock<LazyHash<FontBook>> = LazyLock::new(|| LazyHash::new(FontBook::from_fonts(FONTS.iter())));

impl World for Snippet {
    fn library(&self) -> &LazyHash<Library> {
        &LIBRARY
    }

    fn book(&self) -> &LazyHash<FontBook> {
        &BOOK
    }

    fn main(&self) -> FileId {
        self.main.id()
    }

    fn source(&self, id: FileId) -> FileResult<Source> {
        if id == self.main() { Ok(self.main.clone()) } else { self.files.source(id) }
    }

    fn file(&self, id: FileId) -> FileResult<Bytes> {
        self.files.file(id)
    }

    fn font(&self, index: usize) -> Option<Font> {
        FONTS.get(index).cloned()
    }

    fn today(&self, _: Option<Duration>) -> Option<Datetime> {
        None
    }
}

#[cfg(test)]
mod tests;
