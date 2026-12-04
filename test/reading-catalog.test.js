import assert from 'node:assert/strict';
import test from 'node:test';
import { createReadableCatalog } from '../src/reading-catalog.js';
import { combinedChapters, rankReadingSources } from '../reader/source-contract.mjs';
import { matchingEnglishChapter } from '../src/chapters.js';

const series = (provider, title = 'Example', type = 'manhwa') => ({ key: provider + ':example.42', provider, id: 'example.42', title, type, language: 'en', chapterAvailability: 'verified', availableChapters: 1, verifiedAt: Date.now() });
const rows = (item, numbers) => numbers.map(number => ({ key: `source-chapter:${item.provider}:${item.id}:chapter-${number}`, seriesKey: item.key, id: 'chapter-' + number, number: String(number), title: 'Chapter ' + number, language: 'en', readable: true, pages: null }));
const choice = (provider, numbers, title, type) => { const item = series(provider, title, type); return { series: item, chapters: rows(item, numbers) }; };
function setup(data, extra = {}) {
 const reader = { healthy: () => true, search: async provider => ({ items: data[provider] ? [data[provider].series] : [], hasNext: false }), available: async item => data[item.provider], ...extra };
 return createReadableCatalog({ reader, providersFor: () => Object.keys(data), budget: 100, storage: { getItem: () => null, setItem() {} } });
}
test('one card per matching English edition selects the most complete verified material', async () => {
 const a = choice('katana', [1, 2, 3]), b = choice('read', [1, 2, 3, 4]), c = choice('hub', [1, 3, 4]);
 const updates = []; const result = await setup({ katana: a, read: b, hub: c }).search({ type: 'manhwa' }, { onUpdate: value => updates.push(value) });
 assert.equal(result.items.length, 1); assert.equal(result.items[0].provider, 'read'); assert.equal(result.items[0].availableChapters, 4);
 assert.equal(result.items[0].readingOptions.length, 3); assert.ok(updates.length);
});
test('empty chapters, failed image verification and wrong formats never become catalog cards', async () => {
 const a = choice('katana', []), b = choice('read', [1]), c = choice('hub', [1], 'Wrong format', 'manga');
 const engine = setup({ katana: a, read: b, hub: c }, { available: async item => item.provider === 'read' ? null : item.provider === 'katana' ? a : c });
 const result = await engine.search({ type: 'manhwa' }); assert.deepEqual(result.items, []);
});
test('one failed provider cannot discard another provider’s readable result', async () => {
 const a = choice('katana', [1]), b = choice('read', [1, 2]);
 const engine = setup({ katana: a, read: b }, { search: async provider => { if (provider === 'katana') throw Error('Offline'); return { items: [b.series], hasNext: false }; } });
 const result = await engine.search({ type: 'manhwa' }); assert.equal(result.items[0].provider, 'read'); assert.deepEqual(result.failedSources, ['katana']);
});
test('unresponsive providers finish within the catalog budget with no error or endless loading', async () => {
 const a = choice('katana', [1]); const start = Date.now();
 const engine = setup({ katana: a }, { search: () => new Promise(() => {}) });
 const result = await engine.search({ type: 'manhwa' }); assert.deepEqual(result.items, []); assert.ok(Date.now() - start < 1000);
});
test('latest coverage beats extra duplicates and separate formats or years are never merged', async () => {
 assert.equal(rankReadingSources([choice('katana', [1, 2]), choice('read', [1, 2, 3])])[0].series.provider, 'read');
 const a = choice('katana', [1]), b = choice('read', [1]); a.series.year = '2000'; b.series.year = '2020';
 const result = await setup({ katana: a, read: b }).search({ type: 'manhwa' }); assert.equal(result.items.length, 2);
});
test('complementary chapters combine in numeric order without switching images within a chapter', () => {
 const a = choice('katana', [1, 3]), b = choice('read', [1, 2]); const merged = combinedChapters([a, b]);
 assert.deepEqual(merged.map(row => row.number), ['1', '2', '3']); assert.equal(merged.find(row => row.number === '2').seriesKey, b.series.key);
 const repeated = [{ number: '1', volume: '1' }, { number: '1', volume: '2' }];
 assert.equal(matchingEnglishChapter(rows(a.series, [1]), { number: '1', volume: '2' }, repeated), undefined);
});

test('latest-only and gapped indexes stay hidden in every progressive catalog update', async () => {
 const a = choice('katana', [98, 99, 100], 'Latest only'), b = choice('read', [1, 2, 4], 'Missing middle');
 const updates = [];
 const result = await setup({ katana: a, read: b }).search({ type: 'manhwa' }, { onUpdate: value => updates.push(value) });
 assert.deepEqual(result.items, []); assert.ok(updates.every(value => !value.items.length));
});

test('matching backups can fill the index but cannot hide a missing chapter or a newer known ending', async () => {
 const a = choice('katana', [1, 2]), b = choice('read', [3, 4]);
 const full = await setup({ katana: a, read: b }).search({ type: 'manhwa' });
 assert.equal(full.items.length, 1); assert.equal(full.items[0].availableChapters, 4); assert.equal(full.items[0].chapterCoverage.complete, true);
 const missing = await setup({ katana: a, read: choice('read', [4, 5]) }).search({ type: 'manhwa' });
 assert.deepEqual(missing.items, []);
});

test('each category uses verified details even when search results claim the requested category', async () => {
 const types = ['manga', 'manhwa', 'manhua'];
 for (const requested of types) {
  const actual = choice('katana', [1, 2], 'Correct', requested);
  const wrong = choice('read', [1, 2], 'Wrong', types[(types.indexOf(requested) + 1) % 3]);
  const unknown = choice('hub', [1], 'Unknown', '');
  const engine = setup({ katana: actual, read: wrong, hub: unknown }, {
   search: async provider => ({ items: [{ ...({ katana: actual, read: wrong, hub: unknown }[provider].series), type: requested }], hasNext: false }),
  });
  const result = await engine.search({ type: requested });
  assert.deepEqual(result.items.map(item => item.title), ['Correct']);
 }
});

test('genre filters use verified tags, preserve category isolation and have independent cached results', async () => {
 const a = choice('katana', [1, 2], 'An adventure'), b = choice('read', [1, 2], 'A quiet life');
 a.series.genres = ['Action', 'Adventure']; b.series.genres = ['Slice of Life'];
 const engine = setup({ katana: a, read: b });
 assert.deepEqual((await engine.search({ type: 'manhwa', genre: 'action' })).items.map(item => item.title), ['An adventure']);
 assert.deepEqual((await engine.search({ type: 'manhwa', genre: 'slice-of-life' })).items.map(item => item.title), ['A quiet life']);
 assert.deepEqual(engine.cached({ type: 'manhwa', genre: 'action' }).items.map(item => item.title), ['An adventure']);
 assert.equal(engine.cached({ type: 'manga', genre: 'action' }), null);
});

test('old and incomplete cache entries cannot reintroduce unqualified titles', () => {
 const options = { type: 'manhwa' };
 const key = JSON.stringify(['manhwa', '', '', 'popular', 1, 15, []]);
 const data = { [key]: { until: Date.now() + 60000, result: { items: [series('katana')] } } };
 const engine = createReadableCatalog({ reader: { healthy: () => true }, storage: { getItem: () => JSON.stringify(data) } });
 assert.equal(engine.cached(options), null);
});

test('an incomplete catalog entry can discover a complete matching backup on another page', async () => {
 const a = choice('katana', [99, 100]), b = choice('read', Array.from({ length:100 }, (_, i) => i + 1));
 const engine = setup({ katana:a }, { resolve: async () => ({ choices:[a, b] }) });
 const result = await engine.search({ type:'manhwa' });
 assert.equal(result.items.length, 1); assert.equal(result.items[0].availableChapters, 100); assert.equal(result.items[0].provider, 'read');
});

const unique = (n, numbers = [1, 2]) => {
 const value = choice('katana', numbers, 'Story ' + n);
 value.series.id = 'story-' + n + '.42'; value.series.key = 'katana:' + value.series.id;
 value.chapters = rows(value.series, numbers); return value;
};
test('filtered provider pages are backfilled, and the next logical page resumes without repeats or skips', async () => {
 const values = [null, unique(1, [98, 99]), unique(2, [1, 3]), ...Array.from({ length: 8 }, (_, i) => unique(i + 3))];
 const pages = { 1: values.slice(1, 3), 2: values.slice(3, 8), 3: values.slice(8) }, calls = [];
 const reader = { search: async (_, { page }) => { calls.push(page); return { items: pages[page].map(value => value.series), hasNext: page < 3 }; },
  available: async item => values.find(value => value?.series.key === item.key) };
 const engine = createReadableCatalog({ reader, providersFor: () => ['katana'], budget: 500, storage: { getItem: () => null } });
 const first = await engine.search({ type: 'manhwa', size: 3 });
 assert.deepEqual(first.items.map(item => item.title), ['Story 3', 'Story 4', 'Story 5']);
 const second = await engine.search({ type: 'manhwa', size: 3, page: 2 });
 assert.deepEqual(second.items.map(item => item.title), ['Story 6', 'Story 7', 'Story 8']);
 assert.deepEqual(calls, [1, 2, 2, 3]);
});

test('a full page finishes without waiting for an unresponsive provider or starting unnecessary repairs', async () => {
 const bad = unique(1, [99, 100]), good = unique(2); let repairs = 0;
 const reader = { search: async provider => provider === 'read' ? new Promise(() => {}) : { items: [bad.series, good.series], hasNext: true },
  available: async item => item.key === bad.series.key ? bad : good,
  resolve: () => { repairs++; return new Promise(() => {}); } };
 const engine = createReadableCatalog({ reader, providersFor: () => ['katana', 'read'], budget: 500, storage: { getItem: () => null } });
 const start = Date.now(), result = await engine.search({ type: 'manhwa', size: 1 });
 assert.equal(result.items[0].title, 'Story 2'); assert.equal(repairs, 0); assert.ok(Date.now() - start < 200);
});

test('verified shelves survive app restart and a temporary source outage without repeating cold verification', async () => {
 const store = new Map(), storage = { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) };
 const value = unique(1); let clock = Date.now(), searches = 0;
 const reader = { healthy: () => false, search: async () => { searches++; return { items: [value.series], hasNext: false }; }, available: async () => value };
 const make = current => createReadableCatalog({ reader: current, now: () => clock, providersFor: () => ['katana'], storage, budget: 100 });
 await make(reader).search({ type: 'manhwa', size: 1 });
 const warm = await make(reader).search({ type: 'manhwa', size: 1 });
 assert.equal(warm.items.length, 1); assert.equal(searches, 1);
 clock += 16 * 60 * 1000;
 const offline = await make({ ...reader, search: async () => { throw Error('offline'); } }).search({ type: 'manhwa', size: 1 });
 assert.equal(offline.items[0].title, 'Story 1');
 const changed = unique(1, [1]);
 const incomplete = await make({ ...reader, available: async () => changed }).search({ type: 'manhwa', size: 1 });
 assert.deepEqual(incomplete.items, []);
});
