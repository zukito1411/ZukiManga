import assert from 'node:assert/strict';
import test from 'node:test';
import { createReadableCatalog } from '../src/reading-catalog.js';
import { combinedChapters, rankReadingSources } from '../reader/source-contract.mjs';
import { matchingEnglishChapter } from '../src/chapters.js';

const series = (provider, title = 'Example', type = 'manhwa') => ({ key: provider + ':example.42', provider, id: 'example.42', title, type, language: 'en' });
const rows = (item, numbers) => numbers.map(number => ({ key: `source-chapter:${item.provider}:${item.id}:chapter-${number}`, seriesKey: item.key, id: 'chapter-' + number, number: String(number), title: 'Chapter ' + number, language: 'en', readable: true, pages: null }));
const choice = (provider, numbers, title, type) => { const item = series(provider, title, type); return { series: item, chapters: rows(item, numbers) }; };
function setup(data, extra = {}) {
 const reader = { search: async provider => ({ items: data[provider] ?? [], hasNext: false }),
  available: () => assert.fail('Listing titles must never check chapter material'), resolve: () => assert.fail('Listing titles must never discover chapter backups'), ...extra };
 return createReadableCatalog({ reader, providersFor: () => Object.keys(data), budget: 100, storage: { getItem: () => null, setItem() {} } });
}

test('Discover listings do zero title, chapter or image checks and do not claim unverified chapter counts', async () => {
 const item = series('katana');
 const result = await setup({ katana: [item] }).search({ type: 'manhwa', size: 6 });
 assert.equal(result.items.length, 1); assert.equal(result.items[0].chapterAvailability, undefined);
 assert.equal(result.items[0].availableChapters, undefined); assert.equal(result.items[0].chapterCoverage, undefined);
});

test('matching editions produce one card, retain the first listing and keep backups internally', async () => {
 const a = series('katana'), b = series('read'), c = series('hub');
 const result = await setup({ katana: [a], read: [b], hub: [c] }).search({ type: 'manhwa' });
 assert.equal(result.items.length, 1); assert.equal(result.items[0].provider, 'katana');
 assert.deepEqual(result.items[0].readingOptions.map(item => item.provider), ['katana', 'read', 'hub']);
});

test('one failed catalog cannot discard another provider’s listing', async () => {
 const item = series('read');
 const result = await setup({ katana: [], read: [item] }, { search: async provider => {
  if (provider === 'katana') throw Error('Offline'); return { items: [item], hasNext: false };
 }}).search({ type: 'manhwa' });
 assert.equal(result.items[0].provider, 'read'); assert.deepEqual(result.failedSources, ['katana']);
});

test('an unresponsive provider does not hold a full Discover shelf', async () => {
 const item = series('katana'); let reads = 0;
 const engine = setup({ katana: [item], read: [] }, { search: async provider => {
  reads++; return provider === 'read' ? new Promise(() => {}) : { items: [item], hasNext: true };
 }});
 const start = Date.now(), result = await engine.search({ type: 'manhwa', size: 1 });
 assert.equal(result.items.length, 1); assert.equal(reads, 2); assert.ok(Date.now() - start < 90);
});

test('partial shelves publish before a slow provider and loading ends at the budget', async () => {
 const updates = [], item = series('katana');
 const engine = setup({ katana: [item], read: [] }, { search: async provider => provider === 'read' ? new Promise(() => {}) : { items: [item], hasNext: false } });
 const pending = engine.search({ type: 'manhwa' }, { onUpdate: value => updates.push(value) });
 await new Promise(resolve => setTimeout(resolve, 0)); assert.equal(updates[0].items[0].key, item.key);
 assert.equal((await pending).items.length, 1);
});

test('only confirmed formats enter category shelves; unknown formats remain available to general search', async () => {
 const a = series('katana', 'Correct'), b = series('read', 'Wrong', 'manga'), c = series('hub', 'Unclassified', '');
 const engine = setup({ katana: [a], read: [b], hub: [c] });
 assert.deepEqual((await engine.search({ type: 'manhwa' })).items.map(item => item.title), ['Correct']);
 assert.equal((await engine.search({ query: 'Example' })).items.length, 3);
});

test('genre filters use source-provided tags and have independent caches', async () => {
 const a = { ...series('katana', 'An adventure'), genres: ['Action'] };
 const b = { ...series('read', 'A quiet life'), genres: ['Slice of Life'] };
 const engine = setup({ katana: [a], read: [b] });
 assert.deepEqual((await engine.search({ type: 'manhwa', genre: 'action' })).items.map(item => item.title), ['An adventure']);
 assert.deepEqual((await engine.search({ type: 'manhwa', genre: 'slice-of-life' })).items.map(item => item.title), ['A quiet life']);
 assert.deepEqual(engine.cached({ type: 'manhwa', genre: 'action' }).items.map(item => item.title), ['An adventure']);
});

test('formats, years and explicit edition variants stay separate while aliases deduplicate exact editions', async () => {
 const a = series('katana', 'Example (Full Color)'), b = series('read');
 assert.equal((await setup({ katana: [a], read: [b] }).search({})).items.length, 2);
 const c = { ...series('katana'), year: '2000' }, d = { ...series('read'), year: '2020' };
 assert.equal((await setup({ katana: [c], read: [d] }).search({})).items.length, 2);
 const e = { ...series('hub', 'Different name'), aliases: ['Example'] };
 assert.equal((await setup({ read: [b], hub: [e] }).search({})).items.length, 1);
});

test('logical pages carry raw offsets, skip duplicate editions and backfill without chapter requests', async () => {
 const item = n => ({ ...series('katana', 'Story ' + n), id: 'story-' + n + '.42', key: 'katana:story-' + n + '.42' });
 const values = [item(1), item(2), item(3), item(4), item(5), item(6)], calls = [];
 const engine = setup({ katana: [] }, { search: async (_, { page }) => {
  calls.push(page); return { items: page === 1 ? values.slice(0, 4) : [values[0], ...values.slice(4)], hasNext: page === 1 };
 }});
 const first = await engine.search({ type: 'manhwa', size: 3 });
 const second = await engine.search({ type: 'manhwa', size: 3, page: 2 });
 assert.deepEqual(first.items.map(item => item.title), ['Story 1', 'Story 2', 'Story 3']);
 assert.deepEqual(second.items.map(item => item.title), ['Story 4', 'Story 5', 'Story 6']);
 assert.deepEqual(calls, [1, 1, 2]); assert.equal(second.hasNext, false);
});

test('persisted shelves display immediately after restart and survive a temporary outage', async () => {
 const store = new Map(), storage = { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) };
 let clock = Date.now(), searches = 0;
 const reader = { search: async () => { searches++; return { items: [series('katana')], hasNext: false }; } };
 const make = current => createReadableCatalog({ reader: current, now: () => clock, providersFor: () => ['katana'], storage, budget: 100 });
 await make(reader).search({ type: 'manhwa', size: 1 });
 assert.equal((await make(reader).search({ type: 'manhwa', size: 1 })).items.length, 1); assert.equal(searches, 1);
 clock += 16 * 60 * 1000;
 const updates = [];
 const result = await make({ search: async () => { throw Error('offline'); } }).search({ type: 'manhwa', size: 1 }, { onUpdate: value => updates.push(value) });
 assert.equal(updates[0].cached, true); assert.equal(result.items[0].title, 'Example');
});

test('existing verified shelf caches migrate without another material scan', async () => {
 const key = JSON.stringify(['manhwa', '', '', 'popular', 1, 1, []]);
 const data = { [key]: { until: Date.now() + 60000, result: { items: [{ ...series('katana'), chapterAvailability: 'verified', chapterCoverage: { complete: true } }] } } };
 const engine = createReadableCatalog({ reader: {}, storage: { getItem: name => name.endsWith('v2') ? JSON.stringify(data) : null } });
 assert.equal((await engine.search({ type: 'manhwa', size: 1 })).items.length, 1);
});

test('chapter ranking, numeric union and volume ambiguity checks remain independent of fast listings', () => {
 const a = choice('katana', [1, 3]), b = choice('read', [1, 2]);
 const merged = combinedChapters([a, b]); assert.deepEqual(merged.map(row => row.number), ['1', '2', '3']);
 assert.equal(merged.find(row => row.number === '2').seriesKey, b.series.key);
 assert.equal(rankReadingSources([choice('katana', [1, 2]), choice('read', [1, 2, 3])])[0].series.provider, 'read');
 const repeated = [{ number: '1', volume: '1' }, { number: '1', volume: '2' }];
 assert.equal(matchingEnglishChapter(rows(a.series, [1]), { number: '1', volume: '2' }, repeated), undefined);
});
