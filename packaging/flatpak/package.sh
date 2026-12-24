#!/usr/bin/env bash
# Packages a Linux release build (target/release/better-matrix) as a Flatpak bundle, into dist/out
# beside packaging/linux/package.sh's files. Needs flatpak, desktop-file-utils and AppStream with
# compose; fetches nothing. Run it on the architecture it packages, from the repository root.
#
#   packaging/flatpak/package.sh <x86_64|aarch64> <version>
set -euo pipefail

arch="$1"
version="$2"
id=chat.bettermatrix.desktop
gnome=51
bundle="better-matrix-linux-$arch.flatpak"

if [[ ! -x target/release/better-matrix ]]; then
  echo "Build the desktop app first: cargo build --locked --release -p better-matrix-desktop" >&2
  exit 1
fi

mkdir -p dist/out
work=$(mktemp -d dist/flatpak.XXXXXXXX)
trap 'rm -rf "$work"' EXIT
app="$work/app"
share="$app/files/share"
mkdir -p "$share/metainfo"

# Cargo already built the executable. Describe the runtime without installing the SDK.
cat > "$app/metadata" <<EOF
[Application]
name=$id
runtime=org.gnome.Platform/$arch/$gnome
sdk=org.gnome.Sdk/$arch/$gnome
EOF

install -Dm755 target/release/better-matrix "$app/files/bin/better-matrix"
install -Dm644 LICENSE "$share/licenses/$id/LICENSE"

# Flatpak exports icons named after the app ID. Keep the shared launcher and its matrix: handler.
desktop-file-install --dir="$share/applications" --set-icon="$id" "packaging/linux/$id.desktop"
install -Dm644 apps/desktop/assets/icon.svg "$share/icons/hicolor/scalable/apps/$id.svg"
install -Dm644 packaging/icons/better-matrix-256.png "$share/icons/hicolor/256x256/apps/$id.png"

# Flatpak reads the version and icons from the compiled AppStream catalogue.
metainfo="$share/metainfo/$id.metainfo.xml"
sed -e "s/@VERSION@/$version/" -e "s/@DATE@/$(date -u +%F)/" \
  "packaging/linux/$id.metainfo.xml.in" > "$metainfo"
appstreamcli validate --no-net "$metainfo"
appstreamcli compose --no-net --prefix=/ --origin="$id" \
  --data-dir="$share/app-info/xmls" --icons-dir="$share/app-info/icons/flatpak" "$app/files"

# The camera opens V4L2 devices directly. Flatpak has no webcam-only device permission.
# From 1.12, instances of an app share their runtime folder, where a second launch finds the first
# (two must never share the stores).
flatpak build-finish --command=better-matrix --require-version=1.12.0 \
  --share=network --socket=wayland --socket=fallback-x11 --share=ipc \
  --socket=pulseaudio --device=all \
  --talk-name=org.freedesktop.secrets \
  --talk-name=org.freedesktop.Notifications \
  --talk-name=org.kde.StatusNotifierWatcher "$app"

flatpak build-export "$work/repo" "$app" stable
flatpak build-bundle --runtime-repo=https://dl.flathub.org/repo/flathub.flatpakrepo \
  "$work/repo" "$work/$bundle" "$id" stable
mv "$work/$bundle" dist/out/
echo "Built dist/out/$bundle"
