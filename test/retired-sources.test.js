import assert from 'node:assert/strict';
import test from 'node:test';
import { displayItem, isRetiredKey, retiredTitle } from '../src/retired-sources.js';
import { catalog, itemByKey, providers, searchSeries } from '../src/catalog.js';

test('removed catalogs and title URLs make no network requests', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected request'); });
  assert.equal(providers.dex, undefined);
  await assert.rejects(catalog({ provider: 'dex', type: 'manga' }), /Unknown catalog/);
  assert.equal(await itemByKey('dex:old-series'), null);
});

test('old saved titles and chapter bookmarks preserve keys, metadata and stored progress', () => {
  const saved = { key: 'dex:old-series', provider: 'dex', title: 'Example', type: 'manhwa', year: '2020', aliases: ['Alias'],
    cover: 'https://uploads.mangadex.org/covers/old.jpg', url: 'https://mangadex.org/title/old-series' };
  const item = { key: 'dex-chapter:old-chapter', provider: 'dex', seriesKey: saved.key, title: 'Example · Chapter 2', type: 'manhwa' };
  const library = { saved: { [saved.key]: saved }, progress: { [item.key]: { item, index: 9, count: 20 } } };
  const before = structuredClone(library);
  const title = retiredTitle(item.key, library);
  assert.equal(title.key, saved.key);
  assert.equal(title.title, 'Example');
  assert.deepEqual(title.aliases, ['Alias']);
  assert.equal(title.type, 'manhwa');
  assert.equal(title.provider, 'retired');
  assert.equal(title.cover, '');
  assert.equal(title.url, '');
  assert.equal(retiredTitle(saved.key, library).title, 'Example');
  assert.deepEqual(library, before);
  delete library.saved[saved.key];
  assert.equal(retiredTitle(item.key, library).title, 'Example');
  assert.equal(retiredTitle(saved.key, library).title, 'Example');
  assert.equal(retiredTitle('dex:unknown', library), null);
  assert.equal(retiredTitle('dex-chapter:unknown', library), null);
  assert.equal(isRetiredKey('source-chapter:katana:example.42:example.42.c2'), false);
});

test('imported chapters keep their original association while removed source covers stop loading', () => {
  const imported = { key: 'local:book', provider: 'local', seriesKey: 'dex:old-series', title: 'My CBZ',
    cover: 'https://appassets.androidplatform.net/native?url=' + encodeURIComponent('https://uploads.mangadex.org/cover.jpg') };
  const displayed = displayItem(imported);
  assert.equal(displayed.key, imported.key);
  assert.equal(displayed.seriesKey, imported.seriesKey);
  assert.equal(displayed.provider, 'local');
  assert.equal(displayed.cover, '');
  assert.equal(displayItem({ ...imported, cover: 'https://mangakatana.com/imgs/cover.jpg' }).cover,
    'https://mangakatana.com/imgs/cover.jpg');
});

test('browser combined search uses its supported metadata index without requesting a removed provider', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(new URL(url));
    return Response.json({ data: [], meta: { count: 0 } });
  });
  const result = await searchSeries({ type: 'manga' });
  assert.deepEqual(result.sources, ['kitsu']);
  assert.deepEqual(result.failedSources, []);
  assert.ok(requests.length > 0);
  assert.ok(requests.every(url => url.hostname === 'kitsu.io'));
});

test('removed extension-only editions preserve their saved keys and bookmarks for direct-edition recovery',()=>{
 const source={provider:'hub',key:'hub:uZXhhbXBsZQ',title:'Example',type:'manga'};
 const key='source-chapter:hub:uZXhhbXBsZQ:uY2hhcHRlcg';
 const library={saved:{[source.key]:source},progress:{[key]:{item:{...source,key,seriesKey:source.key,title:'Example · Chapter 2'},index:3,count:10}}};
 assert.equal(isRetiredKey(key),true);assert.equal(retiredTitle(key,library).key,source.key);
 assert.equal(library.progress[key].index,3);
 const migrated=displayItem({provider:'pill',key:'pill:42.example',cover:'https://appassets.androidplatform.net/extensions/image?provider=pill&url='+encodeURIComponent('https://cdn.readdetectiveconan.com/cover.png')});
 assert.equal(new URL(migrated.cover).pathname,'/native');
});
