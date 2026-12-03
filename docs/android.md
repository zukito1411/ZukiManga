# ZukiManga Android releases

The APK bundles the UI, catalog snapshot, native source API and three pinned official Keiyoushi extension APKs. See [extension integration](extensions.md). MangaKatana and
MangaPill requests use a fixed in-process WebView HTTPS handler. Chapter images stream through the same native handler. No HTTP listener,
remote ZukiManga gateway, ChatGPT account, microG, Render or Cloudflare is needed.
Internet and the manga providers are still required for online reading. This does
not add missing chapters to a provider or guarantee every title is available.
Imported CBZ, ZIP and image files remain on the device and can be read offline.

The Android package is `com.zukito.zukimanga`, with Android 8.0 or newer required.
External links open in the browser. The app enables neither cleartext requests nor
unrestricted file access. Native source requests allow only the configured reading sites
and their image hosts, checking redirect destinations as well. Reading progress and
imports use the APK's WebView storage; existing browser data is a separate store.

## Build

Use Node.js 22+, JDK 21, Gradle 8.14.3, Android SDK platform android-37.0 and build tools
35.0.0. AGP is pinned to 8.13.0 and Kotlin to 2.4.21. The target SDK remains 35; compile SDK 37.0 is required by the current network dependency. No npm dependencies are required. The asset step downloads and checksum-verifies the pinned official extension packages; Gradle downloads the host libraries.

```sh
npm run android:assets
gradle -p android --no-daemon -PbuildNumber=1 assembleRelease
```

Or run `bash scripts/build-android.sh 1` with `ANDROID_HOME` set. The output is
`build/android/ZukiManga-unsigned.apk`; this is a release build and must be signed
before installing. Do not edit `dist/`: it is generated for the optional website
and is not the APK's source. Android assets are generated under `build/`.

## Automatic signed releases

Every push to `main` runs `.github/workflows/android-release.yml`. It checks the
reader, builds a release APK, signs and verifies it, then publishes an APK and its
SHA-256 checksum as `android-v1.0.<run number>`. A manual run is also available.
The increasing workflow run number becomes Android's `versionCode`. Re-running
the same run uses the same version. Older builds are cancelled when a new push
starts, and an old commit is not marked as the latest release.

Signing follows ZukiMix's private draft vault strategy, using a dedicated
ZukiManga identity rather than the ZukiMix app's certificate:

- On the first release, the workflow generates a release key and uploads it to
  **a private draft release**, `zukimanga-private-signing-vault-v1`, before
  publishing an APK. Subsequent runs restore that key. Never publish or delete
  that draft. Keep a private offline backup of its asset.
- Alternatively, provide all four repository secrets:
  `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and
  `ANDROID_KEY_PASSWORD`. These seed the same draft vault if it does not exist.
- APK certificate fingerprints are verified against the vault and earlier
  published APKs. You can also pin `ANDROID_SIGNING_CERT_SHA256` as a repository
  variable. If previous APKs exist and no original key is available, the workflow
  fails rather than silently breaking upgrade compatibility.
- Signing material stays out of source, APK assets, logs and public releases.
  Repository administrators must keep the signing vault as a draft.

After a new APK is published successfully, the workflow keeps **five published
Android releases**, deleting older Android releases and their version tags. The
private signing draft and unrelated releases are excluded. A failed build or
publication does not prune anything. No monthly hosted reader service is involved.

The optional GitHub Pages site supports metadata browsing, public-domain comics,
Pepper&Carrot and imports. MangaKatana and MangaPill chapters require the APK.
MangaDex and its optional hosted gateway have been removed.
