//! Omarchy can send a click without an activation token. Wayland then only asks for
//! attention, and the window may already be urgent from the notification's flash.
//! Ask Hyprland to focus the clicked window on its workspace as well.

use std::process::Command;

pub(super) fn running() -> bool {
    std::env::var_os("HYPRLAND_INSTANCE_SIGNATURE").is_some_and(|id| !id.is_empty())
}

pub(super) fn focus(title: &str) {
    let title = title.to_owned();
    let _ = std::thread::Builder::new().name("notification-focus".into()).spawn(move || {
        let Ok(clients) = Command::new("hyprctl").args(["clients", "-j"]).output() else { return };
        let Some(address) = window_address(&clients.stdout, std::process::id(), &title) else { return };
        // Omarchy uses Lua dispatchers. Older Hyprland uses the focuswindow dispatcher.
        let selector = format!("address:{address}");
        let focus = format!(r#"hl.dsp.focus({{ window = "{selector}" }})"#);
        if !Command::new("hyprctl").args(["dispatch", &focus]).output().is_ok_and(|out| out.status.success()) {
            let _ = Command::new("hyprctl").args(["dispatch", "focuswindow", &selector]).output();
        }
    });
}

/// Room names can be arbitrary text. Only a unique compositor address ever goes into Lua.
fn window_address(json: &[u8], pid: u32, title: &str) -> Option<String> {
    let clients: serde_json::Value = serde_json::from_slice(json).ok()?;
    let mut matching = clients.as_array()?.iter().filter(|client| {
        client["pid"] == pid && client["class"] == crate::APP_ID && client["title"] == title && client["mapped"] == true
    });
    let address = matching.next()?["address"].as_str()?;
    let hex = address.strip_prefix("0x")?;
    (matching.next().is_none() && !hex.is_empty() && hex.bytes().all(|b| b.is_ascii_hexdigit()))
        .then(|| address.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_click_should_target_only_our_window_for_that_room() {
        let clients = br#"[
            {"pid":4,"class":"chat.bettermatrix.desktop","title":"Better Matrix","mapped":true,"address":"0x1"},
            {"pid":5,"class":"chat.bettermatrix.desktop","title":"Lab","mapped":true,"address":"0x2"},
            {"pid":4,"class":"chat.bettermatrix.desktop","title":"Lab","mapped":true,"address":"0x3"}
        ]"#;
        assert_eq!(window_address(clients, 4, "Lab").as_deref(), Some("0x3"));
    }

    #[test]
    fn rooms_with_the_same_title_should_leave_focus_to_rune() {
        let clients = br#"[
            {"pid":4,"class":"chat.bettermatrix.desktop","title":"Lab","mapped":true,"address":"0x2"},
            {"pid":4,"class":"chat.bettermatrix.desktop","title":"Lab","mapped":true,"address":"0x3"}
        ]"#;
        assert_eq!(window_address(clients, 4, "Lab"), None);
    }
}
