#!/usr/bin/env bash
# Publishes what installed apps update from: the pages, the APK and a signed
# note saying which build they are (read by Updater.java).
#   publish-update.sh phone|tv <app id> <build number> <signed apk>
# Needs KEYSTORE_PASSWORD, KEY_ALIAS, KEY_PASSWORD, GH_TOKEN and the keystore at
# $RUNNER_TEMP/sahrae-release.jks.
#
# The numbered files go up first and the note last, so an app never reads a
# note whose files are not there yet.
set -euo pipefail
VARIANT="$1"; APP="$2"; BUILD="$3"; APK="$4"
PUBLIC=android/app/src/main/assets/public
STAMP=android/app/src/main/assets/sahrae-build.json
TAG=$(node -p "JSON.parse(require('fs').readFileSync('$STAMP','utf8')).channels[0]")
SHELL_ID=$(node -p "JSON.parse(require('fs').readFileSync('$STAMP','utf8')).shell")
OUT="$RUNNER_TEMP/update"; rm -rf "$OUT"; mkdir -p "$OUT"

test -f "$PUBLIC/index.html"
WEB="pages-$BUILD.zip"; APKNAME="Sahrae-$VARIANT-$BUILD.apk"
(cd "$PUBLIC" && zip -qr9 "$OUT/$WEB" .)
cp "$APK" "$OUT/$APKNAME"

# Never replace a newer build with an older one (two pushes, the first one slower).
if gh release download "$TAG" -p update.txt -D "$RUNNER_TEMP/live" --clobber 2>/dev/null; then
  LIVE=$(sed -n 2p "$RUNNER_TEMP/live/update.txt" | node -p "JSON.parse(require('fs').readFileSync(0,'utf8')).build")
  if [ "$LIVE" -gt "$BUILD" ]; then echo "Build $LIVE is already out; leaving it."; exit 0; fi
fi

sha() { sha256sum "$1" | cut -d' ' -f1; }
printf '{"app":"%s","build":%s,"shell":"%s","tag":"%s","web":"%s","webSha":"%s","webBytes":%s,"apk":"%s","apkSha":"%s","apkBytes":%s}' \
  "$APP" "$BUILD" "$SHELL_ID" "$TAG" \
  "$WEB" "$(sha "$OUT/$WEB")" "$(stat -c %s "$OUT/$WEB")" \
  "$APKNAME" "$(sha "$OUT/$APKNAME")" "$(stat -c %s "$OUT/$APKNAME")" > "$OUT/note.json"

# Signed with the key that signs the APK: the app checks it against its own certificate.
KEY="$RUNNER_TEMP/update-key.pem"; P12="$RUNNER_TEMP/update-key.p12"
trap 'rm -f "$KEY" "$P12"' EXIT
export P12PASS="$(openssl rand -hex 16)"
keytool -importkeystore -noprompt -srckeystore "$RUNNER_TEMP/sahrae-release.jks" -srcstorepass:env KEYSTORE_PASSWORD \
  -srcalias "$KEY_ALIAS" -srckeypass:env KEY_PASSWORD \
  -destkeystore "$P12" -deststoretype PKCS12 -deststorepass:env P12PASS -destkeypass:env P12PASS 2>/dev/null
(umask 077; openssl pkcs12 -in "$P12" -passin env:P12PASS -nocerts -nodes -out "$KEY")
openssl dgst -sha256 -sign "$KEY" "$OUT/note.json" | base64 -w0 > "$OUT/update.txt"
printf '\n' >> "$OUT/update.txt"; cat "$OUT/note.json" >> "$OUT/update.txt"

gh release view "$TAG" >/dev/null 2>&1 || gh release create "$TAG" --prerelease --latest=false --target "$GITHUB_SHA" \
  --title "App updates ($VARIANT): not for downloading by hand" \
  --notes "Installed Sahrae apps fetch these files by themselves. To install Sahrae, use the \`preview\` (phone) or \`tv\` release."
gh release upload "$TAG" "$OUT/$WEB" "$OUT/$APKNAME" --clobber
gh release upload "$TAG" "$OUT/update.txt" --clobber
# Keep the two newest builds: someone may be downloading the one before.
gh release view "$TAG" --json assets -q '.assets[].name' | grep -E '^(pages-|Sahrae-)' | while read -r f; do
  n=$(echo "$f" | grep -oE '[0-9]+' | tail -1)
  [ "$n" -lt "$((BUILD - 1))" ] && gh release delete-asset "$TAG" "$f" --yes || true
done
echo "Published build $BUILD to $TAG" >> "$GITHUB_STEP_SUMMARY"; cat "$OUT/note.json"
