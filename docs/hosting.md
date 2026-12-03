# Optional browser reader hosting

The Android APK does not need a hosted ZukiManga server. Its UI and source adapters
are bundled, and Android makes manga requests on the device. See [Android setup](android.md).

The instructions below apply only if you also want MangaDex chapters in the
browser version on GitHub Pages. Imported files and the independent comic sources
do not require this gateway.

GitHub Pages cannot run a Node.js server. You can deploy `reader/gateway.mjs` to
your own Cloudflare account with `npx wrangler@4 deploy`, or run
`scripts/reader-server.mjs` on your own Node.js 22+ server. Neither requires ChatGPT.
For a server behind an HTTPS reverse proxy, set `READER_PUBLIC_URL` to its public
HTTPS origin. `READER_HOST` defaults to `127.0.0.1` and `READER_PORT` to `5174`.

Set the GitHub Actions repository variable `ZUKIMANGA_READER_URL` to the live
origin, without `/api` or another path, then manually run **Publish optional
ZukiManga website**. There is no ChatGPT Site fallback. Without a reader URL,
the browser build supports the catalog, independent comic sources and imports.

To check a configured service, run:

```sh
ZUKIMANGA_READER_URL=https://reader.example.org npm run reader:check
```

For local browser development:

```sh
npm run reader:start
# In another terminal:
ZUKIMANGA_READER_URL=http://localhost:5174 npm run build
npm run dev
```

Both reader adapters allow `https://zukito1411.github.io` by default. Add frontend
origins using `READER_ORIGINS`. Set `DEX_EXCLUDED_GROUPS` or
`DEX_EXCLUDED_CHAPTERS` to comma-separated MangaDex IDs for removal requests.
Provider availability and hosting usage limits still apply.

References: [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages),
[Cloudflare Workers](https://developers.cloudflare.com/workers/),
[Render Node web services](https://render.com/docs/web-services).
