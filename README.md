# ZukiManga

<img src="public/icons/icon-192.png" width="82" alt="ZukiManga ZUKI cube and open book logo">

[Open ZukiManga](https://zukito1411.github.io/ZukiManga/) · [Build and deployment](https://github.com/zukito1411/ZukiManga/actions/workflows/deploy-pages.yml)

ZukiManga is an Android manga reader with a browser version. The APK bundles the UI and fetches chapters on the device, without a hosted ZukiManga reader service or ChatGPT subscription. See [Android builds, signing and release retention](docs/android.md). Discover manga, manhwa, manhua, and public-domain comics. Save titles, resume reading, or import your own files.

## Reading and browsing

- Browse each format separately. Search across series and comics, change the sort order, and page through the results.
- Open English source-hosted chapters, available Internet Archive scans, and Pepper&Carrot episodes in the app. Hosted chapters are English only. The language selector and automatic fallback to other translations are removed.
- Import a CBZ or ZIP, or select multiple image files. On any catalog title, **Import chapters** adds the files to that title for offline reading. Multi-part, encrypted, and ZIP64 archives are unsupported.
- Read every chapter in continuous vertical scroll. Pages keep their natural proportions, progress follows the visible page, and saved positions resume in scroll mode. Pages start at fit width; reading-size buttons enlarge them up to 200%, with native pinch zoom also available. The last page links to the next listed chapter; numbering gaps are explicit and offer another-source lookup.
- Chapter lists fetch every available English source page before display. Chapters use numeric order, including decimal numbers and volume resets, and duplicate releases are merged across pages. Missing volume labels do not move later chapters ahead of earlier ones.
- Android defaults to combined English reading providers: MangaKatana for manga, manhwa and manhua, MangaPill for manga, and MangaDex. Exact editions are grouped with source choices. Missing chapters can be checked against other providers. Kitsu remains an optional title index. See [reading sources and coverage](docs/sources.md).
- Save a series to your library. Reading positions and preferences are kept on the current device.

## Sources

| Source | Used for |
| --- | --- |
| [Kitsu](https://kitsu.app/) | Live manga, manhwa, and manhua catalog, titles, covers, and descriptions |
| [MangaKatana](https://mangakatana.com/) | Android English manga, manhwa and manhua catalogs, complete source indexes and page manifests |
| [MangaPill](https://mangapill.com/) | Android English manga search, full chapter indexes and page images |
| [Weeb Central](https://weebcentral.com/) | Optional Android English reading source; source verification may block requests |
| [MangaDex](https://mangadex.org/) | Live title search, hosted chapters in English, and translator credits |
| [Internet Archive](https://archive.org/details/comics) | English comic listings marked public domain and available scans |
| [Pepper&Carrot](https://www.peppercarrot.com/) | English webcomic episodes by David Revoy and contributors, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Your files | Offline CBZ, ZIP, JPEG, PNG, WebP, GIF, and AVIF reading |

Kitsu provides metadata and uses matching MangaDex titles for in-app chapters. Some catalog entries have editions sold or hosted only by their publisher. Imported files stay on the current device. The app has no account, tracking, or ads. Remote services receive catalog and cover requests and apply their own terms.

## Install and use offline

On Android, open the site in Chrome and use **Install app** or **Add to Home screen** in the browser menu. The install command also appears in **About & sources** when the browser supplies an install prompt. Chrome and Edge on desktop offer installation in their address bar or menu.

After one successful online visit, the app shell and bundled catalog are available offline. Imported files remain readable offline. Hosted chapters, Internet Archive scans, cover images, and live search require a connection. Clearing site data also clears saved titles and imported files.

## Development

Requires Node.js 22 or newer. No packages are required.

    npm test
    npm run build
    npm run dev
    npm run chapters:audit -- chapter-audit.json

The local site defaults to http://localhost:5173/. Set BASE_PATH=/ZukiManga/ to test the GitHub project path and PORT to change the port.

Only the browser version requires a server-side reader service for MangaDex. The Android APK uses its native network adapter instead. GitHub Pages hosts the app; your own Cloudflare Worker or Node.js server hosts `reader/gateway.mjs`. No ChatGPT subscription is required for either. See [optional browser hosting](docs/hosting.md) for deployment and local development. The APK requires neither a reader URL nor hosting credentials.

Requests from scanlation groups to remove their own chapters can be handled by setting DEX_EXCLUDED_GROUPS or DEX_EXCLUDED_CHAPTERS on the Worker to comma-separated MangaDex IDs. The chapter reader shows MangaDex and available group credits.

Run npm run catalog:refresh to refresh the bundled Kitsu, MangaDex, Internet Archive, and Pepper&Carrot metadata before committing. The release build uses the checked-in snapshot, so a provider outage does not block deployment.

The chapter audit checks every bundled MangaDex title through the configured reader service and writes an optional JSON coverage report. It reports English availability, numbering gaps, and failed or truncated indexes. It does not establish that every published chapter exists, that every image is online, or that all titles on the internet are indexed. It is a manual network check and does not run in deployment CI.

For the optional browser version, deploy the reader separately and set the ZUKIMANGA_READER_URL repository variable before manually publishing GitHub Pages. The Android release workflow does not need that URL or any hosting account. The browser also enforces English on chapter lists and saved chapter links.

Every push to main builds and publishes a signed Android release APK, retaining the five newest published APK releases. The GitHub Pages workflow is manual and builds the optional browser version. Set **Settings → Pages → Build and deployment → Source** to **GitHub Actions** to enable deployment.

The icon extends the ZukiCalc cube with an open-book badge on a white-to-sky-blue gradient. See [branding provenance](docs/branding.md). The Discover illustration is original manga-inspired artwork generated for ZukiManga.
