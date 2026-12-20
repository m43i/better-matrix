//! Choose storage before the engine restores accounts. Only the engine thread waits for
//! the user's answer. Quitting without choosing drops the sender.

use std::path::Path;
use std::sync::{Arc, mpsc};

use matrix_core::secrets::{StoreProblem, SystemKeychain};
use matrix_core::{FileSecrets, SecretStore};
use rune::AppHandle;

use crate::state::{SecretChoice, SecretStorage, State};

/// GIPHY keys always use the system keychain, even when the user accepted plaintext sessions.
pub fn system_keychain() -> Arc<dyn SecretStore> {
    Arc::new(SystemKeychain::new(crate::APP_ID))
}

pub fn system_secrets(data_dir: &Path, app: AppHandle<State>) -> Option<Arc<dyn SecretStore>> {
    let keychain = SystemKeychain::new(crate::APP_ID);
    loop {
        let problem = match keychain.open(data_dir) {
            Ok(leftovers) => {
                app.update(move |s, _| s.secret_storage = SecretStorage::Secure(leftovers));
                return Some(Arc::new(keychain));
            }
            Err(problem) => problem,
        };
        let can_accept = problem == StoreProblem::Unavailable;
        let (send, receive) = mpsc::channel();
        app.update(move |s, _| s.secret_storage = SecretStorage::Blocked(problem, send));
        match receive.recv().ok()? {
            SecretChoice::Retry => continue,
            SecretChoice::AcceptPlaintext if can_accept => {
                app.update(|s, _| s.secret_storage = SecretStorage::Plaintext);
                return Some(Arc::new(FileSecrets::new(data_dir.join("secrets"))));
            }
            SecretChoice::AcceptPlaintext => return None,
        }
    }
}
