#!/usr/bin/env bash
set -euo pipefail
umask 077
export LC_ALL=C
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
: "${GITHUB_REPOSITORY:?Set the release repository.}"
: "${GITHUB_SHA:?Set the source commit.}"
: "${ZUKIMANGA_BUILD_NUMBER:?Set the release build number.}"
[[ "$ZUKIMANGA_BUILD_NUMBER" =~ ^[1-9][0-9]*$ ]]
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
: "${sdk:?Set ANDROID_HOME or ANDROID_SDK_ROOT.}"
tools="$sdk/build-tools/35.0.0"
vault_tag=zukimanga-private-signing-vault-v1
vault_file=ZukiManga-private-signing-vault-v1.tar.gz
version="1.0.$ZUKIMANGA_BUILD_NUMBER"
tag="android-v$version"
asset="ZukiManga-$version.apk"
apk="build/android/$asset"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
fail() { echo "::error::$*" >&2; exit 1; }
releases="$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/releases?per_page=100")"
vault="$(jq -c --arg tag "$vault_tag" '.[][] | select(.tag_name == $tag)' <<< "$releases")"
if [[ -n "$vault" ]]; then
    jq -e --arg file "$vault_file" '.draft and any(.assets[]; .name == $file and .size > 0)' <<< "$vault" >/dev/null ||
        fail 'The signing vault must remain a private draft with its original key archive.'
    gh release download "$vault_tag" --pattern "$vault_file" --dir "$work"
    for file in keystore store-password key-alias key-password cert-sha256; do
        tar -xOzf "$work/$vault_file" "$file" > "$work/$file"
        test -s "$work/$file" || fail 'The original signing vault is incomplete. Restore it; do not create another key.'
    done
else
    configured=0
    for value in "${ANDROID_KEYSTORE_BASE64:-}" "${ANDROID_KEYSTORE_PASSWORD:-}" "${ANDROID_KEY_ALIAS:-}" "${ANDROID_KEY_PASSWORD:-}"; do
        if [[ -n "$value" ]]; then configured=$((configured + 1)); fi
    done
    if [[ "$configured" == 4 ]]; then
        printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode > "$work/keystore"
        printf '%s\n' "$ANDROID_KEYSTORE_PASSWORD" > "$work/store-password"
        printf '%s\n' "$ANDROID_KEY_ALIAS" > "$work/key-alias"
        printf '%s\n' "$ANDROID_KEY_PASSWORD" > "$work/key-password"
    elif [[ "$configured" != 0 ]]; then
        fail 'Configure all four Android signing secrets, or restore the original draft vault.'
    else
        jq -e '[.[][] | select(.draft == false and (.tag_name | test("^android-v")))] | length == 0' <<< "$releases" >/dev/null ||
            fail 'Published APKs already exist. Restore their signing key instead of generating a replacement.'
        openssl rand -hex 32 > "$work/store-password"
        cp "$work/store-password" "$work/key-password"
        printf '%s\n' zukimanga > "$work/key-alias"
        keytool -genkeypair -keystore "$work/keystore" -storetype PKCS12 -alias zukimanga \
            -storepass:file "$work/store-password" -keypass:file "$work/key-password" \
            -keyalg RSA -keysize 4096 -validity 10000 -dname 'CN=ZukiManga, OU=Android, O=ZukiMix' >/dev/null
    fi
    keytool -exportcert -keystore "$work/keystore" -alias "$(cat "$work/key-alias")" \
        -storepass:file "$work/store-password" | sha256sum | cut -d' ' -f1 > "$work/cert-sha256"
    candidate="$(cat "$work/cert-sha256")"
    prior="$(jq -r '.[][] | select(.draft == false and (.tag_name | test("^android-v"))) | .body // ""' <<< "$releases" |
        sed -n 's/^Signer SHA-256: //p' | sort -u)"
    [[ -z "$prior" || "$prior" == "$candidate" ]] || fail 'The supplied key differs from published APKs. Restore the original key.'
    if [[ -n "${ANDROID_SIGNING_CERT_SHA256:-}" && "$candidate" != "$ANDROID_SIGNING_CERT_SHA256" ]]; then
        fail 'The supplied key differs from ANDROID_SIGNING_CERT_SHA256.'
    fi
    tar -czf "$work/$vault_file" -C "$work" keystore store-password key-alias key-password cert-sha256
    printf '%s\n' 'PRIVATE SIGNING MATERIAL. Keep this release as a draft. Never publish or delete it.' \
        'This archive preserves the signing identity required for Android app updates.' > "$work/vault-notes.md"
    gh release create "$vault_tag" "$work/$vault_file" --draft --target "$GITHUB_SHA" \
        --title 'PRIVATE ZukiManga signing vault - DO NOT PUBLISH' --notes-file "$work/vault-notes.md"
fi
expected="$(cat "$work/cert-sha256")"
[[ "$expected" =~ ^[0-9a-f]{64}$ ]] || fail 'Invalid signing fingerprint in vault.'
actual="$(keytool -exportcert -keystore "$work/keystore" -alias "$(cat "$work/key-alias")" \
    -storepass:file "$work/store-password" | sha256sum | cut -d' ' -f1)"
[[ "$actual" == "$expected" ]] || fail 'The key does not match the stored signing fingerprint.'
if [[ -n "${ANDROID_SIGNING_CERT_SHA256:-}" && "$expected" != "$ANDROID_SIGNING_CERT_SHA256" ]]; then
    fail 'The signing key does not match ANDROID_SIGNING_CERT_SHA256.'
fi
previous="$(jq -r '.[][] | select(.draft == false and (.tag_name | test("^android-v"))) | .body // ""' <<< "$releases" |
    sed -n 's/^Signer SHA-256: //p' | sort -u)"
[[ -z "$previous" || "$previous" == "$expected" ]] || fail 'The key differs from published ZukiManga APKs.'
"$tools/zipalign" -P 16 -f 4 build/android/ZukiManga-unsigned.apk "$work/aligned.apk"
"$tools/apksigner" sign --ks "$work/keystore" --ks-key-alias "$(cat "$work/key-alias")" \
    --ks-pass "file:$work/store-password" --key-pass "file:$work/key-password" --out "$apk" "$work/aligned.apk"
actual="$("$tools/apksigner" verify --print-certs "$apk" | awk '/certificate SHA-256 digest:/ { print tolower($NF) }' | sort -u)"
[[ "$actual" == "$expected" ]] || fail 'APK signing verification failed.'
"$tools/zipalign" -c -P 16 4 "$apk"
(cd build/android && sha256sum "$asset" > "$asset.sha256")
printf '%s\n' "ZukiManga $version" '' 'Android package: com.zukito.zukimanga (Android 8 or newer).' \
    'Bundled UI and on-device manga requests. No ZukiManga server, ChatGPT, microG or account required.' \
    'Online sources require internet and remain subject to provider availability. Imported comics work offline.' '' \
    "Source: https://github.com/$GITHUB_REPOSITORY/tree/$GITHUB_SHA" "Commit: $GITHUB_SHA" \
    "Signer SHA-256: $expected" > "$work/notes.md"
existing="$(jq -c --arg tag "$tag" '.[][] | select(.tag_name == $tag)' <<< "$releases")"
if [[ -n "$existing" ]]; then
    jq -e --arg commit "Commit: $GITHUB_SHA" --arg cert "Signer SHA-256: $expected" \
        '(.body // "" | split("\n")) | index($commit) != null and index($cert) != null' <<< "$existing" >/dev/null ||
        fail 'This release number belongs to a different source commit or signing key.'
    if [[ "$(jq -r '.draft' <<< "$existing")" == true ]]; then
        gh release upload "$tag" "$apk" "$apk.sha256" --clobber
    fi
else
    gh release create "$tag" "$apk" "$apk.sha256" --draft --target "$GITHUB_SHA" \
        --title "ZukiManga $version" --notes-file "$work/notes.md"
fi
latest=--latest=false
if [[ "$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq .object.sha)" == "$GITHUB_SHA" ]]; then latest=--latest; fi
gh release edit "$tag" --draft=false "$latest"
gh release view "$tag" --json isDraft,assets,url | jq -er --arg asset "$asset" \
    'select(.isDraft == false and any(.assets[]; .name == $asset and .size > 0) and any(.assets[]; .name == ($asset + ".sha256") and .size > 0)) | .url'
