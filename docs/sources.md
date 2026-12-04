# Reading sources and coverage

The Android APK executes five unmodified official Keiyoushi extension APKs through its native compatibility engine. The extensions still fetch their respective websites; the repository is software, not a separate manga catalog. No ZukiManga server, ChatGPT subscription or separately installed extension app is needed. See [package verification and compatibility](extensions.md). An internet connection and a reachable source are required for online chapters. Imports remain readable offline.

## English sources

Android Discover, Browse and Search automatically aggregate the supported English reading catalogs. Only sources that support the selected format are queried automatically. MangaHub and MangaRead.org join MangaKatana and MangaPill as automatic providers; Weeb Central stays optional. Exact title/alias and format matches are grouped, with one card for each matching edition and provider backups retained internally. Publication years must agree when both sources provide them. Android Discover, Browse and Search do not replace unavailable reading results with Kitsu metadata. Failed requests are handled internally with time limits, retries and backoff. Only titles with verified chapter/image material appear, and exhausted requests finish in a neutral empty state without provider errors or Retry controls. Existing Kitsu bookmarks still retain their titles and can look for a matching English edition. Kitsu metadata remains available in the static browser version.

- **MangaKatana** supplies English manga, manhwa and manhua. Format-specific directory filters and title search are supported. The official extension supplies the title details, full chapter table and page manifests. The app keeps listed chapters in numeric order, including decimals. Page manifests are cached briefly and can be refreshed after an image failure.
- **MangaPill** supplies English manga titles, full chapter indexes and image manifests. Android search includes MangaPill. If the selected manga lacks chapters or has numbering gaps, the app searches for an exact title/alias, format and available publication-year match. It loads the matching index and prefers the source with fewer reported gaps. MangaPill states that it has removed manhwa; it cannot provide universal manga/manhwa/manhua coverage.
- **Weeb Central** is an optional source selected in the Catalog menu. It has a separate full-chapter-list endpoint; the preview on its title page is never treated as the full list. Its site returned HTTP 403 browser-verification pages during the live audit. The adapter reports that failure and is excluded from automatic search/fallback. The official package is loaded in the emulator compatibility check; live reading is not verified.
- **Kitsu** is a metadata index. A listed title is not proof of available English chapters. Exact-edition MangaKatana/MangaPill matching and format-compatible provider fallbacks can provide reading material when it exists.
- **Pepper&Carrot** and **Internet Archive public-domain scans** remain available alongside imported CBZ/ZIP/image chapters.

If a chapter image fails, the reader automatically searches the supported providers for the same edition and chapter number. Volume/season ambiguity is rejected. The entire chapter is reopened from the selected provider; page positions from different scans are not stitched. A nonconsecutive next entry is labeled **Next listed** and offers a search for the first missing chapter.

Source choices keep their editions separate. The app does not combine chapter numbering or pages from unrelated sequels, color editions, formats or publication years. Numeric and decimal chapter sorting, season/volume resets and duplicate handling apply to each source's full index. Ambiguous title matches require choosing a source explicitly.

A full source index means all listed chapter links were loaded. It does not establish that every published English chapter exists, that the source has the latest chapter, or that every remote image is online. Chapter counts are not assumed to be the final chapter number, because prologues, decimals and extras can change the count. An explicit source ending is used when available. The page manifest is checked when a chapter opens; missing image links or an unexpected source response are errors. Individual images can still disappear; the reader then checks another matching English edition automatically. Numbering gaps and known missing endings remain visible.

The app never turns source errors into claims of complete coverage. There is no reliable way to guarantee every title and every English chapter: translations may not exist, publishers may restrict editions, and third-party sites can change or remove material. Official English publisher links and imports remain available where applicable.

## Research and validation

Source formats were checked against the public sites and these maintained source implementations:

- [MangaKatana](https://mangakatana.com/) and [maintained source protocol reference](https://github.com/keiyoushi/extensions-source/blob/main/src/en/mangakatana/src/eu/kanade/tachiyomi/extension/en/mangakatana/MangaKatana.kt)
- [MangaPill](https://mangapill.com/) and [sample title](https://mangapill.com/manga/6037/gachiakuta)
- [MangaPill source protocol reference](https://github.com/keiyoushi/extensions-source/blob/main/src/en/mangapill/src/eu/kanade/tachiyomi/extension/en/mangapill/MangaPill.kt)
- [Weeb Central](https://weebcentral.com/) and [source protocol reference](https://github.com/keiyoushi/extensions-source/blob/main/src/en/weebcentral/src/eu/kanade/tachiyomi/extension/en/weebcentral/WeebCentral.kt)

The Android product now executes the pinned official extension packages, rather than the old JavaScript HTML parsers. The host checks APK hashes, package identity, version and the official signer certificate before loading read-only private copies. Only fixed HTTPS source and image hosts are accepted; redirects are checked and normal TLS validation stays enabled. Extension HTML is never inserted into the app document. The emulator test executes all five official packages and verifies search, details, chapters, page manifests and material probes against small local HTTP fixtures. It does not establish live source availability. The historical live audits below tested the previous adapters.

Descriptions pass through shared text normalization: named and numeric HTML entities are decoded, markup and hidden script/style content are removed, and paragraph breaks remain readable. The title-details display also normalizes older saved descriptions. App text stays escaped when rendered. A [2026-12-03 metadata audit](https://github.com/zukito1411/ZukiManga/actions/runs/47061729380) found tags or encoded characters in 9 of 12 sampled MangaPill descriptions; three sampled MangaKatana descriptions were clean. The [repeat audit with normalization](https://github.com/zukito1411/ZukiManga/actions/runs/47062340280) found no remaining tags or encoded characters in the same 15 descriptions. This is a sample, not a catalog-wide guarantee.

The 2026-12-03 public-source audit loaded these full MangaKatana indexes:

| Format | Title | Chapter entries | Source ending | Numbering gaps |
| --- | --- | ---: | ---: | --- |
| Manga | Naruto | 700 | 700 | None |
| Manhwa | Solo Leveling | 202, including prologue/extra | 200 | None |
| Manhua | Martial Peak | 3847, including extra | 3846 | None |

The first, middle and final chapter manifests for each sample loaded completely. Nine sampled image requests returned actual JPEG bytes. This checks representative material; it does not verify every image in these catalogs or every internet title. The earlier MangaPill sample had 181 chapter entries and 71 first-chapter image links.

Comix and Atsumaru's maintained adapters were researched, but their catalog/API endpoints returned HTTP 403 verification pages in the live audit. They were not added as working automatic providers. Weeb Central stays optional for the same reason. No third-party hosted scraper/proxy was introduced.

Local source networking has a certificate trust problem. Live audits ran on GitHub's network with normal TLS validation. Android reading still needs a network/device that trusts the source certificate; no trust-all client or bundled unknown certificate was added.

## Reading size

The reader always scrolls vertically, starts at fit width and keeps each image's natural proportions. The **+**, **−** and percentage/reset controls select 100–200% reading width. Magnification stays inside a horizontally pannable viewport, so it does not shrink the whole app to fit oversized images. The setting and current page are retained. Native Android pinch zoom is also enabled, without overlay zoom buttons.

The static browser build supports Kitsu metadata, public-domain comics, Pepper&Carrot and imports. Site adapters are enabled only inside Android because ordinary websites cannot fetch arbitrary source HTML across origins. No hosted reader is required by the APK.

MangaDex is removed from the source list, bundled catalog, automatic search, chapter fallback and Android allowlist. Existing saved titles, progress and imports are retained. Old chapter links lead to the saved title and look for an exact English edition on current providers; scans and page positions are never merged across providers.

Run `npm run providers:audit -- provider-audit.json` for a manual live check of the three representative titles, full indexes and sampled first/middle/final chapter images. It uses the legacy reference parsers and direct source requests, and reports failures rather than substituting fixture data. It is not a native extension engine audit. It does not run during release builds.

## App presentation

Catalog cards show format and year instead of provider labels. The app has no provider selector, named provider badges, website links in the chapter footer, or provider directory in About. Reading alternatives are chosen internally and preserve each chapter’s complete image list. Errors shown in the app do not expose native exception messages or remote host names. Original software license notices and required creator credits remain bundled. This presentation does not change the chapter origin or source availability.

The current metadata-first catalogs, lazy chapter checks, deduplication, coverage ranking, automatic chapter recovery, additional English providers and validation limits are documented in [extension integration](extensions.md). Historical live audits above describe earlier adapters and do not prove that every current provider is reachable.
