//! What Rune's StatusNotifier tray doesn't check: that a host can actually show the icon, and
//! that the watcher lists this process's item. Rune trusts the watcher's
//! `IsStatusNotifierHostRegistered`, which stays true where nothing shows the icon: Plasma's
//! host outlives the panel's tray widget, and KDE's watcher in KDED reports a host with no panel
//! tray at all.

use std::future::Future;
use std::time::Duration;

use futures_lite::future::{block_on, race};
use zbus::names::OwnedBusName;
use zbus::{Connection, Proxy, fdo::DBusProxy, proxy};

use super::Seen;

const WATCHER: &str = "org.kde.StatusNotifierWatcher";
const PLASMA_SHELL: &str = "org.kde.plasmashell";
const PLASMA_HAS_TRAY: &str = r#"print(panels().concat(desktops()).some(function (container) {
    return container.screen >= 0 && container.widgets("org.kde.plasma.systemtray").length > 0;
}));"#;
const RPC_TIMEOUT: Duration = Duration::from_secs(1);

/// Rune registers its own connection's unique name, not the one we use to query the watcher.
/// A D-Bus proxy can hide the connection's process ID or report its own instead.
pub fn item_bus_name(tray: &rune::Tray) -> Option<String> {
    // Rune has no accessor yet. Its Linux backend attaches the connection before Tray::new
    // returns. Copy just the name so the watcher can't keep the icon alive.
    let stop = tray.native.stop.as_ref()?;
    let connection = stop.conn.lock().ok()?;
    connection.as_ref()?.unique_name().map(str::to_owned)
}

/// The session bus, asked on the tray's watcher thread.
pub struct Host {
    connection: Connection,
    item_name: String,
}

impl Host {
    pub fn connect(item_name: String) -> Option<Self> {
        let connection = block_on(timed(RPC_TIMEOUT, Connection::session()))?.ok()?;
        Some(Self { connection, item_name })
    }

    /// Whether a host shows this process's icon.
    pub fn check(&self) -> Seen {
        let checked = block_on(timed(RPC_TIMEOUT, async {
            let watcher = host_watcher(&self.connection).await?;
            let bus = DBusProxy::new(&self.connection).await?;
            availability(&watcher, &bus, &self.item_name).await
        }));
        match checked {
            Some(Ok(seen)) => seen,
            Some(Err(_)) | None => Seen::Unsure,
        }
    }
}

async fn availability(watcher: &Proxy<'_>, bus: &DBusProxy<'_>, item_name: &str) -> zbus::Result<Seen> {
    if !watcher.get_property::<bool>("IsStatusNotifierHostRegistered").await? {
        return Ok(Seen::Absent);
    }
    let names = bus.list_names().await?;
    if !host_available(watcher.connection(), bus, &names).await? {
        return Ok(Seen::Absent);
    }
    let registered: Vec<String> = watcher.get_property("RegisteredStatusNotifierItems").await?;
    Ok(registration(&registered, item_name))
}

fn registration(registered: &[String], item_name: &str) -> Seen {
    // Some watchers append the default object path, GNOME's AppIndicator extension (up to v65)
    // after an "@". A longer bus name isn't a match.
    for item in registered {
        if matches!(item.strip_prefix(item_name), Some("" | "/StatusNotifierItem" | "@/StatusNotifierItem")) {
            return Seen::Shown;
        }
    }
    Seen::Unsure
}

async fn host_available(connection: &Connection, bus: &DBusProxy<'_>, names: &[OwnedBusName]) -> zbus::Result<bool> {
    let plasma = if names.iter().any(|name| name.as_str() == PLASMA_SHELL) {
        Some(bus.get_name_owner(PLASMA_SHELL.try_into()?).await?)
    } else {
        None
    };
    let mut plasma_host = false;
    for host in names.iter().filter(|name| {
        name.starts_with("org.kde.StatusNotifierHost-") || name.starts_with("org.freedesktop.StatusNotifierHost-")
    }) {
        if let Some(plasma) = &plasma
            && bus.get_name_owner(host.clone().into_inner()).await? == *plasma
        {
            plasma_host = true;
        } else {
            return Ok(true);
        }
    }
    if plasma_host {
        // Plasma's singleton can keep its host name after the last tray widget is removed.
        // Ask the shell for the presence of a widget on a screen. The query only reads it.
        let shell = Proxy::new(connection, PLASMA_SHELL, "/PlasmaShell", "org.kde.PlasmaShell").await?;
        let result: String = shell.call("evaluateScript", &(PLASMA_HAS_TRAY,)).await?;
        return Ok(result.trim() == "true");
    }
    // Plasma's watcher in KDED reports true even when the panel's tray is gone.
    // Check who owns the watcher so hosts built into a watcher, such as GNOME's, still work.
    for kded in names.iter().filter(|name| matches!(name.as_str(), "org.kde.kded6" | "org.kde.kded5")) {
        if bus.get_name_owner(kded.clone().into_inner()).await? == bus.get_name_owner(WATCHER.try_into()?).await? {
            return Ok(false);
        }
    }
    Ok(true)
}

async fn host_watcher(connection: &Connection) -> zbus::Result<Proxy<'_>> {
    proxy::Builder::new(connection)
        .destination(WATCHER)
        .path("/StatusNotifierWatcher")
        .interface(WATCHER)
        .cache_properties(proxy::CacheProperties::No)
        .build()
        .await
}

async fn timed<T>(timeout: Duration, operation: impl Future<Output = T>) -> Option<T> {
    race(async { Some(operation.await) }, async {
        async_io::Timer::after(timeout).await;
        None
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_registered_bus_name_alone_should_confirm_the_icon() {
        assert_eq!(registration(&[":1.42".into()], ":1.42"), Seen::Shown);
    }

    #[test]
    fn the_watcher_may_append_the_default_object_path() {
        let items = [":1.4".into(), ":1.42/StatusNotifierItem".into()];
        assert_eq!(registration(&items, ":1.42"), Seen::Shown);
    }

    #[test]
    fn gnomes_watcher_may_join_the_object_path_with_an_at_sign() {
        assert_eq!(registration(&[":1.42@/StatusNotifierItem".into()], ":1.42"), Seen::Shown);
    }

    #[test]
    fn another_connection_with_the_same_prefix_should_not_count() {
        assert_eq!(registration(&[":1.420/StatusNotifierItem".into()], ":1.42"), Seen::Unsure);
    }

    #[test]
    fn another_object_on_the_same_connection_should_not_count() {
        assert_eq!(registration(&[":1.42/OtherItem".into()], ":1.42"), Seen::Unsure);
    }

    #[test]
    fn an_empty_list_should_give_the_icon_time_to_register() {
        assert_eq!(registration(&[], ":1.42"), Seen::Unsure);
    }
}
