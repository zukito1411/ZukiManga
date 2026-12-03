import { writeFile } from 'node:fs/promises';
import { archiveItem, archiveSearchUrl, httpsUrl, kitsuItem } from '../src/catalog.js';

const file = new URL('../public/data/catalog.json', import.meta.url);
const categories = { manga: ['ja'], manhwa: ['ko'], manhua: ['zh', 'zh-hk'] };

async function get(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'ZukiManga catalog index (github.com/zukito1411/ZukiManga)' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(response.status + ' from ' + new URL(url).hostname);
  return response.json();
}

function titleFrom(map) {
  return map?.en ?? Object.values(map ?? {})[0] ?? '';
}

function dexItem(entry, type) {
  const a = entry.attributes;
  const title = a.title?.en || a.altTitles?.find(row => row.en)?.en || titleFrom(a.title);
  if (!title) return null;
  const links = Object.entries({ 'Official English edition': a.links?.engtl, 'Original publisher': a.links?.raw })
    .map(([name, url]) => ({ name, url: httpsUrl(url) })).filter(link => link.url);
  return {
    key: 'dex:' + entry.id, id: entry.id, type, provider: 'dex', title,
    aliases: a.altTitles.slice(0, 12).flatMap(Object.values),
    description: (a.description.en ?? '').slice(0, 1400),
    year: String(a.year ?? ''), status: a.status, lastChapter: a.lastChapter ?? null,
    languages: a.availableTranslatedLanguages?.filter(code => code === 'en') ?? [],
    url: 'https://mangadex.org/title/' + entry.id, links,
  };
}

async function getDex() {
  const results = [];
  for (const [type, languages] of Object.entries(categories)) {
    const p = new URLSearchParams({ limit: 36, 'contentRating[]': 'safe', 'order[followedCount]': 'desc', 'availableTranslatedLanguage[]': 'en' });
    for (const language of languages) p.append('originalLanguage[]', language);
    const { data } = await get('https://api.mangadex.org/manga?' + p);
    results.push(...data.map(entry => dexItem(entry, type)).filter(Boolean));
  }
  return results;
}

async function getKitsu() {
  const results = [];
  for (const type of Object.keys(categories)) {
    const p = new URLSearchParams({
      'page[limit]': 20, 'filter[subtype]': type, 'sort': 'popularityRank',
    });
    const { data } = await get('https://kitsu.io/api/edge/manga?' + p);
    results.push(...data.map(kitsuItem).filter(Boolean));
  }
  return results;
}

const [kitsu, dex, { response }] = await Promise.all([
  getKitsu(), getDex(), get(archiveSearchUrl({ size: 32 })),
]);

const featured = ['americas-greatest-comics-1-fawcett-publications-1941', 'ComicsNovel01AnarchoDictatorOfDeath1947', 'mr-scarlet-and-pinky-1943_202509'];
const known = await Promise.all(featured.map(async id => (await get('https://archive.org/metadata/' + id)).metadata));
const archive = [...new Map([...known, ...response.docs].map(archiveItem).filter(Boolean).map(item => [item.key, item])).values()];
const snapshot = { kitsu, dex, archive };
for (const [provider, items] of Object.entries(snapshot)) {
  if (!items.length) throw new Error(provider + ' returned an empty catalog.');
}
await writeFile(file, JSON.stringify(snapshot) + '\n');
console.log('Catalog snapshot:', kitsu.length, 'Kitsu,', dex.length, 'MangaDex,', archive.length, 'Internet Archive');
