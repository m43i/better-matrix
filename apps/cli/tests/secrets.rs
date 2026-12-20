//! Exercise the real CLI with a nonexistent session bus, never the developer's keychain.
#![cfg(target_os = "linux")]

use std::process::Command;

fn offline(dir: &std::path::Path) -> Command {
    let mut bm = Command::new(env!("CARGO_BIN_EXE_bm"));
    bm.env("DBUS_SESSION_BUS_ADDRESS", format!("unix:path={}/missing", dir.display()))
        .env("LC_ALL", "C")
        .arg("--data-dir")
        .arg(dir)
        .args(["--yes", "--no-input", "--json"]);
    bm
}

#[test]
fn an_unavailable_keychain_should_require_consent_on_every_invocation() {
    let dir = tempfile::tempdir().unwrap();
    let accepted = offline(dir.path()).args(["--unsafe-secret-store", "auth", "list"]).output().unwrap();
    assert!(accepted.status.success());
    assert!(String::from_utf8_lossy(&accepted.stderr).contains("WARNING"));
    assert_eq!(serde_json::from_slice::<serde_json::Value>(&accepted.stdout).unwrap(), serde_json::json!([]));
    let refused = offline(dir.path()).args(["auth", "list"]).output().unwrap();
    assert!(!refused.status.success());
    assert!(String::from_utf8_lossy(&refused.stderr).contains("--unsafe-secret-store"));
    assert!(!dir.path().join("secrets").exists());
}
