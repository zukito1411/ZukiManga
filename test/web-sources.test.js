import assert from 'node:assert/strict';
import test from 'node:test';
import { bestReadingSource, createWebSources, parseSourceChapters, parseSourcePages, parseSourceSearch,
  parseSourceSeries, sameEdition, sourceImage, sourcePath } from '../reader/web-sources.mjs';

const series = { id: '42.example', key: 'pill:42.example', provider: 'pill', title: 'Example', type: 'manga', year: '2022' };
const title = '<h1>Example</h1><div>Type manga</div><div>Year 2022</div><meta name="description" content="A &amp; B">';
const chapter = (number, id = String(number).replace('.', '')) => `<a href="/chapters/42-${id}/example-chapter-${number}">Chapter ${number}</a>`;
const chapterHtml = '<div id="chapters">' + chapter(10) + chapter(1) + chapter(2.5) + chapter(2) + chapter(2, '020') + '</div>';
const page = n => `<picture><img data-src="https://cdn.readdetectiveconan.com/file/mangap/42/1/${n}.jpeg"></picture>`;
const weebId = '01J76XYFD97DRQQKK75FZB7PQH';

test('MangaPill search combines separate title and cover anchors without duplicated alt text', () => {
  const html = '<a href="/manga/42/example"><img data-src="https://cdn.readdetectiveconan.com/file/i/42.jpeg" alt="Example Example"></a>' +
    '<a href="/manga/42/example"><div class="font-black">Example</div><div>Another name</div></a>' +
    '<a href="/search?q=Example&amp;page=2">Next</a>';
  const result = parseSourceSearch('pill', html);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].title, 'Example');
  assert.equal(result.items[0].cover, 'https://cdn.readdetectiveconan.com/file/i/42.jpeg');
  assert.equal(result.hasNext, true);
  assert.equal(parseSourceSeries('pill', series.id, title).description, 'A & B');
});

test('full English source indexes keep decimal chapter order and remove duplicate releases', () => {
  const rows = parseSourceChapters('pill', series, chapterHtml);
  assert.deepEqual(rows.map(row => row.number), ['1', '2', '2.5', '10']);
  assert.ok(rows.every(row => row.language === 'en' && row.pages === null && row.readable));
  assert.ok(rows[0].key.startsWith('source-chapter:pill:42.example:'));
  assert.throws(() => parseSourceChapters('pill', series, '<h1>Unexpected error</h1>'), /could not be read/);
});

test('Weeb Central requires its full index and keeps season resets in order', () => {
  const s = { id: weebId, key: 'weeb:' + weebId, provider: 'weeb' };
  assert.throws(() => parseSourceChapters('weeb', s, '<button>Show All Chapters</button>'), /preview/);
  const link = (suffix, text) => `<div x-data><a href="/chapters/01J76XYFD97DRQQKK75FZB7P${suffix}"><span>${text}</span></a></div>`;
  const rows = parseSourceChapters('weeb', s, link('A1', 'S2 - Episode 1') + link('A2', 'S1 - Episode 2') + link('A3', 'S1 - Episode 1'));
  assert.deepEqual(rows.map(row => [row.volume, row.number]), [['1','1'], ['1','2'], ['2','1']]);
});

test('page manifests reject missing links, unsupported hosts and verification documents', () => {
  assert.equal(parseSourcePages('pill', page(1) + page(2) + '<div>Page 1 / 2</div>').length, 2);
  assert.throws(() => parseSourcePages('pill', page(1) + '<div>Page 1 / 2</div>'), /missing/);
  assert.throws(() => parseSourcePages('pill', page(1) + page(1)), /valid complete/);
  assert.throws(() => parseSourcePages('pill', '<picture><img data-src="https://unrelated.example/1.jpg"></picture>'), /valid complete/);
  assert.throws(() => parseSourcePages('weeb', '<h1>Just a moment</h1><div class="cf-chl-test">'), /verification/);
  assert.deepEqual(parseSourcePages('weeb', '<section x-data="scroll()"><img src="https://temp.compsci88.com/file/1.jpg"></section>'), ['https://temp.compsci88.com/file/1.jpg']);
  assert.equal(sourceImage('http://cdn.readdetectiveconan.com/1.jpeg', 'pill'), '');
  assert.equal(sourceImage(undefined, 'pill'), '');
  assert.equal(sourceImage('', 'pill'), '');
  assert.equal(sourceImage('https://cdn.readdetectiveconan.com.evil.example/1.jpeg', 'pill'), '');
  assert.throws(() => sourcePath('pill', '../escape'), /Invalid/);
});

test('automatic matches reject different editions, years and formats', () => {
  assert.equal(sameEdition(series, { ...series, title: 'EXAMPLE!' }), true);
  assert.equal(sameEdition(series, { ...series, title: 'Example 2' }), false);
  assert.equal(sameEdition(series, { ...series, title: 'Example (Full Color)' }), false);
  assert.equal(sameEdition(series, { ...series, year: '1990' }), false);
  assert.equal(sameEdition(series, { ...series, type: 'manhwa' }), false);
  const all = parseSourceChapters('pill', series, chapter(1) + chapter(2) + chapter(3));
  assert.equal(bestReadingSource([{ series: { key: 'missing' }, chapters: [all[0], all[2]] }, { series, chapters: all }], 3).series.key, series.key);
});

test('on-device alternatives open only verified matching chapter IDs with a complete page list', async () => {
  const seen = [];
  const reader = createWebSources({ interval: 0, resourceUrl: url => 'native:' + url, fetcher: async value => {
    const url = new URL(value); seen.push(url);
    if (url.pathname === '/search') return new Response('<a href="/manga/42/example">Example</a>');
    if (url.pathname === '/manga/42/example') return new Response(title + chapterHtml);
    if (url.pathname === '/chapters/42-2/example-chapter-2') return new Response(page(1) + page(2));
    throw Error('Unexpected request: ' + value);
  } });
  const matches = await reader.alternatives({ ...series, provider: 'kitsu' }, ['pill']);
  assert.equal(matches.choices.length, 1);
  const second = matches.choices[0].chapters[1];
  const result = await reader.chapter(second.key);
  assert.equal(result.current.number, '2');
  assert.equal(result.next.number, '2.5');
  assert.equal(result.pages.length, 2);
  assert.ok(result.pages.every(url => url.startsWith('native:https://')));
  await assert.rejects(reader.chapter('source-chapter:pill:42.example:42-999.example-chapter-999'), /no longer lists/);
  assert.ok(seen.every(url => url.hostname === 'mangapill.com'));
  assert.equal(seen.filter(url => url.pathname === '/manga/42/example').length, 1);
});

test('a blocked optional source reports an error instead of empty successful coverage', async () => {
  const reader = createWebSources({ interval: 0, fetcher: async () => new Response('<h1>Just a moment</h1>', {status:403}) });
  await assert.rejects(reader.search('weeb', { query: 'Example' }), /verification/);
});
