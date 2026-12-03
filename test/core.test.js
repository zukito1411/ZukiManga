import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { archiveItem, archivePages, archiveSearchUrl, httpsUrl, indexPage, kitsuItem } from '../src/catalog.js';
import { readImport, readZip } from '../src/import.js';
import { episodeItem } from '../src/episodes.js';

test('the series catalog recognizes supported formats and excludes mature results', () => {
  const entry = { id: '54114', attributes: { canonicalTitle: 'Solo Leveling', subtype: 'manhwa', ageRating: 'PG', titles: { en: 'Solo Leveling' } } };
  const item = kitsuItem(entry);
  assert.equal(item.key, 'kitsu:54114');
  assert.equal(item.type, 'manhwa');
  assert.equal(kitsuItem({ ...entry, attributes: { ...entry.attributes, subtype: 'novel' } }), null);
  assert.equal(kitsuItem({ ...entry, attributes: { ...entry.attributes, ageRating: 'R18' } }), null);
  assert.equal(httpsUrl('javascript:alert(1)'), '');
});

test('independently indexed categories keep the last page and ordering', () => {
  const items = [
    { title: 'Zeta', type: 'manhua', year: '2020' },
    { title: 'Alpha', aliases: ['Homeward'], type: 'manhua', year: '2022' },
    { title: 'Beta', type: 'manga', year: '2008' },
  ];
  const page = indexPage(items, { type: 'manhua', page: 2, size: 1, sort: 'title' });
  assert.deepEqual(page, { items: [items[0]], hasNext: false, total: 2 });
  assert.deepEqual(indexPage(items, { query: 'homeWARD' }).items, [items[1]]);
});

test('archive searches keep their public-domain filter and quote title terms', () => {
  const url = new URL(archiveSearchUrl({ query: 'Mr. Scarlet', page: 3, size: 12 }));
  assert.match(url.searchParams.get('q'), /collection:comics.*licenseurl:.*title:\("Mr" AND "Scarlet"\)/);
  assert.equal(url.searchParams.get('page'), '3');
  assert.equal(archiveItem({ identifier: 'a-comic', title: 'Example' }), null);
  assert.equal(archiveItem({ identifier: 'a-comic', title: 'Example', rights: 'Not public domain' }), null);
  assert.equal(archiveItem({ identifier: 'a-comic', title: 'Example', rights: 'Public domain', date: '1941', language: 'eng' }).key, 'archive:a-comic');
  assert.equal(archiveItem({ identifier: 'a-comic', title: 'Example', rights: 'Public domain', date: '2019', language: 'eng' }), null);
  assert.match(url.searchParams.get('q'), /language:\(eng OR en OR English\)/);
  assert.equal(archiveItem({ identifier: 'a-comic', title: 'Example', rights: 'Public domain', date: '1941', language: 'fre' }), null);
  assert.equal(archiveItem({ identifier: 'a-comic', title: 'Example', rights: 'Public domain', date: '1941' }), null);
});

test('the Archive reader uses the public scan file count and leaves restricted items alone', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    const restricted = url.endsWith('/restricted');
    return Response.json({
      server: 'ia601603.us.archive.org',
      dir: '/14/items/' + url.split('/').at(-1),
      metadata: { title: 'Example comic', date: '1941', rights: 'Public domain', language: 'eng', 'access-restricted-item': restricted ? 'true' : undefined },
      files: [{ format: 'Single Page Processed JP2 ZIP', filecount: '3' }],
    });
  });
  const pages = await archivePages({ id: 'small-scan' });
  assert.equal(pages.length, 3);
  assert.equal(new URL(pages[0]).searchParams.get('page'), 'n0');
  assert.equal(new URL(pages[2]).searchParams.get('page'), 'n2');
  assert.equal(await archivePages({ id: 'restricted' }), null);
});

function zip(items) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, raw, method = 0, size] of items) {
    const filename = Buffer.from(name);
    const bytes = Buffer.from(raw);
    const packed = method === 8 ? deflateRawSync(bytes) : bytes;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(size ?? bytes.length, 22);
    local.writeUInt16LE(filename.length, 26);
    locals.push(local, filename, packed);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(method, 10);
    record.writeUInt32LE(packed.length, 20);
    record.writeUInt32LE(size ?? bytes.length, 24);
    record.writeUInt16LE(filename.length, 28);
    record.writeUInt32LE(offset, 42);
    central.push(record, filename);
    offset += local.length + filename.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(items.length, 8);
  end.writeUInt16LE(items.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Uint8Array.from(Buffer.concat([...locals, directory, end])).buffer;
}

test('CBZ files decode stored and deflated pages in filename order', async () => {
  const pages = await readZip(zip([
    ['volume/10.png', 'tenth', 8],
    ['volume/2.jpg', 'second'],
    ['__MACOSX/0.png', 'ignored'],
    ['info.txt', 'ignored'],
  ]));
  assert.deepEqual(pages.map(page => page.type), ['image/jpeg', 'image/png']);
  assert.deepEqual(await Promise.all(pages.map(page => page.text())), ['second', 'tenth']);
});

test('malformed and expanding archives are rejected', async () => {
  await assert.rejects(readZip(new ArrayBuffer(2)), /incomplete/);
  await assert.rejects(readZip(zip([['frame.png', 'five bytes', 8, 2]])), /exceeds/);
  await assert.rejects(readZip(zip([['image.constructor', 'ignored']])), /No supported/);
});

test('image imports keep the same natural order without changing input files', async () => {
  const found = await readImport([new File(['ten'], '10.jpeg'), new File(['two'], '2.png')]);
  assert.deepEqual(await Promise.all(found.pages.map(page => page.text())), ['two', 'ten']);
  await assert.rejects(readImport([new File(['x'], 'cover.svg')]), /Choose images/);
});

test('webcomic episodes keep the documented credits page and page numbering', () => {
  const episode = episodeItem({ name: 'ep01_Potion-of-Flight', total_pages: 4 });
  assert.equal(episode.pages.length, 5);
  assert.match(episode.pages[0], /E01P00\.jpg$/);
  assert.match(episode.pages[4], /E01P04\.jpg$/);
  assert.equal(episodeItem({ name: '../invalid', total_pages: 4 }), null);
});
