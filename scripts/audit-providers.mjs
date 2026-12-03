import { writeFile } from 'node:fs/promises';
import { createWebSources, sameEdition } from '../reader/web-sources.mjs';
import { chapterCoverage } from '../src/chapters.js';

const agent = 'ZukiManga/1.0 (provider audit; https://github.com/zukito1411/ZukiManga)';
const reader = createWebSources({ fetcher: (url, init) => fetch(url, { ...init, headers: {
  'User-Agent': agent, Referer: new URL(url).origin + '/',
} }) });
const report = { checkedAt: new Date().toISOString(), scope: 'Representative source indexes and sampled chapter images; not every title or image.', titles: [] };
for (const [type, title] of [['manga', 'Naruto'], ['manhwa', 'Solo Leveling'], ['manhua', 'Martial Peak']]) {
  const row = { title, type, provider: 'katana', language: 'en', languageCheck: 'English source catalog' };
  try {
    const result = await reader.search('katana', { query: title, type });
    const candidates = result.items.filter(candidate => sameEdition({ title, type }, candidate));
    if (candidates.length !== 1) throw new Error('No unambiguous title match.');
    const series = await reader.item('katana', candidates[0].id);
    const index = await reader.chapters(series);
    if (!index.length) throw new Error('No English chapter entries.');
    Object.assign(row, { source: series.url, indexLoaded: true, coverage: chapterCoverage(index, series.lastChapter), samples: [] });
    for (const chapter of [...new Set([index[0], index[Math.floor(index.length / 2)], index.at(-1)])]) {
      const material = await reader.chapter(chapter.key, { refresh: true });
      const image = await fetch(material.pages[0], { headers: { 'User-Agent': agent, Referer: 'https://mangakatana.com/' }, signal: AbortSignal.timeout(15000) });
      if (!image.ok) throw new Error('Image HTTP ' + image.status);
      const bytes = new Uint8Array(await image.arrayBuffer());
      if (!(bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)) throw new Error('The sampled response is not a JPEG image.');
      row.samples.push({ number: chapter.number, pages: material.pages.length, sampleImage: 'JPEG', sampleBytes: bytes.length });
    }
  } catch (error) { row.error = error.message; process.exitCode = 1; }
  report.titles.push(row);
}
if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
