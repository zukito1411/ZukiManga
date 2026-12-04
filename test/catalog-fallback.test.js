import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.ZukiMangaAndroid = true;
const { catalog } = await import('../src/catalog.js');
const types = ['manga', 'manhwa', 'manhua'];
const title = (type, provider = 'katana') => ({
  id: provider === 'pill' ? '42.example' : type + '.42',
  key: provider + ':' + (provider === 'pill' ? '42.example' : type + '.42'),
  provider, type, title: 'Live ' + type, language: 'en',
});
const list = items => Response.json({ items, total: items.length, hasNext: false });
const unavailable = () => Response.json({ error: 'Catalog unavailable' }, { status: 502 });

test('Android catalogs use reading extensions and never substitute metadata listings', async t => {
  const requests = [];
  let reply = () => unavailable();
  t.mock.method(globalThis, 'fetch', async value => {
    const url = new URL(value);
    requests.push(url);
    assert.equal(url.pathname, '/extensions/search', 'No metadata snapshot or external catalog request');
    return reply(url);
  });

  for (const type of types)
    await assert.rejects(catalog({ provider: 'all', type }), /Online titles could not be loaded/);
  await assert.rejects(catalog({ provider: 'all', query: 'Unavailable' }), /Online titles could not be loaded/);

  reply = url => url.searchParams.get('provider') === 'pill' ? list([title('manga', 'pill')]) : unavailable();
  const partial = await catalog({ provider: 'all', type: 'manga', query: 'Partial' });
  assert.deepEqual(partial.items.map(item => item.provider), ['pill']);
  assert.deepEqual(partial.failedSources, ['katana']);

  reply = url => url.searchParams.get('provider') === 'katana' ? list([title(url.searchParams.get('type'))]) : list([]);
  for (const type of types) {
    const result = await catalog({ provider: 'all', type, query: 'Live ' + type });
    assert.deepEqual(result.items.map(item => [item.provider, item.type]), [['katana', type]]);
    assert.equal(result.cached, false);
  }
  const legacy = await catalog({ provider: 'kitsu', type: 'manhwa', query: 'Legacy catalog link' });
  assert.equal(legacy.items[0].provider, 'katana');
  assert.equal(legacy.items[0].type, 'manhwa');

  reply = () => list([]);
  for (const type of types) {
    const empty = await catalog({ provider: 'all', type, page: 1 });
    assert.deepEqual(empty.items, []);
    assert.deepEqual(empty.failedSources, []);
    assert.ok(!empty.sources.includes('kitsu'));
  }
  assert.ok(requests.some(url => url.searchParams.get('type') === 'manhwa'));
  assert.ok(requests.some(url => url.searchParams.get('type') === 'manhua'));
  assert.ok(requests.every(url => ['katana', 'pill'].includes(url.searchParams.get('provider'))));
});
