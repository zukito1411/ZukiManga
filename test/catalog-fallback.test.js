import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.ZukiMangaAndroid = true;
const { catalog } = await import('../src/catalog.js');

const types = ['manga', 'manhwa', 'manhua'];
const bundled = types.map((type, index) => ({
  key: 'kitsu:' + (index + 1), id: String(index + 1),
  provider: 'kitsu', type, title: 'Bundled ' + type, aliases: [], year: '2025',
}));
const liveManga = {
  key: 'pill:42.example', id: '42.example', provider: 'pill',
  type: 'manga', title: 'Live manga', language: 'en',
};
const list = items => Response.json({ items, total: items.length, hasNext: false });
const unavailable = () => Response.json({ error: 'Source unavailable' }, { status: 502 });

test('Android Browse and Search use bundled titles when sources fail', async t => {
  let sourceResponse = () => unavailable();
  t.mock.method(globalThis, 'fetch', async value => {
    const url = new URL(value);
    if (url.pathname.endsWith('/data/catalog.json')) return Response.json({ kitsu: bundled });
    assert.equal(url.pathname, '/extensions/search');
    return sourceResponse(url);
  });

  for (const type of types) {
    const result = await catalog({ provider: 'all', type });
    assert.equal(result.items[0].title, 'Bundled ' + type);
    assert.equal(result.cached, true);
    assert.deepEqual(result.sources, ['kitsu']);
    assert.deepEqual(result.failedSources, type === 'manga' ? ['katana', 'pill'] : ['katana']);
  }

  const search = await catalog({ provider: 'all', query: 'Bundled manhua' });
  assert.deepEqual(search.items, [bundled[2]]);

  sourceResponse = url => url.searchParams.get('provider') === 'pill' ? list([liveManga]) : unavailable();
  const live = await catalog({ provider: 'all', type: 'manga', query: 'Live' });
  assert.deepEqual(live.items.map(item => item.title), ['Live manga']);
  assert.deepEqual(live.failedSources, ['katana']);

  sourceResponse = () => list([]);
  const empty = await catalog({ provider: 'all', type: 'manga', page: 1, size: 6 });
  assert.deepEqual(empty.items, [bundled[0]]);
  assert.deepEqual(empty.failedSources, []);

  const noMatch = await catalog({ provider: 'all', type: 'manga', query: 'unmatched' });
  assert.deepEqual(noMatch.items, []);
  assert.deepEqual(noMatch.sources, ['katana', 'pill']);
});
