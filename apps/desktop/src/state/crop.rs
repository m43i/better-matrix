//! Choosing the part of a picture to use, before it becomes a profile or room picture or goes
//! out with a message. The picture is cut, scaled down and turned upright off the UI thread
//! ([`crate::platform::Shell::cut_picture`]).

use std::path::PathBuf;

use matrix_core::{AccountId, Command, RoomSetting, TimelineKey, Upload};
use rune_kit::image_zoom::math::{ZoomBounds, ZoomView};

use super::preview::PictureView;
use super::{ComposerTarget, ImageStatus, Modal, Purpose, State};

/// The side of the square a profile or room picture is chosen in, in points.
const SQUARE: f32 = 320.0;
/// The most room an upload's picture has, in points.
const ROOM: [f32; 2] = [440.0, 340.0];

/// What a cropped picture is for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CropFor {
    Avatar(AccountId),
    RoomAvatar {
        account: AccountId,
        room_id: String,
    },
    /// A picture waiting in a composer: the cropped one takes its place.
    Upload {
        target: ComposerTarget,
        account: AccountId,
        key: TimelineKey,
    },
}

impl CropFor {
    /// The longest side of what is cut, in pixels: a profile picture shows small everywhere.
    fn max_side(&self) -> u32 {
        match self {
            Self::Avatar(_) | Self::RoomAvatar { .. } => 1024,
            Self::Upload { .. } => 2048,
        }
    }
}

/// How far cutting has got.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Cutting {
    Choosing,
    /// Being cut on a worker, as the job this numbers.
    Running(u64),
    Failed(String),
}

/// The part of a picture to keep, as shares (0 to 1) of its upright width and height.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Part {
    pub left: f32,
    pub top: f32,
    pub width: f32,
    pub height: f32,
}

impl Part {
    /// What shows of a picture in the viewport of `bounds` at `view`.
    fn shown(view: ZoomView, bounds: &ZoomBounds) -> Self {
        let axis = |size: f32, viewport: f32, offset: f32| {
            let share = (viewport / size).min(1.0);
            let start = ((size - viewport) / 2.0 - offset) / size;
            (start.clamp(0.0, 1.0 - share), share)
        };
        let (left, width) = axis(bounds.width * view.scale, bounds.viewport_width, view.x);
        let (top, height) = axis(bounds.height * view.scale, bounds.viewport_height, view.y);
        Self { left, top, width, height }
    }

    /// The part in pixels of an upright picture of `width`×`height`, at least one a side.
    pub fn pixels(self, width: u32, height: u32) -> rune::CropRect {
        let axis = |start: f32, share: f32, side: u32| {
            let side = side.max(1);
            let at = ((f64::from(start) * f64::from(side)).round() as u32).min(side - 1);
            (at, ((f64::from(share) * f64::from(side)).round() as u32).clamp(1, side - at))
        };
        let ((x, width), (y, height)) = (axis(self.left, self.width, width), axis(self.top, self.height, height));
        rune::CropRect::new(x, y, width, height)
    }
}

/// A picture being cropped (`Modal::Crop`).
#[derive(Debug)]
pub struct PictureCrop {
    pub crop_for: CropFor,
    source: Upload,
    pub picture: ImageStatus,
    pub view: PictureView,
    pub cutting: Cutting,
    /// The dialog it opened over, where it returns.
    over: Option<Modal>,
}

impl PictureCrop {
    /// The picture and the frame it is chosen in: a square it covers for a profile or room
    /// picture, the picture's own shape for an upload. `None` until the picture is here.
    pub fn bounds(&self) -> Option<ZoomBounds> {
        let ImageStatus::Ready(image) = &self.picture else { return None };
        let [width, height] = image.size()?.map(|side| side.max(1) as f32);
        let (scale, frame) = match self.crop_for {
            CropFor::Avatar(_) | CropFor::RoomAvatar { .. } => {
                ((SQUARE / width).max(SQUARE / height), [SQUARE, SQUARE])
            }
            CropFor::Upload { .. } => {
                let scale = (ROOM[0] / width).min(ROOM[1] / height);
                (scale, [width * scale, height * scale])
            }
        };
        Some(ZoomBounds {
            width: width * scale,
            height: height * scale,
            viewport_width: frame[0],
            viewport_height: frame[1],
            max_scale: 8.0,
            fit_bias: [0.0, 0.0],
        })
    }

    /// Whether the picture it is chosen from can go as it is: an upload already does, on Cancel.
    pub fn offers_original(&self) -> bool {
        !matches!(self.crop_for, CropFor::Upload { .. })
    }

    pub fn busy(&self) -> bool {
        matches!(self.cutting, Cutting::Running(_))
    }
}

/// Whether a picture waiting in a composer can be cropped: a photo or screenshot. An animation
/// would stop moving, and an SVG has no pixels.
pub fn can_crop(upload: &Upload) -> bool {
    matches!(upload.mime().essence_str(), "image/jpeg" | "image/png")
}

impl State {
    /// Opens the crop dialog on `source`, over a settings dialog it was asked from.
    pub(super) fn crop_picture(&mut self, crop_for: CropFor, source: Upload) {
        if !matches!(self.modal, None | Some(Modal::Settings(_) | Modal::RoomSettings(_))) {
            return self.file_destination_changed();
        }
        let Some(image) = self.media.upload_preview(&source, ROOM[0]) else {
            // Nothing decodes headless: the picture goes as it is.
            if let Upload::Path(path) = source {
                self.use_picture(crop_for, path);
            }
            return;
        };
        // An upload is cropped in its own window: settings open then are another window's, which
        // it replaces as any dialog does.
        let over = self.modal.take().filter(|_| !matches!(crop_for, CropFor::Upload { .. }));
        let alone = over.is_none();
        self.crop = Some(PictureCrop {
            crop_for,
            source,
            picture: ImageStatus::Decoding(image),
            view: PictureView::default(),
            cutting: Cutting::Choosing,
            over,
        });
        self.popover = None;
        self.modal = Some(Modal::Crop);
        if alone {
            self.dialog_here();
        } else {
            // It stays in the window of the dialog it covers, whichever turn the file came in.
            self.modal_seen();
        }
    }

    /// Crops the picture waiting at `index` in a composer.
    pub fn crop_upload(&mut self, target: ComposerTarget, index: usize) {
        let (Some(account), Some(key)) = (self.nav.account.clone(), self.composer_key(target)) else { return };
        let Some(upload) = self.composer(target).attachments.get(index).filter(|upload| can_crop(upload)) else {
            return;
        };
        self.crop_picture(CropFor::Upload { target, account, key }, upload.clone());
    }

    /// Cuts the part chosen, off the UI thread; it arrives through [`State::picture_cut`].
    pub fn cut_picture(&mut self) {
        let Some(crop) = self.crop.as_mut().filter(|crop| !crop.busy()) else { return };
        let Some(bounds) = crop.bounds() else { return };
        let part = Part::shown(crop.view.shown(&bounds), &bounds);
        let (job, cut) = self.shell.cut_picture(crop.source.clone(), part, crop.crop_for.max_side());
        crop.cutting = Cutting::Running(job);
        if let Some(cut) = cut {
            self.picture_cut(job, cut);
        }
    }

    /// The picture of `job` is cut and saved, or couldn't be: it goes where it was asked for,
    /// unless the dialog closed meanwhile.
    pub fn picture_cut(&mut self, job: u64, cut: Result<PathBuf, String>) {
        let here = matches!(self.modal, Some(Modal::Crop));
        let Some(crop) = self.crop.as_mut().filter(|crop| here && crop.cutting == Cutting::Running(job)) else {
            return;
        };
        match cut {
            Ok(path) => self.picture_chosen(path),
            Err(error) => crop.cutting = Cutting::Failed(error),
        }
    }

    /// Uses the whole picture as it was picked, an animation moving.
    pub fn use_original_picture(&mut self) {
        let Some(crop) = self.crop.as_ref().filter(|crop| crop.offers_original() && !crop.busy()) else { return };
        if let Upload::Path(path) = &crop.source {
            let path = path.clone();
            self.picture_chosen(path);
        }
    }

    /// Closes the dialog and uses the picture at `path` in the window it showed in.
    fn picture_chosen(&mut self, path: PathBuf) {
        self.in_dialogs_window(|s| {
            let Some(crop) = s.crop.take() else { return };
            s.crop_returns(&crop.crop_for, crop.over);
            if let CropFor::Upload { target, account, key } = &crop.crop_for {
                let there = s.nav.account.as_ref() == Some(account) && s.composer_key(*target).as_ref() == Some(key);
                let uploads = there.then(|| &mut s.composer_mut(*target).attachments);
                // Removed or sent meanwhile: there is nothing left to replace.
                if let Some(upload) = uploads.and_then(|all| all.iter_mut().find(|upload| **upload == crop.source)) {
                    *upload = Upload::Path(path);
                }
            } else {
                s.use_picture(crop.crop_for, path);
            }
        });
        // The dialog it returned to belongs to the window it showed in, not to this turn's.
        self.modal_seen();
    }

    /// Goes back to the dialog a crop opened over. Room settings missed what changed meanwhile:
    /// they are read again, or close when the user may no longer change them.
    fn crop_returns(&mut self, crop_for: &CropFor, over: Option<Modal>) {
        self.modal = over;
        if let CropFor::RoomAvatar { account, .. } = crop_for {
            self.admin_rights_changed(account);
        }
    }

    fn use_picture(&mut self, crop_for: CropFor, path: PathBuf) {
        match crop_for {
            CropFor::Avatar(account) => {
                if self.file_account_is_active(&account) {
                    self.set_avatar(Some(path));
                }
            }
            CropFor::RoomAvatar { account, room_id } => {
                let setting = RoomSetting::Avatar(Some(path));
                self.dispatch(Command::ChangeRoom { account, room_id, setting }, Purpose::RoomSettings);
            }
            CropFor::Upload { .. } => {}
        }
    }

    /// The crop dialog closed without a picture: back to the dialog it opened over.
    pub(super) fn crop_closed(&mut self) {
        self.modal = None;
        if let Some(crop) = self.crop.take() {
            self.crop_returns(&crop.crop_for, crop.over);
        }
    }
}

#[cfg(test)]
mod tests;
