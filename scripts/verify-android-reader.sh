#!/usr/bin/env bash
set -euo pipefail
gradle -p android --no-daemon --max-workers=2 :app:assembleDebug :app:assembleDebugAndroidTest
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb install -r android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
trap 'adb logcat -d -s ZukiMangaExtensions:W AndroidRuntime:E' EXIT
failed=0
for test in ExtensionHostTest 'LiveReaderTest#mangaKatanaChapterLoads' 'LiveReaderTest#mangaPillChapterLoads' 'LiveReaderTest#mangaKatanaCatalogFormatsStaySeparate'; do
  log=$(mktemp)
  echo "Running $test"
  adb shell am instrument -w -e class "com.zukito.zukimanga.$test" com.zukito.zukimanga.test/androidx.test.runner.AndroidJUnitRunner | tee "$log"
  if ! grep -Fq 'OK (' "$log"; then failed=1; fi
  rm -f "$log"
done
exit "$failed"
