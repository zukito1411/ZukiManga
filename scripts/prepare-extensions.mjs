import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const lock = JSON.parse(await readFile('android/extensions.lock.json', 'utf8'));
const dir = resolve('build/extension-packages');
await mkdir(dir, { recursive: true });
for (const entry of lock.extensions) {
  const url = new URL(entry.url);
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || !url.pathname.startsWith('/keiyoushi/extensions/releases/download/'))
    throw new Error('Invalid official extension URL.');
  const path = resolve(dir, entry.provider + '.apk');
  let bytes;
  try { bytes = await readFile(path); } catch {}
  if (!bytes || createHash('sha256').update(bytes).digest('hex') !== entry.sha256) {
    const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error('Could not download ' + entry.name + ': HTTP ' + response.status);
    bytes = Buffer.from(await response.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256) throw new Error('Extension checksum mismatch: ' + entry.name);
    await writeFile(path, bytes);
  }
}
console.log('Verified the pinned official Keiyoushi extension packages.');
