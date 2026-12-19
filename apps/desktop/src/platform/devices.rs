//! Hearing microphones and speakers come, go and take over as the system's default, so the lists
//! of them stay true while they show.

use std::sync::Arc;

use rune::{AudioDeviceWatcher, AudioOutputError};

use super::Shell;
use crate::state::State;

/// The system's word on audio devices, asked for once the app first lists them.
#[derive(Debug, Default)]
pub enum DeviceWatch {
    #[default]
    Off,
    /// Opening on a worker: the sound server may take seconds to answer.
    Opening,
    On(Box<AudioDeviceWatcher>),
}

impl Shell {
    /// Has changes to the audio devices arrive through [`State::audio_devices_changed`] from now
    /// on. Headless, Rune's fake devices are watched, or nothing.
    pub fn watch_devices(&mut self) {
        if !matches!(self.device_watch, DeviceWatch::Off) {
            return;
        }
        let Some(app) = self.app.clone() else {
            self.device_watch = AudioDeviceWatcher::open(Arc::new(|| {}))
                .map_or(DeviceWatch::Off, |watcher| DeviceWatch::On(Box::new(watcher)));
            return;
        };
        self.device_watch = DeviceWatch::Opening;
        let spawned = std::thread::Builder::new().name("audio-devices".into()).spawn(move || {
            let changed = app.clone();
            let opened = AudioDeviceWatcher::open(Arc::new(move || {
                changed.update(|s: &mut State, _| s.audio_devices_changed())
            }));
            app.update(move |s: &mut State, _| s.devices_watched(opened));
        });
        if let Err(error) = spawned {
            eprintln!("better-matrix: could not watch the audio devices: {error}");
            self.device_watch = DeviceWatch::Off;
        }
    }

    /// The watch opened, or couldn't: the next listing tries again.
    pub fn devices_watched(&mut self, opened: Result<AudioDeviceWatcher, AudioOutputError>) {
        self.device_watch = match opened {
            Ok(watcher) => DeviceWatch::On(Box::new(watcher)),
            Err(error) => {
                eprintln!("better-matrix: could not watch the audio devices: {error}");
                DeviceWatch::Off
            }
        };
    }

    /// Whether the audio devices changed since last asked.
    pub fn devices_changed(&self) -> bool {
        matches!(&self.device_watch, DeviceWatch::On(watcher) if !watcher.take_events().is_empty())
    }
}
