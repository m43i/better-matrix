//! Native secret storage shared by the desktop and CLI. Opening happens before any account
//! can restore, refresh tokens or sign in, while the app holds its single-instance/store lock.

use std::fs;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use super::{FileSecrets, SecretError, SecretStore};
use crate::session::{OFFLINE_KEY_PREFIX, SECRET_PREFIX, StoredAccount, StoredAuth, StoredSecrets};

/// Why startup needs user intervention. Only Unavailable allows explicit use of private files.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum StoreProblem {
    /// No usable keychain and no saved session depends on it.
    Unavailable,
    /// A saved session has no file copy. Switching backends could strand its database.
    Required,
    /// Two different secrets claim the same key. Keep both until the conflict is resolved.
    Conflict(String, PathBuf),
    /// Reading, copying, verifying or removing a legacy secret failed.
    Migration,
}

/// macOS Keychain, Windows Credential Manager or Linux Secret Service.
#[derive(Debug)]
pub struct SystemKeychain(String);

impl SystemKeychain {
    /// A service shared across launches of the same application.
    pub fn new(service: &str) -> Self {
        Self(service.to_owned())
    }

    /// Separate sessions for the same account in different CLI data directories.
    pub fn for_directory(service: &str, root: &Path) -> std::io::Result<Self> {
        let path = root.canonicalize()?;
        let digest = Sha256::digest(path.as_os_str().as_encoded_bytes());
        Ok(Self(format!("{service}.{digest:x}")))
    }

    fn entry(&self, key: &str) -> Result<keyring::Entry, SecretError> {
        keyring::Entry::new(&self.0, key).map_err(|e| SecretError(e.to_string()))
    }

    /// Check the backend and migrate existing files. May prompt or block on D-Bus.
    /// Returns the directory to warn about if unclaimed files remain.
    pub fn open(&self, root: &Path) -> Result<Option<PathBuf>, StoreProblem> {
        prepare(self, root)
    }
}

impl SecretStore for SystemKeychain {
    fn get(&self, key: &str) -> Result<Option<String>, SecretError> {
        match self.entry(key)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(SecretError(error.to_string())),
        }
    }

    fn set(&self, key: &str, value: &str) -> Result<(), SecretError> {
        self.entry(key)?.set_password(value).map_err(|e| SecretError(e.to_string()))
    }

    fn delete(&self, key: &str) -> Result<(), SecretError> {
        match self.entry(key)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(SecretError(error.to_string())),
        }
    }
}

fn probe(store: &dyn SecretStore) -> bool {
    let Ok(value) = crate::random_hex(16) else { return false };
    let key = "probe";
    if store.set(key, &value).is_err() {
        return false;
    }
    let verified = store.get(key).ok().flatten().as_ref() == Some(&value);
    store.delete(key).is_ok() && verified
}

fn session_for(id: &str, path: &Path, value: &str) -> Result<StoredSecrets, StoreProblem> {
    let secrets: StoredSecrets = serde_json::from_str(value).map_err(|_| StoreProblem::Migration)?;
    let user = match &secrets.auth {
        StoredAuth::Password(session) => &session.meta.user_id,
        StoredAuth::OAuth { user, .. } => &user.meta.user_id,
    };
    if user.as_str() != id {
        return Err(StoreProblem::Conflict(id.to_owned(), path.to_owned()));
    }
    Ok(secrets)
}

/// Keep unlisted files out of future restores, even if the same user signs in again.
/// Each batch gets a fresh directory, so no earlier copy can be overwritten.
fn set_aside(dir: &Path, mut files: impl Iterator<Item = PathBuf>) -> Result<(), StoreProblem> {
    use StoreProblem::Migration;
    let Some(first) = files.next() else { return Ok(()) };
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    if !dir.try_exists().map_err(|_| Migration)? {
        builder.create(dir).map_err(|_| Migration)?;
    }
    let batch = dir.join(crate::random_hex(16).map_err(|_| Migration)?);
    builder.create(&batch).map_err(|_| Migration)?;
    for path in std::iter::once(first).chain(files) {
        let name = path.file_name().ok_or(Migration)?;
        fs::rename(&path, batch.join(name)).map_err(|_| Migration)?;
    }
    Ok(())
}

fn prepare(store: &dyn SecretStore, root: &Path) -> Result<Option<PathBuf>, StoreProblem> {
    use StoreProblem::{Conflict, Migration, Required, Unavailable};

    let root = std::path::absolute(root).map_err(|_| Migration)?;
    let files = FileSecrets::new(root.join("secrets"));
    let unclaimed = root.join("secrets-unclaimed");
    let leftovers = match unclaimed.symlink_metadata() {
        Ok(meta) if meta.is_dir() => Some(unclaimed.clone()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        _ => return Err(Migration),
    };
    let available = probe(store);
    match files.dir.symlink_metadata() {
        Ok(meta) if !meta.is_dir() => return Err(Migration),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound && available => return Ok(leftovers),
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(Migration),
        _ => {}
    }
    let accounts: Vec<StoredAccount> = match fs::read(root.join("accounts.json")) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| Migration)?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(_) => return Err(Migration),
    };
    let marker = files.dir.join(".migrating");
    let mut entries = std::collections::HashSet::new();
    if files.dir.try_exists().map_err(|_| Migration)? {
        for entry in fs::read_dir(&files.dir).map_err(|_| Migration)? {
            let entry = entry.map_err(|_| Migration)?;
            let path = entry.path();
            if !entry.file_type().map_err(|_| Migration)?.is_file() {
                return Err(Migration);
            }
            if path == marker {
                if !available {
                    return Err(Migration);
                }
            } else {
                entries.insert(path);
            }
        }
    }

    // Match filenames against the index, including suspended accounts. Older names were
    // lossy: refuse to guess which of two similar user IDs owns a file.
    let mut claimed = std::collections::HashSet::new();
    let mut pending = Vec::new();
    let mut requires_keychain = false;
    for account in &accounts {
        for prefix in [SECRET_PREFIX, OFFLINE_KEY_PREFIX] {
            let key = format!("{prefix}{}", account.id);
            let current = files.path(&key);
            let temp = current.with_extension("tmp");
            if entries.remove(&temp) {
                fs::remove_file(temp).map_err(|_| Migration)?;
            }
            // FileSecrets::get always preferred the current file. A refresh could leave
            // the old token in the legacy file, so retire it before removing the current one.
            let mut paths = Vec::new();
            for path in [current, files.legacy_path(&key)] {
                if entries.contains(&path) {
                    if !claimed.insert(path.clone()) {
                        return Err(Conflict(account.id.clone(), path));
                    }
                    paths.push(path);
                }
            }
            if paths.is_empty() {
                requires_keychain |= prefix == SECRET_PREFIX;
            } else {
                pending.push((key, &account.id, paths));
            }
        }
    }
    set_aside(&unclaimed, entries.into_iter().filter(|path| !claimed.contains(path)))?;
    if !available {
        return Err(if requires_keychain { Required } else { Unavailable });
    }

    for (key, id, paths) in pending {
        let path = paths.first().ok_or(Migration)?;
        let value = fs::read_to_string(path).map_err(|_| Migration)?;
        if key.starts_with(SECRET_PREFIX) {
            let session = session_for(id, path, &value)?;
            if let Some(legacy) = paths.get(1) {
                let old = session_for(id, legacy, &fs::read_to_string(legacy).map_err(|_| Migration)?)?;
                if old.passphrase != session.passphrase || old.auth.device_id() != session.auth.device_id() {
                    return Err(Conflict(id.clone(), legacy.clone()));
                }
            }
        }

        // From the first write until cleanup, don't switch a partially migrated store
        // back to files. A refresh there would leave different tokens in the two stores.
        let existing = store.get(&key).map_err(|_| Migration)?;
        if existing.as_ref().is_some_and(|saved| *saved != value) {
            return Err(Conflict(id.clone(), path.clone()));
        }
        if !marker.try_exists().map_err(|_| Migration)? {
            fs::File::create_new(&marker).map_err(|_| Migration)?;
        }
        if existing.is_none() {
            store.set(&key, &value).map_err(|_| Migration)?;
            if store.get(&key).map_err(|_| Migration)?.as_ref() != Some(&value) {
                return Err(Migration);
            }
        }
        for path in paths.into_iter().rev() {
            fs::remove_file(path).map_err(|_| Migration)?;
        }
    }
    FileSecrets::remove(&marker).map_err(|_| Migration)?;
    fs::remove_dir(&files.dir).map_err(|_| Migration)?;
    Ok(unclaimed.try_exists().map_err(|_| Migration)?.then_some(unclaimed))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::MemorySecrets;

    const SESSION: &str = "session:@a:example.org";
    const OFFLINE: &str = "offline-device:@a:example.org";
    const VALUE: &str = r#"{"auth":{"api":"password","user_id":"@a:example.org","device_id":"TEST","access_token":"fake"},"passphrase":"test"}"#;

    fn fixture() -> (tempfile::TempDir, FileSecrets) {
        let dir = tempfile::tempdir().unwrap();
        let account = StoredAccount {
            id: "@a:example.org".into(),
            homeserver: "https://example.org".into(),
            store_dir: "accounts/test".into(),
            signed_out: true,
        };
        fs::write(dir.path().join("accounts.json"), serde_json::to_vec(&[account]).unwrap()).unwrap();
        let files = FileSecrets::new(dir.path().join("secrets"));
        (dir, files)
    }

    #[test]
    fn opening_should_migrate_suspended_sessions_and_legacy_offline_keys_once() {
        let (dir, files) = fixture();
        files.set(SESSION, VALUE).unwrap();
        fs::write(files.legacy_path(OFFLINE), "offline").unwrap();
        let store = MemorySecrets::default();
        prepare(&store, dir.path()).unwrap();
        assert_eq!(store.get(SESSION).unwrap().as_deref(), Some(VALUE));
        assert_eq!(store.get(OFFLINE).unwrap().as_deref(), Some("offline"));
        assert!(!files.dir.exists());
        store.set(SESSION, "refreshed").unwrap();
        prepare(&store, dir.path()).unwrap();
        assert_eq!(store.get(SESSION).unwrap().as_deref(), Some("refreshed"));
    }

    #[test]
    fn a_refresh_should_take_precedence_over_a_stale_legacy_token() {
        let (dir, files) = fixture();
        files.set(SESSION, VALUE).unwrap();
        fs::write(files.legacy_path(SESSION), VALUE.replace("fake", "stale")).unwrap();
        let store = MemorySecrets::default();
        assert_eq!(prepare(&store, dir.path()), Ok(None));
        assert_eq!(store.get(SESSION).unwrap().as_deref(), Some(VALUE));
        assert!(!files.dir.exists());
    }

    #[test]
    fn a_legacy_file_for_another_device_should_stay_in_place() {
        let (dir, files) = fixture();
        files.set(SESSION, VALUE).unwrap();
        let legacy = files.legacy_path(SESSION);
        fs::write(&legacy, VALUE.replace("TEST", "OTHER")).unwrap();
        let store = MemorySecrets::default();
        assert_eq!(prepare(&store, dir.path()), Err(StoreProblem::Conflict("@a:example.org".into(), legacy.clone())));
        assert!(legacy.exists() && files.path(SESSION).exists());
    }

    #[test]
    fn a_conflicting_file_should_neither_replace_the_keychain_entry_nor_be_deleted() {
        let (dir, files) = fixture();
        files.set(SESSION, VALUE).unwrap();
        let store = MemorySecrets::default();
        store.set(SESSION, "other").unwrap();
        assert_eq!(
            prepare(&store, dir.path()),
            Err(StoreProblem::Conflict("@a:example.org".into(), files.path(SESSION)))
        );
        assert_eq!(files.get(SESSION).unwrap().as_deref(), Some(VALUE));
        assert_eq!(store.get(SESSION).unwrap().as_deref(), Some("other"));
    }

    #[test]
    fn unlisted_secrets_should_trigger_a_warning_without_blocking_migration() {
        let (dir, files) = fixture();
        files.set(SESSION, VALUE).unwrap();
        files.set("session:@old:example.org", "unlisted").unwrap();
        fs::write(files.path(SESSION).with_extension("tmp"), "partial").unwrap();
        let store = MemorySecrets::default();
        let unclaimed = dir.path().join("secrets-unclaimed");
        assert_eq!(prepare(&store, dir.path()), Ok(Some(unclaimed.clone())));
        assert_eq!(store.get(SESSION).unwrap().as_deref(), Some(VALUE));
        assert!(!files.dir.exists());
        let batch = fs::read_dir(unclaimed).unwrap().next().unwrap().unwrap().path();
        assert_eq!(FileSecrets::new(batch).get("session:@old:example.org").unwrap().as_deref(), Some("unlisted"));
    }

    #[test]
    fn signing_in_again_should_never_reclaim_a_leftover_file() {
        let (dir, files) = fixture();
        let index = dir.path().join("accounts.json");
        let account = fs::read(&index).unwrap();
        fs::write(&index, "[]").unwrap();
        let store = MemorySecrets::default();
        for old in ["first", "second"] {
            files.set(SESSION, old).unwrap();
            prepare(&store, dir.path()).unwrap();
        }
        fs::write(index, account).unwrap();
        store.set(SESSION, VALUE).unwrap();
        let unclaimed = dir.path().join("secrets-unclaimed");
        assert_eq!(prepare(&store, dir.path()), Ok(Some(unclaimed.clone())));
        assert_eq!(store.get(SESSION).unwrap().as_deref(), Some(VALUE));
        assert_eq!(fs::read_dir(unclaimed).unwrap().count(), 2);
    }

    #[test]
    fn a_failed_initial_read_should_not_mark_a_migration_as_started() {
        let (dir, files) = fixture();
        files.set(SESSION, VALUE).unwrap();
        let store = FailsOn(SESSION, MemorySecrets::default());
        store.1.set(SESSION, VALUE).unwrap();
        assert_eq!(prepare(&store, dir.path()), Err(StoreProblem::Migration));
        assert!(!files.dir.join(".migrating").exists());
    }

    struct FailsOn(&'static str, MemorySecrets);

    impl SecretStore for FailsOn {
        fn set(&self, key: &str, value: &str) -> Result<(), SecretError> {
            self.1.set(key, value)
        }

        fn get(&self, key: &str) -> Result<Option<String>, SecretError> {
            let value = self.1.get(key)?;
            if key == self.0 && value.is_some() {
                return Err(SecretError("unavailable".into()));
            }
            Ok(value)
        }

        fn delete(&self, key: &str) -> Result<(), SecretError> {
            self.1.delete(key)
        }
    }

    #[test]
    fn failed_verification_should_keep_the_file_and_resume_with_the_same_keychain_copy() {
        let (dir, files) = fixture();
        files.set(SESSION, VALUE).unwrap();
        let store = FailsOn(SESSION, MemorySecrets::default());
        assert_eq!(prepare(&store, dir.path()), Err(StoreProblem::Migration));
        assert_eq!(files.get(SESSION).unwrap().as_deref(), Some(VALUE));
        let unavailable = FailsOn("probe", MemorySecrets::default());
        assert_eq!(prepare(&unavailable, dir.path()), Err(StoreProblem::Migration));
        prepare(&store.1, dir.path()).unwrap();
        assert!(!files.dir.exists());
        assert_eq!(store.1.get(SESSION).unwrap().as_deref(), Some(VALUE));
    }

    #[test]
    fn an_outage_should_never_downgrade_a_keychain_account() {
        let (dir, _) = fixture();
        let unavailable = FailsOn("probe", MemorySecrets::default());
        assert_eq!(prepare(&unavailable, dir.path()), Err(StoreProblem::Required));
        assert!(!dir.path().join("secrets").exists());
    }

    #[test]
    fn existing_files_should_wait_for_consent_during_an_outage() {
        let (dir, files) = fixture();
        files.set(SESSION, VALUE).unwrap();
        let unavailable = FailsOn("probe", MemorySecrets::default());
        assert_eq!(prepare(&unavailable, dir.path()), Err(StoreProblem::Unavailable));
        assert_eq!(files.get(SESSION).unwrap().as_deref(), Some(VALUE));
    }

    #[test]
    fn cli_directories_should_have_distinct_stable_keychain_services() {
        let (first, second) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let service = |dir: &Path| SystemKeychain::for_directory("cli", dir).unwrap().0;
        assert_ne!(service(first.path()), service(second.path()));
        assert_eq!(service(first.path()), service(&first.path().join(".")));
    }
}
