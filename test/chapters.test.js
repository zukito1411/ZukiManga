import assert from 'node:assert/strict';
import test from 'node:test';
import { chapterCoverage, englishChapters, loadEnglishChapters, nextEnglishChapter } from '../src/chapters.js';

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
  const reset = chapterCoverage([chapter('first', '1'), chapter('ten', '10'), chapter('one', '1', '2')]);
  assert.equal(reset.lastAvailable, 1);
  assert.deepEqual(chapterCoverage([chapter('special', null)]).lastAvailable, null);
});

test('a complete index must start at chapter 1 and cover every main chapter through the latest known chapter', () => {
  for (const numbers of [[99, 100], [1, 3], [1, 2, 4, 4.5], [0, 0.5], [1.5, 2]]) {
    assert.equal(chapterCoverage(numbers.map(n => chapter('c' + n, String(n)))).complete, false, numbers.join(','));
  }
  const complete = [chapter('three', '3'), chapter('extra', '1.5'), chapter('one', '1'), chapter('two', '2')];
  assert.equal(chapterCoverage(complete).complete, true);
  assert.equal(chapterCoverage(complete, 4).complete, false);
  assert.equal(chapterCoverage([...complete, { ...chapter('unknown', null), title: 'Unreadable chapter number' }]).complete, false);
  assert.equal(chapterCoverage([...complete, { ...chapter('extra', null), title: 'Bonus story' }]).complete, true);
});

test('volume resets must include earlier volumes and chapter 1 in every volume', () => {
  const rows = [chapter('v1c1', '1'), chapter('v1c2', '2'), chapter('v2c1', '1', '2'), chapter('v2c2', '2', '2')];
  assert.equal(chapterCoverage(rows).complete, true);
  assert.equal(chapterCoverage(rows.filter(row => row.id !== 'v2c1')).complete, false);
  assert.equal(chapterCoverage(rows.filter(row => row.volume === '2')).complete, false);
  assert.equal(chapterCoverage(rows.map(row => row.volume === '2' ? { ...row, volume: '3' } : row)).complete, false);
});

test('missing volume metadata cannot put chapter 3 ahead of chapter 1 or create a false gap', () => {
  const rows = englishChapters([chapter('three', '3', ''), chapter('one', '1', '1'), chapter('two', '2', '2')]);
  assert.deepEqual(rows.map(row => row.id), ['one', 'two', 'three']);
  assert.deepEqual(chapterCoverage(rows).gaps, []);
});

test('consecutive split chapters and named extras do not hide a readable complete index', () => {
 const rows = [1.1, 1.2, 2.1, 2.2, 3].map(n => chapter('c' + n, String(n)));
 rows.push({ ...chapter('note', null), title: "Author's notes" }, { ...chapter('after', null), title: 'Afterword' });
 assert.equal(chapterCoverage(rows).complete, true);
 assert.equal(chapterCoverage(rows.filter(row => row.number !== '1.1')).complete, false);
 assert.equal(chapterCoverage([1.1, 1.3, 2].map(n => chapter('c' + n, String(n)))).complete, false);
 const one = englishChapters([{ ...chapter('single', null), title: 'One-shot' }]);
 assert.equal(chapterCoverage(one).complete, true); assert.equal(one[0].number, '1');
});
