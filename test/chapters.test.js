import assert from 'node:assert/strict';
import test from 'node:test';
import { chapterCoverage, englishChapters, loadEnglishChapters, nextEnglishChapter } from '../src/chapters.js';
import { mergeSeriesResults } from '../src/catalog.js';

const chapter = (id, number, volume = '1', language = 'en') => ({ id, number, volume, language, pages: 10 });

test('all source pages are loaded, including empty filtered pages, before the chapter list is returned', async () => {
  const calls = [];
  const result = await loadEnglishChapters(async page => {
    calls.push(page);
    return [null,
      { items: [chapter('ten', '10'), chapter('one', '1')], hasNext: true },
      { items: [], hasNext: true },
      { items: [chapter('two', '2'), chapter('es', '3', '1', 'es')], hasNext: false },
    ][page];
  });
  assert.deepEqual(calls, [1, 2, 3]);
  assert.deepEqual(result.map(row => row.id), ['one', 'two', 'ten']);
});

test('chapter numbers are decimal-aware and duplicate editions do not erase volume resets or specials', () => {
  const chapters = englishChapters([
    chapter('ten', '10'), chapter('two', '2'), chapter('old', '01'),
    { ...chapter('new', '1.0'), updatedAt: '2026-12-03' },
    chapter('decimal', '1.10'), chapter('half', '1.5'), chapter('reset', '1', '2'),
    chapter('special', null), chapter('other-special', null), chapter('fr', '3', '1', 'fr'),
  ]);
  assert.equal(chapters.some(row => row.id === 'old'), false);
  assert.equal(chapters.some(row => row.id === 'fr'), false);
  assert.deepEqual(chapters.filter(row => row.number != null).map(row => row.id), ['new', 'decimal', 'half', 'two', 'ten', 'reset']);
  assert.equal(chapters.filter(row => row.number === null).length, 2);
  assert.equal(nextEnglishChapter(chapters, chapter('old', '1')).id, 'decimal');
  assert.equal(nextEnglishChapter(chapters, chapter('ten', '10')).id, 'reset');
});

test('source failures, repeated pages, and truncation never turn into a complete partial index', async () => {
  await assert.rejects(loadEnglishChapters(async page => {
    if (page === 2) throw new Error('offline');
    return { items: [chapter('one', '1')], hasNext: true };
  }), /offline/);
  await assert.rejects(loadEnglishChapters(async () => ({ items: [chapter('one', '1')], hasNext: true })), /repeated/);
  await assert.rejects(loadEnglishChapters(async () => ({ items: [], hasNext: true }), { maxPages: 2 }), /limit/);
  await assert.rejects(loadEnglishChapters(async () => null), /complete/);
});

test('coverage distinguishes missing opening chapters, internal gaps, and an unpublished ending', () => {
  const coverage = chapterCoverage([chapter('two', '2'), chapter('four', '4')], '8');
  assert.deepEqual(coverage.gaps, [{ volume: '', from: 1, to: 1 }, { volume: '', from: 3, to: 3 }]);
  assert.equal(coverage.lastAvailable, 4);
  assert.equal(coverage.expectedLast, 8);
  const reset = chapterCoverage([chapter('ten', '10'), chapter('one', '1', '2')]);
  assert.equal(reset.lastAvailable, 1);
  assert.deepEqual(chapterCoverage([chapter('special', null)]).lastAvailable, null);
});

test('missing volume metadata cannot put chapter 3 ahead of chapter 1 or create a false gap', () => {
  const rows = englishChapters([chapter('three', '3', ''), chapter('one', '1', '1'), chapter('two', '2', '2')]);
  assert.deepEqual(rows.map(row => row.id), ['one', 'two', 'three']);
  assert.deepEqual(chapterCoverage(rows).gaps, []);
});

test('federated title search retains metadata-only titles without duplicating matched editions', () => {
  const hosted = { title: 'Example', type: 'manga', year: '2020', aliases: ['Other name'] };
  const matched = { title: 'Other name', type: 'manga', year: '2020' };
  const missing = { title: 'Another series', type: 'manhwa' };
  assert.deepEqual(mergeSeriesResults([hosted], [matched, missing]), [hosted, missing]);
});
