#!/usr/bin/env bash
# Builds a signed and notarized Bakrac DMG for Apple Silicon, together with
# what installed apps update themselves from: the archive of the app, signed
# with the updater key, and latest.json, which points at it. When the GitHub
# CLI is installed, all three are uploaded to a draft GitHub release.
#
# One-time setup:
#   1. A "Developer ID Application" certificate in the login keychain.
#   2. An App Store Connect API key (App Store Connect > Users and Access >
#      Integrations > App Store Connect API, "Developer" access), saved as
#      ~/.appstoreconnect/private_keys/AuthKey_<KEY_ID>.p8
#   3. The issuer ID from that page in the environment:
#      export APPLE_API_ISSUER=<ISSUER_ID>
#      The key ID is read from the file name; set APPLE_API_KEY when that
#      folder holds more than one key.
#   4. The key pair that signs updates, made once with
#      pnpm tauri signer generate -w ~/.tauri/bakrac.key
#      The public key it prints goes into plugins.updater.pubkey in
#      src-tauri/tauri.conf.json. The private key and its password stay out
#      of the repository, and a copy of both belongs somewhere safe: installed
#      apps accept only updates signed with this key, so losing it means every
#      user has to download the next version by hand. In the environment:
#      export TAURI_SIGNING_PRIVATE_KEY="$HOME/.tauri/bakrac.key"
#      export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=<PASSWORD>
#      (the password variable is set but empty when the key has none)
#
# Usage: bump the version in package.json, src-tauri/Cargo.toml and
# src-tauri/tauri.conf.json, commit, push, then run `pnpm release`.
set -euo pipefail

cd "$(dirname "$0")/.."

fail() {
  echo "release: $*" >&2
  exit 1
}

if [[ -z "${APPLE_API_KEY:-}" ]]; then
  keys=("$HOME"/.appstoreconnect/private_keys/AuthKey_*.p8)
  [[ ${#keys[@]} -eq 1 && -f "${keys[0]}" ]] || fail "set APPLE_API_KEY to the App Store Connect API key ID"
  APPLE_API_KEY=$(basename "${keys[0]}" .p8)
  APPLE_API_KEY=${APPLE_API_KEY#AuthKey_}
fi
export APPLE_API_KEY
[[ -n "${APPLE_API_ISSUER:-}" ]] || fail "set APPLE_API_ISSUER to the App Store Connect issuer ID"
export APPLE_API_KEY_PATH="${APPLE_API_KEY_PATH:-$HOME/.appstoreconnect/private_keys/AuthKey_${APPLE_API_KEY}.p8}"
[[ -f "$APPLE_API_KEY_PATH" ]] || fail "API key file not found: $APPLE_API_KEY_PATH"

if [[ -z "${APPLE_SIGNING_IDENTITY:-}" ]]; then
  APPLE_SIGNING_IDENTITY=$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: .*\)"$/\1/p' | head -n 1)
fi
[[ -n "$APPLE_SIGNING_IDENTITY" ]] || fail "no Developer ID Application certificate in the keychain"
export APPLE_SIGNING_IDENTITY

# Tauri signs the archive of the app with this key; it takes the key itself
# or the path of its file. Without the password variable it would stop and ask.
[[ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]] || fail "set TAURI_SIGNING_PRIVATE_KEY to the updater's private key or to its path"
[[ -n "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD+set}" ]] || fail "set TAURI_SIGNING_PRIVATE_KEY_PASSWORD (empty when the key has no password)"

version=$(node -p 'require("./src-tauri/tauri.conf.json").version')
tag="v$version"

# Release only committed, pushed code, and never reuse a tag.
[[ -z "$(git status --porcelain)" ]] || fail "working tree has uncommitted changes"
git fetch --quiet origin
[[ -n "$(git branch -r --contains HEAD)" ]] || fail "HEAD is not pushed to origin"
if git ls-remote --exit-code --tags origin "refs/tags/$tag" >/dev/null; then
  fail "tag $tag already exists; bump the version"
fi

pnpm test
pnpm lint

# The licenses of the bundled npm packages and Rust crates ask for their
# notices to travel with binary copies. tauri.release.conf.json puts the
# generated file and Bakrac's own license into the app's Resources folder.
pnpm notices

# Signs the app with the hardened runtime, notarizes and staples it, then
# builds the DMG and the updater's archive around the stapled app.
pnpm tauri build --bundles app,dmg --config src-tauri/tauri.release.conf.json

resources="src-tauri/target/release/bundle/macos/Bakrac.app/Contents/Resources"
for notice in LICENSE THIRD-PARTY-NOTICES.txt; do
  [[ -s "$resources/$notice" ]] || fail "$notice is missing from the app bundle"
done

# Tauri does not notarize the DMG itself. Notarizing it too lets Gatekeeper
# accept the download without an online check.
dmg="src-tauri/target/release/bundle/dmg/Bakrac_${version}_aarch64.dmg"
codesign --force --timestamp --sign "$APPLE_SIGNING_IDENTITY" "$dmg"
xcrun notarytool submit "$dmg" --key "$APPLE_API_KEY_PATH" --key-id "$APPLE_API_KEY" --issuer "$APPLE_API_ISSUER" --wait
xcrun stapler staple "$dmg"
spctl --assess --type open --context context:primary-signature --verbose "$dmg"

# An update replaces the installed app with the one in this archive, so that
# one has to pass Gatekeeper by itself: signed, notarized and stapled.
archive="src-tauri/target/release/bundle/macos/Bakrac.app.tar.gz"
[[ -s "$archive" && -s "$archive.sig" ]] || fail "the updater's archive or its signature was not built"
unpacked=$(mktemp -d)
trap 'rm -rf "$unpacked"' EXIT
tar -xzf "$archive" -C "$unpacked"
xcrun stapler validate "$unpacked/Bakrac.app"
spctl --assess --type execute --verbose "$unpacked/Bakrac.app"

feed="src-tauri/target/release/bundle/macos/latest.json"
node scripts/update-feed.mjs "$archive.sig" "$feed"

if command -v gh >/dev/null; then
  gh release create "$tag" "$dmg" "$archive" "$feed" --draft --target "$(git rev-parse HEAD)" --title "Bakrac $version" --generate-notes
  echo "Draft release $tag created. Review and publish it on GitHub: installed apps are offered $version once it is the latest published release."
else
  echo "Ready: $dmg, $archive and $feed"
  echo "Create release $tag on GitHub and attach the three files, or install the GitHub CLI (brew install gh) and rerun."
fi
