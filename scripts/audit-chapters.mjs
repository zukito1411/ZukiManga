import { readFile, writeFile } from 'node:fs/promises';
import { chapterCoverage, loadEnglishChapters } from '../src/chapters.js';

const snapshot = JSON.parse(await readFile(new URL('../public/data/catalog.json', import.meta.url)));
const config = JSON.parse(await readFile(new URL('../public/data/reader-config.json', import.meta.url)));
const api = process.env.ZUKIMANGA_READER_URL || config.api;
if (!api) throw new Error('Configure the chapter reader URL before auditing.');
const titles = [...snapshot.dex];
const rows = [];

async function get(path) {
  const response = await fetch(new URL('/api/' + path, api), {
    headers: { Origin: 'https://zukito1411.github.io', 'User-Agent': 'ZukiManga chapter availability audit' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error('Reader returned HTTP ' + response.status);
  return response.json();
}

async function worker() {
  while (titles.length) {
    const title = titles.shift();
    try {
      const chapters = await loadEnglishChapters(page => get('series/' + title.id + '/chapters?page=' + page + '&lang=en'));
      rows.push({ key: title.key, title: title.title, indexComplete: true,
        ...chapterCoverage(chapters, title.lastChapter), englishOnly: chapters.every(row => row.language === 'en') });
    } catch (error) {
      rows.push({ key: title.key, title: title.title, indexComplete: false, error: error.message });
    }
  }
}

await Promise.all([worker(), worker()]);
rows.sort((a, b) => a.title.localeCompare(b.title));
const report = {
  checkedAt: new Date().toISOString(), source: api, scope: 'All bundled MangaDex titles, not every title on the internet',
  summary: { titles: rows.length, indexesLoaded: rows.filter(row => row.indexComplete).length,
    withoutEnglish: rows.filter(row => row.indexComplete && !row.available).length,
    withNumberingGaps: rows.filter(row => row.gaps?.length).length,
    failed: rows.filter(row => !row.indexComplete).length },
  titles: rows,
};
const output = process.argv[2];
if (output) await writeFile(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report.summary, null, 2));
if (output) console.log('Detailed report: ' + output);
if (report.summary.failed) process.exitCode = 1;
