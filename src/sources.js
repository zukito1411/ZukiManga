import { webSources } from '../reader/source-contract.mjs';
import { createNativeSources } from './native-sources.js';

export { webSources, bestReadingSource, automaticSources, sameEdition } from '../reader/source-contract.mjs';
export const extraSourcesEnabled = globalThis.ZukiMangaAndroid === true;
export const sourceReader = createNativeSources();
export const isExtraSource = provider => Object.hasOwn(webSources, provider);
