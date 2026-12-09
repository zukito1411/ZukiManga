# Reading sources and coverage

The Android APK uses the project's direct-provider HTML adapters, following release 1.0.7. No extension APKs or native compatibility runtime are loaded. See [direct reader integration](extensions.md). No ZukiManga server, ChatGPT subscription or separately installed source app is needed. Internet and a reachable source are required for online chapters; imports remain readable offline.

## English sources

Android Discover, Browse and Search check MangaKatana, MangaPill for manga, direct MangaRead, then direct ManhuaPlus for manhua/manhwa. Discover and Browse use the first provider with usable English titles, even on short pages. Relevance searches prioritize exact titles and aliases and can use a backup provider for an exact match on the first page. Matching editions and aliases share one card, and pagination retains edition identities. Publication years and explicit edition variants must agree when known. New catalog titles require a continuous full index. Exact Relevance matches can show their index and check pages on open. Other titles also need a decoded opening image to appear. Existing saved titles can still open their available chapters when a later outage or gap appears. See [qualification, cache bounds and timing](extensions.md). Existing Kitsu bookmarks retain their metadata for direct-edition lookup. The static browser version still supports Kitsu metadata.

- **MangaKatana** supplies English manga, manhwa and manhua. Format-specific directory filters and title search are supported. The direct adapter reads title details, the full chapter table and page manifests from provider HTML. The app keeps listed chapters in numeric order, including decimals. Page manifests are cached briefly and can be refreshed after an image failure.
- **MangaPill** supplies English manga titles, full chapter indexes and image manifests. It can supply a usable catalog page or an exact search match after MangaKatana. If the selected manga lacks chapters or has numbering gaps, the app searches for an exact title/alias, format and available publication-year match. It loads the matching index and prefers the source with fewer reported gaps. MangaPill states that it has removed manhwa and covers manga.
- **MangaRead** is a direct backup for English manga, manhwa and manhua. Title formats and genres come from title metadata, and its full AJAX chapter index is required. The inline preview alone never qualifies a title. Catalogs, details, indexes and page manifests use the project’s own HTML adapters; no extension APK is loaded.
- **ManhuaPlus** is a later direct backup for English manhua/manhwa. Type and genre tags must be confirmed, and its full chapter list and opening material must pass the same checks. The site currently advertises `manhuaplus.top` as an alternate domain; only its fixed approved domains and documented image infrastructure are accepted. An implemented adapter is not a promise of site uptime or complete coverage.
- **Weeb Central** remains an optional direct adapter for existing source links. It has a separate full-chapter-list endpoint; the preview on its title page is never treated as the full list. Its site returned HTTP 403 browser-verification pages during the live audit. The adapter reports that failure and is excluded from automatic search/fallback. No extension package is loaded; live reading is not verified.
- **Kitsu** is a metadata index. A listed title is not proof of available English chapters. Exact-edition MangaKatana/MangaPill matching and format-compatible provider fallbacks can provide reading material when it exists.
- **Pepper&Carrot** and **Internet Archive public-domain scans** remain available alongside imported CBZ/ZIP/image chapters.

If a chapter image fails, the reader automatically searches the supported providers for the same edition and chapter number. Volume/season ambiguity is rejected. The entire chapter is reopened from the selected provider; page positions from different scans are not stitched. A nonconsecutive next entry is labeled **Next available chapter**.

Source choices keep their editions separate. The app does not combine chapter numbering or pages from unrelated sequels, color editions, formats or publication years. Numeric and decimal chapter sorting, season/volume resets and duplicate handling apply to each source's full index. Ambiguous title matches are excluded from automatic replacement.

A full source index means all listed chapter links were loaded. It does not establish that every published English chapter exists, that the source has the latest chapter, or that every remote image is online. Chapter counts are not assumed to be the final chapter number, because prologues, decimals and extras can change the count. An explicit source ending is used when available. The page manifest is checked when a chapter opens; missing image links or an unexpected source response are errors. Individual images can still disappear; the reader then checks another matching English edition automatically. Numbering gaps and known missing endings remain visible.

The app never turns source errors into claims of complete coverage. There is no reliable way to guarantee every title and every English chapter: translations may not exist, publishers may restrict editions, and third-party sites can change or remove material. Official English publisher links and imports remain available where applicable.

## Research and validation

Source formats were checked against the public sites and these maintained source implementations:

- [MangaKatana](https://mangakatana.com/) and [maintained source protocol reference](https://github.com/keiyoushi/extensions-source/blob/main/src/en/mangakatana/src/eu/kanade/tachiyomi/extension/en/mangakatana/MangaKatana.kt)
- [MangaPill](https://mangapill.com/) and [sample title](https://mangapill.com/manga/6037/gachiakuta)
- [MangaPill source protocol reference](https://github.com/keiyoushi/extensions-source/blob/main/src/en/mangapill/src/eu/kanade/tachiyomi/extension/en/mangapill/MangaPill.kt)
- [MangaRead maintained protocol](https://github.com/keiyoushi/extensions-source/blob/main/src/en/mangareadorg/src/eu/kanade/tachiyomi/extension/en/mangareadorg/MangaReadOrg.kt), [shared full-index protocol](https://github.com/keiyoushi/extensions-source/blob/main/lib-multisrc/madara/src/eu/kanade/tachiyomi/multisrc/madara/MadaraBase.kt)
- [ManhuaPlus maintained protocol](https://github.com/keiyoushi/extensions-source/blob/main/src/en/manhuaplus/src/eu/kanade/tachiyomi/extension/en/manhuaplus/ManhuaPlus.kt), [official alternate-domain notice](https://manhuaplus.com/)
- [Weeb Central](https://weebcentral.com/) and [source protocol reference](https://github.com/keiyoushi/extensions-source/blob/main/src/en/weebcentral/src/eu/kanade/tachiyomi/extension/en/weebcentral/WeebCentral.kt)

Current releases fetch source HTML through the fixed native HTTPS bridge and parse it with the project's adapters. Only fixed HTTPS source and image hosts are accepted, redirects are checked and normal TLS validation stays enabled. Source HTML is never inserted into the app document. Emulator UI checks use synthetic HTTP responses; the historical live audits below do not establish current source availability.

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

Run `npm run providers:audit -- provider-audit.json` for a manual live check of the three representative titles, full indexes and sampled first/middle/final chapter images. It uses the same direct adapters as the app, and reports failures rather than substituting fixture data. It does not run during release builds.

## App presentation

Catalog cards show format and year instead of provider labels. The app has no provider selector, named provider badges, website links in the chapter footer, or provider directory in About. Reading alternatives are chosen internally and preserve each chapter’s complete image list. Errors shown in the app do not expose native exception messages or remote host names. Original software license notices and required creator credits remain bundled. This presentation does not change the chapter origin or source availability.

The current priority catalogs, bounded material qualification, deduplication, coverage ranking, automatic chapter recovery, direct-provider coverage and validation limits are documented in [direct reader integration](extensions.md). Historical live audits above describe earlier adapters and do not prove that every current provider is reachable.
