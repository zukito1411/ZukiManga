# ZukiManga

<img src="public/icons/icon-192.png" width="82" alt="ZukiManga ZUKI cube and open book logo">

[Open ZukiManga](https://zukito1411.github.io/ZukiManga/) · [Build and deployment](https://github.com/zukito1411/ZukiManga/actions/workflows/deploy-pages.yml)

ZukiManga is an installable reader and catalog for Android and desktop browsers. Discover manga, manhwa, manhua, and public-domain comics. Save titles, resume reading, or import your own files.

## Reading and browsing

- Browse each format separately. Search across series and comics, change the sort order, and page through the results.
- Open MangaDex-hosted chapters, available Internet Archive scans, and Pepper&Carrot episodes in the app. MangaDex shows English first when it has hosted chapters and offers a language selector for other editions.
- Import a CBZ or ZIP, or select multiple image files. On any catalog title, **Import chapters** adds the files to that title for offline reading. Multi-part, encrypted, and ZIP64 archives are unsupported.
- Choose paged or vertical scroll mode, switch between left-to-right and right-to-left controls, or jump to a page. In paged mode, use the arrow keys or swipe.
- Save a series to your library. Reading positions and preferences are kept on the current device.

## Sources

| Source | Used for |
| --- | --- |
| [Kitsu](https://kitsu.app/) | Live manga, manhwa, and manhua catalog, titles, covers, and descriptions |
| [MangaDex](https://mangadex.org/) | Live title search, hosted chapters in available languages, and translator credits |
| [Internet Archive](https://archive.org/details/comics) | Live comic listings marked public domain and available scans |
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

The local site defaults to http://localhost:5173/. Set BASE_PATH=/ZukiManga/ to test the GitHub project path and PORT to change the port.

The MangaDex API requires a server-side reader service for third-party web apps. The Worker entrypoint is reader/gateway.mjs. GitHub Pages reads its public URL from public/data/reader-config.json. For local development, run node scripts/reader-server.mjs and build with ZUKIMANGA_READER_URL=http://localhost:5174. Run the app on localhost:5173 to use the default local origin.

Requests from scanlation groups to remove their own chapters can be handled by setting DEX_EXCLUDED_GROUPS or DEX_EXCLUDED_CHAPTERS on the Worker to comma-separated MangaDex IDs. The chapter reader shows MangaDex and available group credits.

Run npm run catalog:refresh to refresh the bundled Kitsu, MangaDex, Internet Archive, and Pepper&Carrot metadata before committing. The release build uses the checked-in snapshot, so a provider outage does not block deployment.

Every push to main runs the tests, builds a versioned PWA cache, and deploys to GitHub Pages. Pull requests build without publishing. Set **Settings → Pages → Build and deployment → Source** to **GitHub Actions** to enable deployment.

The icon extends the ZukiCalc cube with an open-book badge. The Discover illustration is original manga-inspired artwork generated for ZukiManga.
