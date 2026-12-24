# Build and try the Flatpak

Each release carries this bundle, made by the same script; the [README](../../README.md#linux)
has the line that installs it. Here is how to make one from your own build. GNOME Platform 51
supplies the libraries at run time, including WebKitGTK for room widgets. You don't need the
GNOME SDK or Flatpak Builder.

## Build the bundle

Use a Linux machine that can run Flatpak sandboxes. Flatpak uses one even to check the app icon.
Start with the [Linux build dependencies](../../README.md#develop). You'll also need the WebKitGTK
4.1 development files to compile the app, plus Flatpak, desktop-file-utils and AppStream with
compose and SVG support to package it. On Debian 13:

```sh
sudo apt install libwebkit2gtk-4.1-dev flatpak desktop-file-utils appstream appstream-compose librsvg2-common
```

From the repository root, build for the machine you're on:

```sh
cargo build --locked --release -p better-matrix-desktop
packaging/flatpak/package.sh "$(uname -m)" "$(cargo pkgid -p better-matrix-desktop | sed 's/.*[@#]//')"
```

The script packages `target/release/better-matrix` as `dist/out/better-matrix-linux-<arch>.flatpak`.
It doesn't install anything. If you change the app, run both commands again.

## Before you sign in

The Flatpak keeps its database and its [keyring](../../README.md#session-secrets) entries apart from
a native install's, so you can sign in to the same accounts in both.

The app needs an unlocked Secret Service keyring. It can ask the service for more than just its
own secrets. For calls, PulseAudio allows playback and recording. The app opens webcams directly
through V4L2, so the bundle grants access to **all devices your user can access**, not just the
camera. It doesn't grant access to your whole home directory or the entire session bus.

## Install and check

Quit any running copy first, including one in the tray. This replaces any per-user installation
of the same Flatpak on the stable branch. The bundle is unsigned, so only install one you trust.
Flatpak may offer to add Flathub for the runtime.

```sh
flatpak install --user --bundle "dist/out/better-matrix-linux-$(flatpak --default-arch).flatpak"
flatpak info --user --show-permissions chat.bettermatrix.desktop
flatpak run --user chat.bettermatrix.desktop
```

You should see the sign-in screen on first launch. If you see **Secure storage needs attention**,
unlock the keyring and choose **Try again**.

- Sign in, quit fully and reopen the app. Check that you can still read encrypted messages.
- Make a video call. Check audio in both directions and ask whether the other person sees live
  video. On Wayland, try sharing your screen.
- Send and save a file, open a `matrix:` link and click a notification to return to its room.
  If your desktop has a tray, try reopening the window from it.

On KDE Plasma without a system tray widget, Better Matrix may keep running after you close
the window. Launch Better Matrix again to reopen it. To quit when you close the window, go to
**Settings → General** and turn off **Keep running in the system tray**.

To update, quit the app and install the new bundle with the same command. When a newer release is
out, the app's update icon offers the command that installs it. Flathub supplies the runtime,
not updates to the app. To remove the app, sign out, quit and run
`flatpak uninstall --user chat.bettermatrix.desktop`. This leaves the app's local data in place.
