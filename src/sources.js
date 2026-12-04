import { createReadingCache } from './reading-cache.js';
import { createWebSources, webSources } from '../reader/web-sources.mjs';

export { webSources, bestReadingSource, automaticSources, sameEdition } from '../reader/web-sources.mjs';
export const extraSourcesEnabled = globalThis.ZukiMangaAndroid === true;
const nativeUrl = (url, init) => new URL('/native?url=' + encodeURIComponent(url) + (init?.method === 'POST' ? '&chapters=1' : '') + (init?.headers?.Range ? '&probe=1' : ''), import.meta.url).href;
export const sourceReader = createWebSources({
  cache: createReadingCache(),
  imageProbe: (url, { deadline }) => new Promise((resolve, reject) => {
    const image = new Image();
    const finish = error => { clearTimeout(timer); image.onload = image.onerror = null; if (error) image.src = ''; error ? reject(error) : resolve(); };
    const timer = setTimeout(() => finish(Error('Opening image unavailable.')), Math.max(1, Math.min(4000, deadline - Date.now())));
    image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0 ? null : Error('Opening image unavailable.'));
    image.onerror = () => finish(Error('Opening image unavailable.'));
    image.src = url;
  }),
  fetcher: (url, init) => fetch(extraSourcesEnabled ? nativeUrl(url, init) : url, extraSourcesEnabled ? { signal: init?.signal } : init),
  resourceUrl: url => extraSourcesEnabled ? nativeUrl(url) : url,
});
export const isExtraSource = provider => Object.hasOwn(webSources, provider);
