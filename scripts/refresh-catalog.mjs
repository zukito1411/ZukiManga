import { writeFile } from 'node:fs/promises';
import { archiveItem, archiveSearchUrl, kitsuItem } from '../src/catalog.js';

const file = new URL('../public/data/catalog.json', import.meta.url);
const categories = ['manga', 'manhwa', 'manhua'];

async function get(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'ZukiManga catalog index (github.com/zukito1411/ZukiManga)' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(response.status + ' from ' + new URL(url).hostname);
  return response.json();
}

async function getKitsu() {
  const results = [];
  for (const type of categories) {
    const p = new URLSearchParams({
      'page[limit]': 20, 'filter[subtype]': type, 'sort': 'popularityRank',
    });
    const { data } = await get('https://kitsu.io/api/edge/manga?' + p);
    results.push(...data.map(kitsuItem).filter(Boolean));
  }
  return results;
}

const [kitsu, { response }] = await Promise.all([
  getKitsu(), get(archiveSearchUrl({ size: 32 })),
]);

const featured = ['americas-greatest-comics-1-fawcett-publications-1941', 'ComicsNovel01AnarchoDictatorOfDeath1947', 'mr-scarlet-and-pinky-1943_202509'];
const known = await Promise.all(featured.map(async id => (await get('https://archive.org/metadata/' + id)).metadata));
const archive = [...new Map([...known, ...response.docs].map(archiveItem).filter(Boolean).map(item => [item.key, item])).values()];
const snapshot = { kitsu, archive };
for (const [provider, items] of Object.entries(snapshot)) {
  if (!items.length) throw new Error(provider + ' returned an empty catalog.');
}
await writeFile(file, JSON.stringify(snapshot) + '\n');
console.log('Catalog snapshot:', kitsu.length, 'Kitsu,', archive.length, 'Internet Archive');
