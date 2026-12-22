#!/usr/bin/env bash
set -euo pipefail
version=$(tr -d '[:space:]' < ictrek.app/VERSION)
tag=v$version
prefix=v-harness-$version
release="repos/$GITHUB_REPOSITORY/releases/tags/$tag"
win="$prefix-win-x64.exe"
mv "input/$prefix-win-x64-unsigned.exe" "signed/$win"
cd signed
test "$(head -c2 "$win")" = MZ
files=("$prefix-mac-arm64.dmg" "$prefix-mac-x64.dmg" "$win")
for file in "${files[@]}"; do
  test "$(stat -c %s "$file")" -gt 10000000
done
sha256sum "${files[@]}" > SHA256SUMS.txt
files+=(SHA256SUMS.txt)
gh api "$release" > ../release.json
jq -e --arg vos "v-harness_${version}_pull.tar" '(.draft or .prerelease | not) and any(.assets[]; .name == $vos)' ../release.json
pending=()
for file in "${files[@]}"; do
  digest="sha256:$(sha256sum "$file" | cut -d' ' -f1)"
  if jq -e --arg file "$file" 'any(.assets[]; .name == $file)' ../release.json >/dev/null; then
    jq -e --arg file "$file" --arg digest "$digest" 'any(.assets[]; .name == $file and .digest == $digest)' ../release.json
  else
    pending+=("$file")
  fi
done
if (( ${#pending[@]} )); then
  gh release upload "$tag" "${pending[@]}"
fi
gh api "$release" > ../release.json
for file in "${files[@]}"; do
  digest="sha256:$(sha256sum "$file" | cut -d' ' -f1)"
  jq -e --arg file "$file" --arg digest "$digest" 'any(.assets[]; .name == $file and .digest == $digest and .state == "uploaded")' ../release.json
done
if ! jq -e '(.body // "") | contains("<!-- harness-desktop -->")' ../release.json >/dev/null; then
  jq -r '.body // ""' ../release.json > ../notes.md
  printf '\n<!-- harness-desktop -->\n### Desktop\n\nmacOS (Apple silicon and Intel) is signed and notarized. The Windows x64 installer is unsigned. Verify downloads with SHA256SUMS.txt.\n\nDesktop source: %s\n' "$BUILD_SHA" >> ../notes.md
  gh release edit "$tag" --notes-file ../notes.md
fi
