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
gh auth status >/dev/null 2>&1 || { echo "Log in to GitHub first: gh auth login" >&2; exit 1; }
if gh release view "$TAG" >/dev/null 2>&1; then
  echo "Release $TAG already exists. Bump \"version-name\" in metadata.json." >&2
  exit 1
fi
# A tag without a release means an earlier run stopped halfway: resume it if the tag points at HEAD.
if git rev-parse --quiet --verify "refs/tags/$TAG" >/dev/null \
  && [[ "$(git rev-parse "$TAG^{commit}")" != "$(git rev-parse HEAD)" ]]; then
  echo "Tag $TAG points at another commit. Bump \"version-name\" in metadata.json." >&2
  exit 1
fi

pnpm test
ZIP="$("$ROOT/scripts/package.sh" | tail -n 1)"

git rev-parse --quiet --verify "refs/tags/$TAG" >/dev/null || git tag -a "$TAG" -m "AI Quota Monitor $VERSION"
git push --quiet origin "$TAG"
gh release create "$TAG" "$ZIP" --title "AI Quota Monitor $VERSION" --generate-notes
