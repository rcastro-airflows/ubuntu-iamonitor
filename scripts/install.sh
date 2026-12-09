#!/usr/bin/env bash
# Builds the extension and installs it for the current user.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UUID="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["uuid"])' "$ROOT/metadata.json")"
TARGET="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"

cd "$ROOT"
pnpm run build
glib-compile-schemas --strict schemas/

rm -rf "$TARGET"
mkdir -p "$TARGET"
cp -r dist/. "$TARGET/"
cp metadata.json stylesheet.css "$TARGET/"
cp -r schemas icons "$TARGET/"

echo "Installed $UUID to $TARGET"
echo "Log out and back in (Wayland), then run: gnome-extensions enable $UUID"
