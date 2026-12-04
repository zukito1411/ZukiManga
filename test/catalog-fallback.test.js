import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.ZukiMangaAndroid = true;
const { catalog } = await import('../src/catalog.js');
const types = ['manga', 'manhwa', 'manhua'];
const known = new Map();
function title(provider, type) {
 const id = provider === 'katana' ? type + '.42' : provider === 'pill' ? '42.example' : 'u' + Buffer.from('/manga/native-' + type).toString('base64url');
 const item = { id, key: provider + ':' + id, provider, type, title: 'Live ' + type, language: 'en' };
 known.set(item.key, item); return item;
}
test('Android formats and legacy catalog links list English provider titles without fetching chapters or substituting metadata', async t => {
 const requests = []; let failure = false;
 t.mock.method(globalThis, 'fetch', async value => {
  const url = new URL(value); requests.push(url);
  assert.ok(url.pathname.startsWith('/extensions/'), 'No metadata snapshot or external catalog request');
  const provider = url.searchParams.get('provider');
  if (url.pathname.endsWith('/search')) {
   if (failure) return Response.json({ error: 'Unavailable' }, { status: 502 });
   const type = url.searchParams.get('type') || 'manga';
   return Response.json({ items: [title(provider, type)], total: 1, hasNext: false });
  }
  assert.fail('Catalogs must not request title details, chapter indexes or material proofs');
 });
 for (const type of types) {
  const result = await catalog({ provider: 'all', type, query: 'Live ' + type });
  assert.equal(result.items.length, 1); assert.equal(result.items[0].type, type);
  assert.equal(result.items[0].chapterAvailability, undefined); assert.equal(result.items[0].availableChapters, undefined);
  assert.ok(!result.sources.includes('kitsu'));
 }
 const legacy = await catalog({ provider: 'kitsu', type: 'manhwa', query: 'Legacy link' });
 assert.equal(legacy.items[0].type, 'manhwa'); assert.notEqual(legacy.items[0].provider, 'kitsu');
 failure = true;
 const unavailable = await catalog({ provider: 'all', type: 'manhua', query: 'Unavailable' });
 assert.deepEqual(unavailable.items, []);
 assert.ok(requests.every(url => url.pathname.endsWith('/search')));
});
