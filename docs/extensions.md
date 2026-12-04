# Direct-provider reader

The reader has returned to the direct-provider approach used by release 1.0.7 (commit `ead4cb4`). The Android APK no longer includes extension APKs, dynamic code loading, the compatibility module, Kotlin or their network dependencies. The release signing identity and app ID are unchanged.

`src/sources.js` routes the project's `reader/web-sources.mjs` adapters through the fixed `/native?url=` HTTPS bridge in `MainActivity`. MangaKatana supplies manga, manhwa and manhua; MangaPill is manga-only. Weeb Central remains optional and excluded from automatic fallback. The websites and an internet connection are still needed. There is no hosted reader server or ChatGPT dependency.

Discover, Browse and Search fetch provider listing HTML without checking individual titles or chapter images. Matching editions share a card. Category filters use the provider's directory filters or explicit card tags. Genre tags and supported directory filters narrow listings without per-title network checks. A listing does not establish that its chapters are currently available.

Opening a title fetches its HTML once and uses the same response for metadata and the full English chapter list. Images load when reading. Successful indexes and requests are cached briefly; failures, invalid manifests and empty indexes do not remain cached until app restart. Requests are bounded, with at most two active per host and short spacing between requests.

Available chapters appear immediately. Gaps prompt an internal search for matching backup material; they no longer block the whole title or redirect to Browse. If matching complete material cannot be found, available English chapters remain readable in numeric order without claiming completeness. Distinct formats, years and explicit edition variants stay separate. Each chapter's images come from one provider.

Failed image links refresh internally, then try a compatible edition. Exhausted recovery keeps already loaded pages and reading position. Reconnection resumes recovery. If no index is available, the title remains open with a neutral availability message. Bookmarks keep their original keys; removed extension-only editions retain their saved metadata and progress for direct-edition recovery.

Normal TLS validation and fixed source/CDN allowlists remain enabled, including redirect checks. Remote HTML/scripts are parsed as data and never inserted or executed in the app. Software notices and creator credits remain available.

The focused Android WebView test uses synthetic HTTP responses to exercise title loading, transient failure recovery, chapter ordering, next/back navigation, image failure, reconnect and saved progress. It does not prove live provider reachability. Live requests on this development network have certificate/connection failures; no trust-all workaround is included. No provider can guarantee every published English chapter or every remote image.
