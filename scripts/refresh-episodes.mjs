import { writeFile } from 'node:fs/promises';
import { episodeItem } from '../src/episodes.js';

const response = await fetch('https://www.peppercarrot.com/0_sources/episodes.json', {
  headers: { 'User-Agent': 'ZukiManga catalog index (github.com/zukito1411/ZukiManga)' },
  signal: AbortSignal.timeout(15000),
});
if (!response.ok) throw new Error('Pepper&Carrot catalog returned ' + response.status);
const rows = (await response.json())
  .filter(entry => entry.translated_languages?.includes('en'))
  .map(({ name, total_pages }) => ({ name, total_pages }))
  .filter(episodeItem)
  .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
if (!rows.length) throw new Error('Pepper&Carrot English catalog is empty.');
await writeFile(new URL('../public/data/peppercarrot.json', import.meta.url), JSON.stringify(rows) + '\n');
console.log('Pepper&Carrot:', rows.length, 'English episodes.');
