//! The Typst editor and the render belonging to its current source.

use std::sync::Arc;

use matrix_core::{Outgoing, TimelineKey, Upload};
use rune::{TextEdit, Tx};

use super::{ComposerTarget, Modal, State};
use crate::platform::typst::{RenderError, Rendering};

#[derive(Debug, Default)]
pub struct TypstForm {
    pub source: TextEdit,
    preview: Option<(String, TypstPreview)>,
}

#[derive(Debug)]
pub enum TypstPreview {
    Rendering(Arc<()>),
    Ready(Rendering),
    Failed(RenderError),
}

impl TypstForm {
    pub fn preview(&self) -> Option<&TypstPreview> {
        self.preview
            .as_ref()
            .filter(|(source, preview)| matches!(preview, TypstPreview::Rendering(_)) || source == &self.source.text)
            .map(|(_, preview)| preview)
    }

    pub fn can_render(&self) -> bool {
        !self.source.text.trim().is_empty()
            && !matches!(self.preview(), Some(TypstPreview::Rendering(_) | TypstPreview::Ready(_)))
    }
}

impl State {
    pub fn show_typst_source(&mut self, key: &TimelineKey, event_id: &str) {
        let Some(source) = self
            .active_account()
            .and_then(|account| account.timeline(key))
            .and_then(|timeline| timeline.messages().find(|message| message.event_id == event_id))
            .and_then(|message| message.typst_source.clone())
        else {
            return;
        };
        self.popover = None;
        self.modal = Some(Modal::TypstSource(source));
    }

    pub fn open_typst(&mut self, target: ComposerTarget) {
        let (Some(account), Some(key)) = (self.nav.account.clone(), self.composer_key(target)) else { return };
        if self.composer(target).editing.is_some() {
            return;
        }
        self.popover = None;
        self.typst_form = TypstForm { source: super::focused(TextEdit::new("")), preview: None };
        self.modal = Some(Modal::Typst { target, account, key });
    }

    pub fn preview_typst(&mut self) {
        if !matches!(self.modal, Some(Modal::Typst { .. })) || !self.typst_form.can_render() {
            return;
        }
        let source = self.typst_form.source.text.clone();
        let request = Arc::new(());
        self.typst_form.preview = Some((source.clone(), TypstPreview::Rendering(request.clone())));
        if let Some(result) = self.shell.render_typst(source, request.clone()) {
            self.typst_rendered(&request, result);
        }
    }

    pub fn typst_rendered(&mut self, request: &Arc<()>, result: Result<Rendering, RenderError>) {
        if !matches!(self.modal, Some(Modal::Typst { .. })) {
            return;
        }
        if let Some((_, preview)) = &mut self.typst_form.preview
            && matches!(preview, TypstPreview::Rendering(active) if Arc::ptr_eq(active, request))
        {
            *preview = match result {
                Ok(rendering) => TypstPreview::Ready(rendering),
                Err(error) => TypstPreview::Failed(error),
            };
        }
    }

    fn typst_target(&self) -> Option<ComposerTarget> {
        let Some(Modal::Typst { target, account, key }) = &self.modal else { return None };
        (self.nav.account.as_ref() == Some(account) && self.composer_key(*target).as_ref() == Some(key))
            .then_some(*target)
    }

    pub fn can_send_typst(&self) -> bool {
        self.typst_target().is_some() && matches!(self.typst_form.preview(), Some(TypstPreview::Ready(_)))
    }

    pub fn send_typst(&mut self, tx: &mut Tx) {
        let Some(target) = self.typst_target() else { return };
        let Some(TypstPreview::Ready(rendered)) = self.typst_form.preview() else { return };
        let message = Outgoing::Typst {
            upload: Upload::Bytes { name: "typst.png".into(), bytes: rendered.png.clone() },
            source: self.typst_form.source.text.clone(),
        };
        let reply = self.composer_mut(target).reply_to.take();
        self.close_modal();
        self.send_from(target, reply, vec![message], tx);
    }
}
