import assert from 'node:assert/strict';
import test from 'node:test';
import { createReadableCatalog } from '../src/reading-catalog.js';
const series = (provider, title = 'Example', type = 'manga') => ({ key: provider + ':' + title, id: title, provider, title, type, language: 'en', genres: ['action'] });
const verified = value => ({ series: { ...value, chapterAvailability: 'verified', chapterCoverage: { complete: true }, readability: { openingPage: true } } });
const memory = () => { const data = new Map(); return { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) }; };
function setup(rows, overrides = {}, options = {}) {
 const calls = [], checks = [];
 const reader = { search: async (provider, options) => { calls.push([provider, options.page]); return { items: rows[provider] ?? [], hasNext: false }; },
  qualify: async item => { checks.push(item.key); return verified(item); }, ...overrides };
 return { engine: createReadableCatalog({ reader, providersFor: () => Object.keys(rows), budget: 200, providerBudget: 80, storage: memory(), ...options }), calls, checks };
}
test('a usable primary suppresses every backup request, even when its page is short', async () => {
 const { engine, calls } = setup({ katana: [series('katana')], pill: [series('pill', 'Extra')] });
 assert.deepEqual((await engine.search({ size: 15 })).items.map(item => item.provider), ['katana']);
 assert.deepEqual(calls, [['katana', 1]]);
});
test('fallback is sequential and stops at the first source with complete readable titles', async () => {
 const { engine, calls } = setup({ katana: [series('katana')], pill: [series('pill')], mread: [series('mread')] }, {
  qualify: async item => item.provider === 'katana' ? null : verified(item),
 });
 const result = await engine.search({ query: 'Example' });
 assert.deepEqual(result.items.map(item => item.provider), ['pill']); assert.deepEqual(calls.map(row => row[0]), ['katana', 'pill']);
});
test('a hanging first provider cannot block a healthy backup or cause late shelf replacement', async () => {
 const updates = [];
 const { engine } = setup({ katana: [], pill: [series('pill')] }, { search: async provider => provider === 'katana' ? new Promise(() => {}) : { items: [series('pill')], hasNext: false } }, { providerBudget: 15, budget: 80 });
 const result = await engine.search({}, { onUpdate: value => updates.push(value) });
 assert.equal(result.items[0].provider, 'pill'); assert.ok(updates.every(value => value.items[0].provider === 'pill'));
});
test('only checked English titles of the requested format and genre enter the list', async () => {
 const rows = [series('katana', 'Right', 'manhwa'), series('katana', 'Wrong', 'manhua'), { ...series('katana', 'French', 'manhwa'), language: 'fr' }, { ...series('katana', 'Quiet', 'manhwa'), genres: ['slice-of-life'] }, series('katana', 'Broken', 'manhwa')];
 const { engine } = setup({ katana: rows }, { qualify: async item => item.title === 'Broken' ? { series: { ...item, chapterCoverage: { complete: false } } } : verified(item) });
 assert.deepEqual((await engine.search({ type: 'manhwa', genre: 'action' })).items.map(item => item.title), ['Right']);
});
test('unclassified search cards are checked against details rather than assigned the active tab', async () => {
 const { engine } = setup({ katana: [series('katana', 'Unclassified', '')] }, { qualify: async item => verified({ ...item, type: 'manhua' }) });
 assert.equal((await engine.search({ type: 'manhwa' })).items.length, 0);
 assert.equal((await engine.search({ type: 'manhua' })).items.length, 1);
});
test('same-edition aliases deduplicate search results; distinct color editions stay separate', async () => {
 const rows = [series('katana'), { ...series('katana', 'Other name'), aliases: ['Example'] }, series('katana', 'Example (Full Color)')];
 const { engine } = setup({ katana: rows });
 assert.deepEqual((await engine.search({ query: 'Example' })).items.map(item => item.title), ['Example', 'Example (Full Color)']);
});
test('relevance verifies exact title aliases ahead of related candidates before paging', async () => {
 const exact = { ...series('katana', 'Unital Ring'), aliases: ['Sword Art Online: Unital Ring'] };
 const { engine, checks, calls } = setup({
  katana: [series('katana', 'Sword Art Online: Aincrad'), exact],
  pill: [series('pill', 'Sword Art Online: Unital Ring')],
 });
 const result = await engine.search({ query: 'sword art online unital ring', size: 1 });
 assert.deepEqual(result.items.map(item => item.key), [exact.key]);
 assert.deepEqual(checks, [exact.key]);
 assert.deepEqual(calls, [['katana', 1]]);
});
test('relevance prefers the backup exact match when the primary has related titles', async () => {
 const { engine } = setup({
  katana: [series('katana', 'Sword Art Online: Aincrad')],
  pill: [series('pill', 'Sword Art Online: Unital Ring')],
 });
 const result = await engine.search({ query: 'Sword Art Online Unital Ring' });
 assert.equal(result.items[0].title, 'Sword Art Online: Unital Ring');
 assert.equal(result.selectedProvider, 'pill');
});
test('an exact search shows a complete chapter index when page checks are still pending', async () => {
 const item = series('pill', 'Sword Art Online: Unital Ring');
 const indexed = { ...item, chapterAvailability: 'indexed', chapterCoverage: { complete: true }, availableChapters: 11 };
 const { engine } = setup({ pill: [item, series('pill', 'Sword Art Online: Aincrad')] }, {
  available: async candidate => candidate.key === item.key ? { series: indexed } : null,
  qualify: async () => null,
 });
 const options = { query: 'Sword Art Online Unital Ring' };
 assert.deepEqual((await engine.search(options)).items.map(value => value.chapterAvailability), ['indexed']);
 assert.equal(engine.cached(options).items[0].key, item.key);
 assert.deepEqual((await engine.search({})).items, []);
});
test('a slow search leaves a separate window to verify the returned title', async () => {
 let clock = 1000;
 const item = series('pill', 'Sword Art Online: Unital Ring');
 const { engine } = setup({ pill: [item] }, {
  search: async () => { clock += 79; return { items: [item], hasNext: false }; },
  qualify: async (value, { deadline }) => deadline - clock >= 50 ? verified(value) : null,
 }, { now: () => clock, candidateBudget: 50 });
 const result = await engine.search({ query: 'Sword Art Online Unital Ring' });
 assert.equal(result.items[0].key, item.key);
});
test('relevance starts backup lookups while a slow primary search is still pending', async () => {
 let finishPrimary, primaryDeadline, backupStarted;
 const primary = new Promise(resolve => { finishPrimary = resolve; });
 const item = series('pill', 'Sword Art Online: Unital Ring');
 const { engine } = setup({ katana: [], pill: [item] }, {
  search: async (provider, { deadline }) => {
   if (provider === 'katana') { primaryDeadline = deadline; return primary; }
   backupStarted = Date.now();
   finishPrimary({ items: [], hasNext: false });
   return { items: [item], hasNext: false };
  },
 }, { budget: 1000, providerBudget: 300 });
 assert.equal((await engine.search({ query: 'Sword Art Online Unital Ring' })).items[0].key, item.key);
 assert.ok(backupStarted < primaryDeadline);
});
test('bounded checks publish the first batch while the remaining candidates are still loading', async () => {
 let release; const stalled = new Promise(resolve => { release = resolve; }); const updates = [];
 const { engine } = setup({ katana: [series('katana', 'First'), series('katana', 'Second')] }, { qualify: async item => { if (item.title === 'Second') await stalled; return verified(item); } }, { concurrency: 2 });
 const pending = engine.search({ size: 2 }, { onUpdate: value => updates.push(value) });
 await new Promise(resolve => setTimeout(resolve, 0)); assert.deepEqual(updates[0].items.map(item => item.title), ['First']);
 release(); assert.equal((await pending).items.length, 2);
});
test('finishing a fast title starts the next check while a slow title is pending', async () => {
 let release; const slow = new Promise(resolve => { release = resolve; });
 const updates = [];
 const { engine } = setup({ katana: ['First', 'Second', 'Third'].map(title => series('katana', title)) }, {
  qualify: async item => { if (item.title === 'First') await slow; return verified(item); },
 }, { concurrency: 2 });
 const pending = engine.search({ size: 3 }, { onUpdate: value => updates.push(value) });
 await new Promise(resolve => setTimeout(resolve, 0));
 assert.deepEqual(updates.at(-1).items.map(item => item.title), ['Second', 'Third']);
 release();
 assert.deepEqual((await pending).items.map(item => item.title), ['First', 'Second', 'Third']);
});
test('an abandoned filter stops starting checks and a same-page subscriber gets progressive results', async () => {
 const controller = new AbortController(), started = [], updates = [];
 let release; const hold = new Promise(resolve => { release = resolve; });
 const { engine } = setup({ katana: ['First', 'Second', 'Third'].map(title => series('katana', title)) }, {
  qualify: async item => {
   started.push(item.title);
   if (item.title === 'Second') await hold;
   return verified(item);
  },
 }, { concurrency: 1 });
 const pending = engine.search({}, { signal: controller.signal });
 await new Promise(resolve => setTimeout(resolve, 0));
 const samePage = engine.search({}, { signal: controller.signal, onUpdate: value => updates.push(value) });
 assert.deepEqual(updates[0].items.map(item => item.title), ['First']);
 controller.abort(); release();
 await Promise.all([pending, samePage]);
 assert.deepEqual(started, ['First', 'Second']);
 assert.equal(engine.cached({}), null);
});
test('pagination carries offsets and edition identity; a healthy primary is not filled with backups', async () => {
 const values = Array.from({ length: 6 }, (_, n) => series('katana', 'Story ' + (n + 1)));
 const { engine, calls } = setup({ katana: [], pill: [series('pill', 'Unused')] }, { search: async (provider, { page }) => {
  calls.push([provider, page]); return { items: page === 1 ? values.slice(0, 4) : [values[0], ...values.slice(4)], hasNext: page === 1 };
 }});
 const first = await engine.search({ size: 3 }), second = await engine.search({ size: 3, page: 2 });
 assert.deepEqual(first.items.map(item => item.title), ['Story 1', 'Story 2', 'Story 3']);
 assert.deepEqual(second.items.map(item => item.title), ['Story 4', 'Story 5', 'Story 6']);
 assert.deepEqual(calls, [['katana', 1], ['katana', 1], ['katana', 2]]); assert.equal(second.hasNext, false);
});
test('an empty filtered page keeps the primary cursor across reload and reaches later matches', async () => {
 const storage = memory(), calls = [];
 const rows = { katana: [], mread: [] };
 const reader = { search: async (provider, { page, type, genre, sort }) => {
  calls.push([provider, page, type, genre, sort]);
  return { items: provider === 'katana' && page === 3 ? [series('katana', 'A match', 'manhwa')] : [], hasNext: provider === 'katana' && page < 3 };
 } };
 const options = { type: 'manhwa', genre: 'action', sort: 'title' };
 const first = await setup(rows, reader, { storage }).engine.search(options);
 assert.deepEqual(first.items, []); assert.equal(first.hasNext, true);
 const next = await setup(rows, reader, { storage }).engine.search({ ...options, page: 2 });
 assert.deepEqual(next.items.map(item => item.title), ['A match']);
 assert.deepEqual(calls, [
  ['katana', 1, 'manhwa', 'action', 'title'], ['katana', 2, 'manhwa', 'action', 'title'],
  ['mread', 1, 'manhwa', 'action', 'title'], ['katana', 3, 'manhwa', 'action', 'title'],
 ]);
});
test('search sorts verified matches with provider dates or title, and keeps source relevance by default', async () => {
 const rows = [
  { ...series('katana', 'Zebra'), updatedAt: Date.UTC(2025, 0, 1) },
  { ...series('katana', 'Alpha'), updatedAt: Date.UTC(2024, 0, 1) },
  { ...series('katana', 'Beta'), updatedAt: Date.UTC(2026, 0, 1) },
 ];
 const { engine } = setup({ katana: rows });
 const query = 'series';
 for (const [sort, expected] of [ ['popular', ['Zebra', 'Alpha', 'Beta']], ['recent', ['Beta', 'Zebra', 'Alpha']], ['title', ['Alpha', 'Beta', 'Zebra']] ]) {
  assert.deepEqual((await engine.search({ query, sort })).items.map(item => item.title), expected);
 }
});
test('verified shelves survive restart without network or duplicate checks, and retain proof through an outage', async () => {
 const storage = memory(); let clock = Date.now(), requests = 0;
 const reader = { search: async () => { requests++; return { items: [series('katana')], hasNext: false }; }, qualify: async item => verified(item) };
 const make = value => createReadableCatalog({ reader: value, storage, now: () => clock, providersFor: () => ['katana'], budget: 50 });
 await make(reader).search({ size: 1 });
 assert.equal((await make({}).search({ size: 1 })).items.length, 1); assert.equal(requests, 1);
 clock += 16 * 60 * 1000;
 const result = await make({ search: async () => { throw Error('offline'); } }).search({ size: 1 });
 assert.equal(result.items[0].title, 'Example');
 clock += 24 * 60 * 60 * 1000;
 assert.equal(make({}).cached({ size: 1 }), null);
});
test('old unverified metadata caches are never presented as checked reading shelves', () => {
 const data = JSON.stringify({ anything: { result: { items: [series('katana')] }, until: Date.now() + 60000 } });
 const { engine } = setup({ katana: [] }, {}, { storage: { getItem: name => name.endsWith('v4') ? data : null } });
 assert.equal(engine.cached({}), null);
});
