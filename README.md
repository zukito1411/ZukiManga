# ZukiManga

<img src="public/icons/icon-192.png" width="82" alt="ZukiManga ZUKI cube and open book logo">

[Open ZukiManga](https://zukito1411.github.io/ZukiManga/) · [Build and deployment](https://github.com/zukito1411/ZukiManga/actions/workflows/deploy-pages.yml)

ZukiManga is an installable reader and catalog for Android and desktop browsers. Discover manga, manhwa, manhua, and public-domain comics. Save titles, resume reading, or import your own files.

## Reading and browsing

- Browse each format separately. Search across series and comics, change the sort order, and page through the results.
- Read available Internet Archive scans and Pepper&Carrot episodes in the app. Choose paged or vertical scroll mode, switch between left-to-right and right-to-left controls, or jump to a page. In paged mode, use the arrow keys or swipe.
- Import a CBZ or ZIP, or select multiple image files. Imports are sorted by filename and saved in browser storage for offline reading. Multi-part, encrypted, and ZIP64 archives are unsupported.
- Save a series to your library. Reading positions and preferences are kept on the current device.

## Sources

| Source | Used for |
| --- | --- |
| [Kitsu](https://kitsu.app/) | Live manga, manhwa, and manhua catalog, titles, covers, and descriptions |
| [MangaDex](https://mangadex.org/) | A build-time title index and links to source reading pages and publisher editions |
| [Internet Archive](https://archive.org/details/comics) | Live comic listings marked public domain and available scans |
| [Pepper&Carrot](https://www.peppercarrot.com/) | English webcomic episodes by David Revoy and contributors, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Your files | Offline CBZ, ZIP, JPEG, PNG, WebP, GIF, and AVIF reading |

Kitsu provides metadata. MangaDex and publisher links open at the source. ZukiManga reads public Internet Archive scans, Pepper&Carrot episodes, and imported files directly. The app has no account, tracking, or ads. Remote services receive catalog and cover requests and apply their own terms. The app has no access to files you have not selected.

## Install and use offline

On Android, open the site in Chrome and use **Install app** or **Add to Home screen** in the browser menu. The install command also appears in **About & sources** when the browser supplies an install prompt. Chrome and Edge on desktop offer installation in their address bar or menu.

After one successful online visit, the app shell and bundled catalog are available offline. Imported files remain readable offline. Internet Archive scans, cover images, live search, and source reading links require a connection. Clearing site data also clears saved titles and imported files.

## Development

Requires Node.js 22 or newer. No packages are required.

    npm test
    npm run build
    npm run dev

The local site defaults to http://localhost:5173/. Set BASE_PATH=/ZukiManga/ to test the GitHub project path and PORT to change the port.

Run npm run catalog:refresh to refresh the bundled Kitsu, MangaDex, Internet Archive, and Pepper&Carrot metadata before committing. The release build uses the checked-in snapshot, so a provider outage does not block deployment.

Every push to main runs the tests, builds a versioned PWA cache, and deploys to GitHub Pages. Pull requests build without publishing. Set **Settings → Pages → Build and deployment → Source** to **GitHub Actions** to enable deployment.

The icon extends the ZukiCalc cube with an open-book badge. The Discover illustration is original manga-inspired artwork generated for ZukiManga.
