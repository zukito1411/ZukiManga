import assert from 'node:assert/strict';
import test from 'node:test';
import { createWebSources, parseSourceSearch, parseSourceSeries, parseSourceChapters, parseSourcePages, sourcePath } from '../reader/web-sources.mjs';
import { automaticSources } from '../reader/source-contract.mjs';
const item = { id: 'example.42', key: 'katana:example.42', provider: 'katana', type: 'manga', title: 'Example', language: 'en' };
const image = 'https://i1.mangakatana.com/example/1.png';
const manifest = `<div data-pages="1"></div><script>var pages=['${image}']; el.attr('data-src',pages);</script>`;
const png = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0,0,0,0,0]);
const html = (numbers, genres = 'Manga') => `<div class="info"><h1 class="heading">Example</h1><div class="genres"><a>${genres}</a><a>Action</a></div></div><div class="chapters">${numbers.map(n=>`<a href="/manga/example.42/c${n}">Chapter ${n}</a>`).join('')}</div>`;
function cache(clock) { const values = new Map(); return { get: async key => { const v = values.get(key); return v?.until > clock() ? v.value : null; }, set: async (key,value,ttl) => values.set(key,{value,until:clock()+ttl}), remove: async key => values.delete(key) }; }
test('complete-index proof probes one opening image, reuses its manifest, and survives a new reader instance', async () => {
 let clock = Date.now(); const persisted = cache(() => clock), requests = [];
 const fetcher = async (value, init) => {
  requests.push([value, init]);
  return new Response(value === image ? png : value.endsWith('/c1') ? manifest : html([1,2,3,4]));
 };
 const make = () => createWebSources({ cache: persisted, fetcher, interval: 0, now: () => clock });
 const reader = make(), result = await reader.qualify(item);
 assert.equal(result.series.chapterCoverage.complete, true); assert.equal(result.series.readability.openingPage, true);
 assert.equal(requests.length, 3); assert.equal(requests[2][1].headers.Range, 'bytes=0-63');
 await reader.chapter(result.chapters[0].key); assert.equal(requests.length, 3);
 const restarted = make(); await restarted.qualify(item); await restarted.chapter(result.chapters[0].key); assert.equal(requests.length, 3);
 clock += 16 * 60 * 1000; await make().qualify(item); assert.equal(requests.length, 6);
});
test('latest-only, missing middle chapters and incomplete split releases never qualify for catalogs', async () => {
 for (const numbers of [[99,100], [1,3], [1,2.1,2.3,3]]) {
  let count = 0;
  const reader = createWebSources({ interval: 0, fetcher: async () => { count++; return new Response(html(numbers)); } });
  assert.equal(await reader.qualify(item), null); assert.equal(count, 1);
  assert.equal((await reader.chapters(item)).length, numbers.length, 'Existing saved titles remain readable');
 }
});
test('HTML masquerading as an image fails proof, but a repaired image works without app restart', async () => {
 let fixed = false;
 const reader = createWebSources({ interval: 0, fetcher: async value => new Response(value === image ? fixed ? png : '<html>Unavailable</html>' : value.endsWith('/c1') ? manifest : html([1,2])) });
 assert.equal(await reader.qualify(item), null); fixed = true;
 assert.equal((await reader.qualify(item)).series.readability.openingPage, true);
});
test('directory-confirmed format survives missing detail type tags; conflicting tags are rejected', async () => {
 const reader = createWebSources({ interval: 0, fetcher: async () => new Response(html([1,2], 'Action')) });
 assert.equal((await reader.available({ ...item, type: 'manhwa', typeEvidence: 'directory' })).series.type, 'manhwa');
 const explicit = createWebSources({ interval: 0, fetcher: async () => new Response(html([1,2], 'Manga')) });
 assert.equal((await explicit.available({ ...item, type: 'manhwa', typeEvidence: 'directory' })).series.type, 'manga');
 assert.throws(() => parseSourceSeries('katana', item.id, html([1], 'Manhwa</a><a>Manhua')), /Conflicting/);
});
test('an exact-title redirect reuses the returned chapter index for qualification', async () => {
 const requests = [];
 const reader = createWebSources({ interval: 0, fetcher: async url => {
  requests.push(url);
  if (url.includes('/page/')) return new Response('<meta property="og:url" content="https://mangakatana.com/manga/example.42">' + html([1,2]));
  return new Response(url === image ? png : manifest);
 } });
 const search = await reader.search('katana', { query: 'Example' });
 assert.equal((await reader.qualify(search.items[0])).series.readability.openingPage, true);
 assert.equal(requests.length, 3);
 assert.ok(requests.every(url => !url.endsWith('/manga/example.42')));
});
test('multiword genre slugs keep their hyphens and category constraints are sent to the primary', async () => {
 let requested;
 const reader = createWebSources({ interval: 0, fetcher: async url => { requested = new URL(url); return new Response('<div id="book_list"></div>'); } });
 await reader.search('katana', { type: 'manhwa', genre: 'martial-arts' });
 assert.equal(requested.searchParams.get('include'), 'manhwa_martial-arts');
 await reader.search('katana', { type: 'manga', genre: 'slice-of-life' });
 assert.equal(requested.searchParams.get('include'), 'slice-of-life'); assert.match(requested.searchParams.get('exclude'), /manhwa_manhua/);
});
const madaraTitle = (provider, format='Manhua') => `<h1>Example</h1><div class="post-content_item"><div class="summary-heading">Type</div><div class="summary-content">${format}</div></div><nav><a href="/manga-genre/hentai/">Hentai</a></nav><div class="genres-content"><a href="/manga-genre/action/">Action</a></div><div class="summary_image"><img data-src="${provider === 'plus' ? 'https://manhuaplus.com' : 'https://www.mangaread.org'}/cover.jpg"></div>`;
const madaraChapters = '<li class="wp-manga-chapter"><a href="/manga/example/chapter-2/">Chapter 2</a></li><li class="wp-manga-chapter"><a href="/manga/example/chapter-1/">Chapter 1</a></li>';
test('two additional direct adapters verify type, full indexes, chapter ownership and page manifests', () => {
 for (const provider of ['mread','plus']) {
  assert.ok(automaticSources('manhua').includes(provider));
  const result = parseSourceSearch(provider, '<h3 class="h5"><a href="/manga/example/">Example</a></h3><a href="/manga/example/chapter-9/">Chapter 9</a>');
  assert.equal(result.items.length, 1); assert.equal(result.items[0].type, '');
  const series = parseSourceSeries(provider, 'example', madaraTitle(provider)); assert.equal(series.type, 'manhua'); assert.deepEqual(series.genres, ['action']);
  const chapters = parseSourceChapters(provider, series, madaraChapters + '<a href="/manga/other/chapter-9/">Chapter 9</a>');
  assert.deepEqual(chapters.map(row => row.number), ['1','2']); assert.equal(sourcePath(provider, chapters[0].id, true), '/manga/example/chapter-1/');
  assert.equal(parseSourcePages(provider, `<div class="${provider==='plus'?'read-container':'page-break'}"><img data-src="${provider==='plus'?'https://manhuaplus.com':'https://www.mangaread.org'}/page.jpg"></div>`).length, 1);
  assert.throws(() => sourcePath(provider, '../other'), /Invalid/);
  assert.throws(() => parseSourceSeries(provider, 'example', madaraTitle(provider, 'Novel')), /Unconfirmed/);
 }
});
test('MangaRead always loads the full AJAX index rather than accepting an inline latest-only preview', async () => {
 const seen = [];
 const reader = createWebSources({ interval: 0, fetcher: async (url, init) => {
  seen.push([url, init.method]); return new Response(url.endsWith('/ajax/chapters/') ? madaraChapters : madaraTitle('mread') + '<li class="wp-manga-chapter"><a href="/manga/example/chapter-9/">Chapter 9</a></li>');
 }});
 const result = await reader.available({ provider: 'mread', id: 'example' });
 assert.deepEqual(result.chapters.map(row => row.number), ['1','2']); assert.equal(result.series.chapterCoverage.complete, true);
 assert.deepEqual(seen.map(row => row[1]), ['GET','POST']);
});

test('invalid full AJAX indexes are evicted so repaired backup material opens without restart', async () => {
 let fixed = false;
 const reader = createWebSources({ interval: 0, fetcher: async url => new Response(url.endsWith('/ajax/chapters/') ? fixed ? madaraChapters : '<p>Source problem</p>' : madaraTitle('mread')) });
 assert.equal(await reader.available({provider:'mread',id:'example'}), null);
 fixed = true;
 assert.equal((await reader.available({provider:'mread',id:'example'})).chapters.length, 2);
});
test('backup directory/genre requests narrow candidates before material checks and keep pagination', async () => {
 const urls = [];
 const reader = createWebSources({ interval: 0, fetcher: async url => { urls.push(new URL(url)); return new Response('<div class="c-ajax-pagination">Load more</div>'); } });
 await reader.search('pill', { type: 'manga', genre: 'martial-arts' });
 assert.equal(urls.at(-1).searchParams.get('genre'), 'Martial Arts');
 const next = await reader.search('mread', { type: 'manhwa', page: 2 });
 assert.equal(urls.at(-1).pathname, '/genres/manhwa/page/2/'); assert.equal(next.hasNext, true);
 const link = '<link rel="next" href="https://www.mangaread.org/genres/manhwa/page/3/">';
 assert.equal(parseSourceSearch('mread', link + '<h3><a href="/manga/example/">Example</a></h3>', { page: 2 }).hasNext, true);
});
