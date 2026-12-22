#!/usr/bin/env bash
set -euo pipefail
version=$(tr -d '[:space:]' < ictrek.app/VERSION)
tag=v$version
prefix=ViviHarness-$version
win="$prefix-win-x64.exe"
mv "input/$prefix-win-x64-unsigned.exe" "signed/$win"
cd signed
test "$(head -c2 "$win")" = MZ
files=("$prefix-mac-arm64.dmg" "$prefix-mac-x64.dmg" "$win")
for file in "${files[@]}"; do
  test "$(stat -c %s "$file")" -gt 10000000
done
vos="ViviHarness_${version}_pull.tar"
if [[ "$BACKFILL" == false ]]; then
  mv "../vos/ictrek.app/dist/$vos" .
  test -s "$vos"
  files+=("$vos")
  if ! gh release view "$tag" >/dev/null 2>&1; then
    gh release create "$tag" --draft --target "$BUILD_SHA" --title "$tag" --notes-file ../vos/release-notes.md
  fi
fi
sha256sum "${files[@]}" > SHA256SUMS.txt
files+=(SHA256SUMS.txt)
release=$(gh release view "$tag" --json apiUrl --jq .apiUrl)
gh api "$release" > ../release.json
if [[ "$BACKFILL" == true ]]; then
  jq -e --arg vos "$vos" '(.draft or .prerelease | not) and any(.assets[]; .name == $vos)' ../release.json
else
  jq -e --arg sha "$BUILD_SHA" '.draft and .target_commitish == $sha' ../release.json
fi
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

if [[ "$BACKFILL" == false ]]; then
  gh release edit "$tag" --draft=false --latest
fi
gh api "repos/$GITHUB_REPOSITORY/releases/tags/$tag" |
  jq -e --arg tag "$tag" '.tag_name == $tag and (.draft or .prerelease | not)'
