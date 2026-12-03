#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
number="${1:-1}"
[[ "$number" =~ ^[1-9][0-9]*$ ]] || { echo 'Build number must be a positive integer.' >&2; exit 1; }
node scripts/android-assets.mjs
gradle -p android --no-daemon --max-workers=2 -PbuildNumber="$number" assembleRelease
mkdir -p build/android
cp android/app/build/outputs/apk/release/app-release-unsigned.apk build/android/ZukiManga-unsigned.apk
