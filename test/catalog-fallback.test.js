import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.ZukiMangaAndroid = true;
globalThis.Image = class {
 set src(url) { if (!url) return; fetch(url).then(async response => { const bytes = new Uint8Array(await response.arrayBuffer()); if (!response.ok || bytes[0]!==137) throw Error('image'); this.naturalWidth=192;this.naturalHeight=192;this.onload?.(); }).catch(()=>this.onerror?.()); }
};
const { cachedReadingCatalog, catalog } = await import('../src/catalog.js');
test('Android categories check direct indexes and opening images, and never use extensions or Kitsu', async t => {
 const requests = [];
 t.mock.method(globalThis, 'fetch', async value => {
  const bridge = new URL(value); requests.push(bridge); assert.equal(bridge.pathname, '/native');
  const url = new URL(bridge.searchParams.get('url')); assert.equal(url.hostname.includes('mangakatana.com'), true);
  if (url.hostname === 'i1.mangakatana.com') return new Response(new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0,0,0,0,0]));
  if (url.pathname.endsWith('/c1')) return new Response(`<div data-pages="1"></div><script>var pages=['https://i1.mangakatana.com/${url.pathname.split('/')[2]}.png']; el.attr('data-src',pages);</script>`);
  if (!url.pathname.includes('/page/')) {
   const type = url.pathname.split('/')[2].split('.')[0];
   return new Response(`<div class="info"><h1 class="heading">Live ${type}</h1><div class="genres"><a>${type}</a></div></div><div class="chapters"><a href="${url.pathname}/c1">Chapter 1</a><a href="${url.pathname}/c2">Chapter 2</a></div>`);
  }
  const type = url.searchParams.get('include') || 'manga';
  return new Response(`<div id="book_list"><div class="item"><h3><a href="/manga/${type}.42">Live ${type}</a></h3><div class="genres"><a>${type}</a></div></div></div>`);
 });
 for (const type of ['manga', 'manhwa', 'manhua']) {
  const result = await catalog({ provider: 'all', type, size: 1 });
  assert.equal(result.items[0].type, type); assert.equal(result.items[0].language, 'en');
  assert.equal(result.items[0].chapterCoverage.complete, true); assert.equal(result.items[0].readability.openingPage, true);
 }
 assert.equal((await catalog({ provider: 'kitsu', type: 'manhwa', size: 1 })).items[0].provider, 'katana');
 assert.equal(cachedReadingCatalog({ provider: 'archive', type: 'manhwa', size: 1 }), null);
 assert.ok(requests.every(url => url.pathname === '/native'));
});
