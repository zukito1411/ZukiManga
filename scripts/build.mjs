import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { readerOrigin } from '../src/reader-config.js';

const configured = JSON.parse(await readFile('public/data/reader-config.json', 'utf8')).api;
const reader = readerOrigin(process.env.ZUKIMANGA_READER_URL ?? configured, {
  required: process.env.ZUKIMANGA_REQUIRE_READER === '1',
});
const dist = resolve('dist');
await rm(dist, { force: true, recursive: true });
await mkdir(dist, { recursive: true });
await cp('public', dist, { recursive: true });
await cp('src', resolve(dist, 'src'), { recursive: true });
await mkdir(resolve(dist, 'reader'), { recursive: true });
await cp('reader/web-sources.mjs', resolve(dist, 'reader/web-sources.mjs'));
await cp('index.html', resolve(dist, 'index.html'));
await writeFile(resolve(dist, 'data/reader-config.json'), JSON.stringify({ api: reader }) + '\n');
const files = (await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile() && entry.name !== 'sw.js')
  .map(entry => './' + resolve(entry.parentPath, entry.name).slice(dist.length + 1).replaceAll('\\', '/')).sort();
const manifest = JSON.parse(await readFile('public/manifest.webmanifest', 'utf8'));
for (const icon of manifest.icons) {
  if (!files.includes('./' + icon.src)) throw new Error('Missing manifest icon ' + icon.src);
}
const version = createHash('sha256');
for (const file of files) { version.update(file); version.update(await readFile(resolve(dist, file))); }
const template = await readFile('public/sw.js', 'utf8');
version.update(template);
const id = version.digest('hex').slice(0, 16);
const worker = template
  .replace('__BUILD__', id)
  .replace('__ASSETS__', JSON.stringify(files));
await writeFile(resolve(dist, 'sw.js'), worker);
await writeFile(resolve(dist, '.nojekyll'), '');
console.log('Built ZukiManga ' + id + ' (' + files.length + ' cached assets).');
