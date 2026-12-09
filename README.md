# ZukiManga

<img src="public/icons/icon-192.png" width="82" alt="ZukiManga ZUKI cube and open book logo">

[Open ZukiManga](https://zukito1411.github.io/ZukiManga/) · [Build and deployment](https://github.com/zukito1411/ZukiManga/actions/workflows/deploy-pages.yml)

ZukiManga is an Android manga reader with a browser version. The APK bundles the UI and fetches chapters on the device, without a hosted ZukiManga reader service or ChatGPT subscription. See [Android builds, signing and release retention](docs/android.md). Discover manga, manhwa, manhua, and public-domain comics. Save titles, resume reading, or import your own files.

## Reading and browsing

- Browse each format separately. Android genre filters include Action, Adventure, Slice of Life and other common genres in Discover, Browse and Search. The selection stays active across results pages and category changes.
- Open English source-hosted chapters, available Internet Archive scans, and Pepper&Carrot episodes in the app. Hosted chapters are English only. The language selector and automatic fallback to other translations are removed.
- Import a CBZ or ZIP, or select multiple image files. On any catalog title, **Import chapters** adds the files to that title for offline reading. Multi-part, encrypted, and ZIP64 archives are unsupported.
- Read every chapter in continuous vertical scroll. Pages keep their natural proportions, progress follows the visible page, and saved positions resume in scroll mode. Pages start at fit width; reading-size buttons enlarge them up to 200%, with native pinch zoom also available. The last page links to the next listed chapter; numbering gaps are explicit and offer another-source lookup.
- Chapter lists fetch every available English source page before display. Chapters use numeric order, including decimal numbers and volume resets, and duplicate releases are merged across pages. Missing volume labels do not move later chapters ahead of earlier ones.
- Android tries MangaKatana first, MangaPill second for manga, then direct MangaRead and ManhuaPlus backups. A page uses the first provider with usable results; healthy primary pages are never filled with duplicate backup results. New titles need a continuous English index from chapter 1 through that source's latest listed chapter and a successfully decoded opening image. Bounded checks publish each usable card as it finishes. Discover loads lower shelves as they approach the viewport and can show previously verified Browse results immediately. Verified shelves load directly from cache for 15 minutes, with up to one day of stale retention during outages. A bounded native image cache reuses completed cover and reading images. See [reading sources and coverage](docs/sources.md).
- Save a series to your library. Reading positions and preferences are kept on the current device.

## Sources

| Source | Used for |
| --- | --- |
| [Kitsu](https://kitsu.app/) | Static browser metadata and existing saved metadata; not the Android reading catalog |
| [MangaKatana](https://mangakatana.com/) | Android English manga, manhwa and manhua catalogs, complete source indexes and page manifests |
| [MangaPill](https://mangapill.com/) | Android English manga search, full chapter indexes and page images |
| [MangaRead.org](https://www.mangaread.org/) | Direct backup for English manga, manhwa and manhua |
| [ManhuaPlus](https://manhuaplus.com/) | Later direct backup for English manhua and manhwa |
| [Weeb Central](https://weebcentral.com/) | Optional Android English reading source; source verification may block requests |
| [Internet Archive](https://archive.org/details/comics) | English comic listings marked public domain and available scans |
| [Pepper&Carrot](https://www.peppercarrot.com/) | English webcomic episodes by David Revoy and contributors, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Your files | Offline CBZ, ZIP, JPEG, PNG, WebP, GIF, and AVIF reading |

The browser uses Kitsu metadata. Android uses verified direct-provider reading catalogs and matching editions for chapter recovery. Some catalog entries have editions sold or hosted only by their publisher. Imported files stay on the current device. The app has no account, tracking, or ads. Remote services receive catalog and cover requests and apply their own terms.

## Install and use offline

On Android, open the site in Chrome and use **Install app** or **Add to Home screen** in the browser menu. The install command also appears in **About & sources** when the browser supplies an install prompt. Chrome and Edge on desktop offer installation in their address bar or menu.

After one successful online visit, the app shell and bundled catalog are available offline. Imported files remain readable offline. Hosted chapters, Internet Archive scans, cover images, and live search require a connection. Clearing site data also clears saved titles and imported files.

## Development

Requires Node.js 22 or newer. No packages are required.

    npm test
    npm run build
    npm run dev
    npm run providers:audit -- provider-audit.json

The local site defaults to http://localhost:5173/. Set BASE_PATH=/ZukiManga/ to test the GitHub project path and PORT to change the port.

The Android APK uses the direct-provider adapters from the 1.0.7 approach, with on-device HTTPS requests. Primary title metadata and full chapter indexes share one HTML request. Exact Relevance matches can appear after the index loads, with page checks when a chapter opens. Other new catalog titles also check an opening chapter and image. See [direct reader integration](docs/extensions.md). No reader URL, ChatGPT subscription or hosting credentials are required. The static browser version supports Kitsu title browsing, public-domain comics, Pepper&Carrot and imports. Site chapter adapters require Android. See [optional browser hosting](docs/hosting.md).

MangaDex has been removed from search, discovery, chapter reading and native network access. Saved titles and previous progress remain on the device. Old chapter bookmarks open the title's current reading options, and associated imported chapters keep their original library keys. Page positions are not transferred between different scans.

Run `npm run catalog:refresh` to refresh the bundled Kitsu, Internet Archive and Pepper&Carrot metadata before committing. The release build uses the checked-in snapshot, so a provider outage does not block deployment.

The manual provider audit uses the same direct JavaScript parsers bundled in the current APK. It checks representative manga, manhwa and manhua indexes and sampled chapter images. It reports English source availability, numbering gaps and failed requests. It cannot establish that every published chapter or every image is online. It is a manual network check and does not run in deployment CI.

Every push to main builds and publishes a signed Android release APK, retaining the five newest published APK releases. The GitHub Pages workflow is manual and builds the optional browser version. Set **Settings → Pages → Build and deployment → Source** to **GitHub Actions** to enable deployment.

The icon extends the ZukiCalc cube with an open-book badge on a white-to-sky-blue gradient. See [branding provenance](docs/branding.md). The Discover illustration is original manga-inspired artwork generated for ZukiManga.
