//! The Typst editor and the render belonging to its current source.

use std::sync::{Arc, Weak};

use matrix_core::{Command, Outgoing, RequestId, TimelineKey, Upload};
use rune::{TextEdit, Tx};

use super::{ComposerTarget, Modal, Notice, Purpose, State, timeline_view};
use crate::i18n::tf;
use crate::platform::typst::{RenderError, Rendering};

#[derive(Debug, Default)]
pub struct TypstForm {
    pub source: TextEdit,
    preview: Option<(String, TypstPreview)>,
    sending: Option<TypstSend>,
}

#[derive(Debug)]
struct TypstSend {
    request: RequestId,
    reply_to: Option<String>,
}

#[derive(Debug)]
pub enum TypstPreview {
    Rendering(Arc<()>),
    Ready(Rendering),
    Failed(RenderError),
}

impl TypstForm {
    pub fn sending(&self) -> bool {
        self.sending.is_some()
    }

    pub fn preview(&self) -> Option<&TypstPreview> {
        self.preview
            .as_ref()
            .filter(|(source, preview)| matches!(preview, TypstPreview::Rendering(_)) || source == &self.source.text)
            .map(|(_, preview)| preview)
    }

    pub fn can_render(&self) -> bool {
        !self.sending()
            && !self.source.text.trim().is_empty()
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
        if self.typst_form.sending() || self.composer(target).editing.is_some() {
            return;
        }
        self.popover = None;
        self.typst_form = TypstForm { source: super::focused(TextEdit::new("")), ..TypstForm::default() };
        self.modal = Some(Modal::Typst { target, account, key });
    }

    pub fn preview_typst(&mut self) {
        if !matches!(self.modal, Some(Modal::Typst { .. })) || !self.typst_form.can_render() {
            return;
        }
        self.typst_form.preview = Some((self.typst_form.source.text.clone(), TypstPreview::Rendering(Arc::new(()))));
        self.render_next_typst();
    }

    fn render_next_typst(&mut self) {
        if self.typst_rendering || !matches!(self.modal, Some(Modal::Typst { .. })) {
            return;
        }
        let Some((source, TypstPreview::Rendering(request))) = &self.typst_form.preview else { return };
        // The current editor owns the only queued preview. Closing it drops the request.
        let (source, request) = (source.clone(), Arc::downgrade(request));
        self.typst_rendering = true;
        if let Some(result) = self.shell.render_typst(source, request.clone()) {
            self.typst_rendered(&request, result);
        }
    }

    pub fn typst_rendered(&mut self, request: &Weak<()>, result: Result<Rendering, RenderError>) {
        self.typst_rendering = false;
        if matches!(self.modal, Some(Modal::Typst { .. }))
            && let Some((_, preview)) = &mut self.typst_form.preview
            && matches!(preview, TypstPreview::Rendering(active) if Weak::ptr_eq(&Arc::downgrade(active), request))
        {
            *preview = match result {
                Ok(rendering) => TypstPreview::Ready(rendering),
                Err(error) => TypstPreview::Failed(error),
            };
        }
        self.render_next_typst();
    }

    fn typst_target(&self) -> Option<ComposerTarget> {
        let Some(Modal::Typst { target, account, key }) = &self.modal else { return None };
        (self.nav.account.as_ref() == Some(account) && self.composer_key(*target).as_ref() == Some(key))
            .then_some(*target)
    }

    pub fn can_send_typst(&self) -> bool {
        !self.typst_form.sending()
            && self.typst_target().is_some()
            && matches!(self.typst_form.preview(), Some(TypstPreview::Ready(_)))
    }

    pub fn send_typst(&mut self, tx: &mut Tx) {
        if self.typst_form.sending() {
            return;
        }
        let Some(target) = self.typst_target() else { return };
        let Some(Modal::Typst { account, key, .. }) = &self.modal else { return };
        let Some(TypstPreview::Ready(rendered)) = self.typst_form.preview() else { return };
        let message = Outgoing::Typst {
            upload: Upload::Bytes { name: "typst.png".into(), bytes: rendered.png.clone() },
            source: self.typst_form.source.text.clone(),
        };
        let reply_to = self.composer(target).reply_to.as_ref().map(|reply| reply.event_id.clone());
        let command = Command::Send { account: account.clone(), key: key.clone(), reply_to: reply_to.clone(), message };
        let request = self.dispatch(command, Purpose::SendTypst);
        self.typst_form.sending = Some(TypstSend { request, reply_to });
        tx.scroll_to_bottom(timeline_view(target));
    }

    pub(super) fn typst_send_finished(&mut self, request: RequestId, error: Option<String>) {
        let Some(sent) = self.typst_form.sending.take_if(|pending| pending.request == request) else { return };
        if let Some(error) = error {
            self.notice = Some(Notice::problem(tf!("notice.not_sent", error = error)));
            return;
        }
        if let Some(target) = self.typst_target() {
            let reply_to = &mut self.composer_mut(target).reply_to;
            if reply_to.as_ref().map(|reply| &reply.event_id) == sent.reply_to.as_ref() {
                *reply_to = None;
            }
        }
        if matches!(self.modal, Some(Modal::Typst { .. })) {
            self.close_modal();
        }
    }
}
