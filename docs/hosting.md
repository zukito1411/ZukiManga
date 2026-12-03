# Optional browser hosting

The Android APK needs no ZukiManga server or hosting account. MangaKatana and
MangaPill are accessed directly through the APK's fixed HTTPS adapter.

The optional static website supports Kitsu title browsing, public-domain comics,
Pepper&Carrot episodes and imported CBZ/ZIP/image files. Its manga site adapters
require Android because browser cross-origin rules prevent arbitrary HTML fetches.
The former MangaDex gateway and its configuration have been removed.

## GitHub Pages

Run the manual **Publish optional ZukiManga website** workflow. Under repository
**Settings → Pages**, set the deployment source to **GitHub Actions**. No reader
URL or hosting credentials are needed.

## Local development

Requires Node.js 22 or newer:

```sh
npm run build
npm run dev
```

The site runs at `http://localhost:5173/`. Set `PORT` to change the port and
`BASE_PATH=/ZukiManga/` to test the GitHub project path. The generated `dist/`
folder can also be deployed to a static host. Online sources still require a
connection; imported files remain on the current device.
