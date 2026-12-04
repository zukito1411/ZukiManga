# Official extension integration

Android bundles five unmodified official Keiyoushi APKs: MangaKatana 1.6.2, MangaPill 1.6.1, MangaHub 1.6.51, MangaRead.org 1.6.65 and optional Weeb Central 1.6.27. The first four participate automatically; MangaPill is manga-only. The other automatic providers support manga, manhwa and manhua, with format checked from title details. These extensions still retrieve content from their respective websites.

`android/extensions.lock.json` pins official release URLs, SHA-256 hashes, package versions, English source IDs and the official signer certificate. Preparation verifies downloads; `ExtensionHost` checks package identity, version, hash and certificate again before loading read-only private copies. Normal TLS and fixed source/CDN allowlists remain in effect. No account, microG, separate extension installation, hosted reader or HTTP listener is needed.

The host compatibility API uses real Mihon source API/network helpers from revision `824efae44a98910e7000b860d79bba7617068da3`. Software licenses and modification notices remain in `android/extension-api` and the bundled `public/licenses` directory. Provider names are absent from the normal product UI; legal and creator credits remain. The old JavaScript HTML parsers remain reference-test material and are not included in app assets.

## Qualified catalogs and recovery

Search results are provisional. `/extensions/availability` loads full source chapter indexes, obtains an opening chapter manifest, and validates actual image signatures. Empty, unsupported or inaccessible material is not published as a card. Image responses are checked again when opening a chapter and while streaming each page, including servers that return HTML or misleading MIME types.

The JavaScript catalog uses bounded parallel verification, incremental updates, short-lived verified caches, internal retries and provider backoff. A query has a fixed time budget; unresponsive requests cannot leave the catalog loading forever. Matching English editions produce one card. Coverage ranking considers missing numbers, the latest observed chapter and available chapter count across checked candidates. Complementary chapters can fill gaps, but season resets are not stitched across incompatible volume metadata. Each chapter's images come from one provider. Distinct years, formats and explicit edition variants remain separate.

Title details resolve verified candidates automatically. Chapter-request or page-image failures can select the same English chapter in another verified edition. Ambiguous season mappings are rejected, and page positions are not transferred between different scans. Bookmarks and saved progress retain their original keys. If no verified material remains, the app returns quietly to the catalog or a neutral empty state; it does not invent chapters or show technical provider errors.

## Verification limits

Both additional APK signatures are verified. The Android instrumentation check executes all five packages and exercises the new providers' search, details, chapter lists, page manifests and image probes against synthetic local HTTP fixtures. JavaScript tests cover verification filtering, duplicate grouping, coverage choice, bounded outages, automatic chapter fallback and old-bookmark recovery. These checks establish integration behavior, not universal live coverage. Live chapter requests from the development network fail normal certificate validation; no trust-all client or verification bypass is introduced. Real availability is therefore checked on the reading device before publication. No provider guarantees every published English title or every remote image.
