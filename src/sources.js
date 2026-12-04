import { createWebSources, webSources } from '../reader/web-sources.mjs';

export { webSources, bestReadingSource, automaticSources, sameEdition } from '../reader/web-sources.mjs';
export const extraSourcesEnabled = globalThis.ZukiMangaAndroid === true;
const nativeUrl = url => new URL('/native?url=' + encodeURIComponent(url), import.meta.url).href;
export const sourceReader = createWebSources({
  fetcher: (url, init) => fetch(extraSourcesEnabled ? nativeUrl(url) : url, init),
  resourceUrl: url => extraSourcesEnabled ? nativeUrl(url) : url,
});
export const isExtraSource = provider => Object.hasOwn(webSources, provider);
