# Reading sources and coverage

The Android APK reads sources directly through its native HTTPS adapter. It bundles the source parsers; it does not need a ZukiManga server, ChatGPT subscription, or hosting account. An internet connection and a reachable source are still required for online chapters. Imported comics remain available offline.

## English sources

- **MangaDex** supplies English chapter releases with translator credits. Every feed page is fetched before ordering and displaying the chapter index. Some titles have no hosted English release or have gaps.
- **MangaPill** supplies English manga titles, full chapter indexes and image manifests. Android search includes MangaPill. If the selected manga lacks chapters or has numbering gaps, the app searches for an exact title/alias, format and available publication-year match. It loads the matching index and prefers the source with fewer reported gaps. MangaPill states that it has removed manhwa; it cannot provide universal manga/manhwa/manhua coverage.
- **Weeb Central** is an optional source selected in the Catalog menu. It has a separate full-chapter-list endpoint; the preview on its title page is never treated as the full list. Its site returned HTTP 403 browser-verification pages during the live audit. The adapter reports that failure and is excluded from automatic search/fallback. Its parsing is fixture-tested; live reading is not verified.
- **Kitsu** is a metadata index. A listed title is not proof of available English chapters. Exact-edition MangaDex matching and the MangaPill fallback can provide reading material when it exists.
- **Pepper&Carrot** and **Internet Archive public-domain scans** remain available alongside imported CBZ/ZIP/image chapters.

Source choices keep their editions separate. The app does not combine chapter numbering or pages from unrelated sequels, color editions, formats or publication years. Numeric and decimal chapter sorting, season/volume resets and duplicate handling apply to each source's full index. Ambiguous title matches require choosing a source explicitly.

A full source index means all listed chapter links were loaded. It does not establish that every published English chapter exists, that the source has the latest chapter, or that every remote image is online. The page manifest is checked when a chapter opens; missing image links or an unexpected source response are errors. Individual images can still disappear and have a Retry action. Numbering gaps and known missing endings remain visible.

The app never turns source errors into claims of complete coverage. There is no reliable way to guarantee every title and every English chapter: translations may not exist, publishers may restrict editions, and third-party sites can change or remove material. Official English publisher links and imports remain available where applicable.

## Research and validation

Source formats were checked against the public sites and these maintained source implementations:

- [MangaPill](https://mangapill.com/) and [sample title](https://mangapill.com/manga/6037/gachiakuta)
- [MangaPill source protocol reference](https://github.com/keiyoushi/extensions-source/blob/main/src/en/mangapill/src/eu/kanade/tachiyomi/extension/en/mangapill/MangaPill.kt)
- [Weeb Central](https://weebcentral.com/) and [source protocol reference](https://github.com/keiyoushi/extensions-source/blob/main/src/en/weebcentral/src/eu/kanade/tachiyomi/extension/en/weebcentral/WeebCentral.kt)

The JavaScript adapters are implemented in this repository. No third-party extension APK is downloaded or executed. Scraped scripts and HTML are never inserted into the application document. Only fixed HTTPS source and image hosts are accepted by Android, redirects are checked, and TLS validation stays enabled. Requests are cached and source HTML requests are spaced at least two seconds apart per host.

The 2026-12-03 public-source audit loaded a MangaPill sample with 181 chapter entries (including decimals) and a first chapter manifest with 71 image links. This is sample evidence, not an audit of every title or every page image. Local source networking has a certificate trust problem; Android live source access depends on a network/device that trusts the source's TLS certificate.

The static browser build keeps its existing optional MangaDex gateway and public-domain/import readers. These added site adapters are enabled only inside Android because ordinary websites cannot fetch arbitrary source HTML across origins. They do not reintroduce a hosted reader requirement into the APK.
