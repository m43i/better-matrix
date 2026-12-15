#!/usr/bin/env bash
# Render one PNG for the app bundle or the Dock icon embedded in a bare binary.
set -euo pipefail

# macOS tiles occupy 824 of 1024 pixels. Round each transparent inset down to a whole pixel.
size=$1
inset=$((size * 100 / 1024))
tile=$((size - 2 * inset))
sips -z "$tile" "$tile" -p "$size" "$size" "$(dirname "$0")/../icons/better-matrix-1024.png" --out "$2" >/dev/null
