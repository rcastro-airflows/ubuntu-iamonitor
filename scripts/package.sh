#!/usr/bin/env bash
# Builds the extension and writes an installable zip to the repository root.
# Install it with: gnome-extensions install --force <zip>
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UUID="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["uuid"])' "$ROOT/metadata.json")"
OUTPUT="$ROOT/$UUID.shell-extension.zip"

cd "$ROOT"
pnpm run build
glib-compile-schemas --strict schemas/

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
cp -r dist/. "$STAGE/"
cp metadata.json stylesheet.css "$STAGE/"
cp -r schemas icons "$STAGE/"

rm -f "$OUTPUT"
(cd "$STAGE" && zip -qr "$OUTPUT" .)
echo "$OUTPUT"
