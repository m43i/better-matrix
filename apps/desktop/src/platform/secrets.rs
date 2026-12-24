//! Choose storage before the engine restores accounts. Only the engine thread waits for
//! a retry. Quitting drops the sender.

use std::path::Path;
use std::sync::{Arc, mpsc};

use matrix_core::secrets::{StoreProblem, SystemKeychain};
use matrix_core::{FileSecrets, SecretStore};
use rune::AppHandle;

use crate::state::{SecretStorage, State};

/// The keychain service the desktop's secrets are kept under. A Flatpak has a data folder of its
/// own but the same keyring as a native install, so it has a service of its own too: signing in
/// to an account in one must not replace the passphrase of the other's database.
fn service(flatpak: bool) -> &'static str {
    if flatpak { "chat.bettermatrix.desktop.flatpak" } else { crate::APP_ID }
}

fn keychain() -> SystemKeychain {
    SystemKeychain::new(service(cfg!(target_os = "linux") && Path::new(super::FLATPAK_INFO).exists()))
}

/// GIPHY keys always use the system keychain, even when the user accepted plaintext sessions.
pub fn system_keychain() -> Arc<dyn SecretStore> {
    Arc::new(keychain())
}

pub fn system_secrets(data_dir: &Path, app: AppHandle<State>, allow_plaintext: bool) -> Option<Arc<dyn SecretStore>> {
    let keychain = keychain();
    loop {
        let problem = match keychain.open(data_dir) {
            Ok(leftovers) => {
                app.update(move |s, _| s.secret_storage = SecretStorage::Secure(leftovers));
                return Some(Arc::new(keychain));
            }
            Err(StoreProblem::Unavailable) if allow_plaintext => {
                app.update(|s, _| s.secret_storage = SecretStorage::Plaintext);
                return Some(Arc::new(FileSecrets::new(data_dir.join("secrets"))));
            }
            Err(problem) => problem,
        };
        let (retry, receive) = mpsc::channel();
        app.update(move |s, _| s.secret_storage = SecretStorage::Blocked(problem, retry));
        receive.recv().ok()?;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_flatpak_should_not_share_a_native_installs_secrets() {
        assert_eq!(service(false), crate::APP_ID);
        assert_ne!(service(true), service(false));
    }
}
