#!/usr/bin/env bash
set -euo pipefail

APP_LABEL="v-harness"
TAG_PREFIX="vos-desktop-v"
VERSION_FILE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/VERSION"
REPO_ROOT="$(git -C "$(dirname "$VERSION_FILE")" rev-parse --show-toplevel)"

usage() {
  cat <<'EOF'
Usage:
  ./ictrek.app/scripts/release_desktop.sh [--dry-run]

Builds the desktop installers on GitHub Actions without releasing the web
package. Requires a clean worktree with committed changes; creates and pushes
a vos-desktop-v<version>-test.<timestamp> tag that only triggers
.github/workflows/vos-desktop.yml.
EOF
}

[[ "${1:-}" != "-h" && "${1:-}" != "--help" ]] || { usage; exit 0; }
[[ "$#" -le 1 && ( "${1:-}" == "" || "${1:-}" == "--dry-run" ) ]] || { usage >&2; exit 1; }

cd "$REPO_ROOT"
version="$(tr -d '[:space:]' < "$VERSION_FILE")"
stamp="$(date -u +%Y%m%d%H%M%S)"
tag="${TAG_PREFIX}${version}-test.${stamp}"

if [[ "${1:-}" == "--dry-run" ]]; then
  printf '%s\n' "$tag"
  exit 0
fi

git diff --quiet && git diff --cached --quiet || {
  echo "worktree is not clean; commit code changes before building desktop installers" >&2
  exit 1
}

if git ls-remote --exit-code --tags origin "refs/tags/${tag}" >/dev/null 2>&1; then
  echo "tag already exists on origin: ${tag}" >&2
  exit 1
fi

git tag "$tag"
git push origin "$tag"

echo "Pushed ${tag} for ${APP_LABEL}. GitHub Actions will build the desktop installers without triggering the web release."
