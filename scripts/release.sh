#!/usr/bin/env bash
# Publishes a GitHub release with the packaged extension, tagged with metadata.json "version-name".
# Bump "version-name" and commit it on main before running.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
VERSION="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version-name"])' metadata.json)"
TAG="v$VERSION"

[[ "$(git branch --show-current)" == "main" ]] || { echo "Run the release from main." >&2; exit 1; }
[[ -z "$(git status --porcelain)" ]] || { echo "Commit or stash your changes first." >&2; exit 1; }
git fetch --quiet origin main --tags
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || { echo "main differs from origin/main. Push or pull first." >&2; exit 1; }
if git rev-parse --quiet --verify "refs/tags/$TAG" >/dev/null; then
  echo "Tag $TAG already exists. Bump \"version-name\" in metadata.json." >&2
  exit 1
fi

pnpm test
ZIP="$("$ROOT/scripts/package.sh" | tail -n 1)"

git tag -a "$TAG" -m "AI Quota Monitor $VERSION"
git push --quiet origin "$TAG"
gh release create "$TAG" "$ZIP" --title "AI Quota Monitor $VERSION" --generate-notes
