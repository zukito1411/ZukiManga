const LIMIT = 200 * 1024 * 1024;
const PAGE_LIMIT = 35 * 1024 * 1024;
const MAX_PAGES = 800;
const imageType = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

function contentType(name) {
  const extension = name.split('.').at(-1)?.toLowerCase();
  return Object.hasOwn(imageType, extension) ? imageType[extension] : '';
}

function imageName(name) {
  return contentType(name) && !name.split('/').some(part => part.startsWith('.') || part === '__MACOSX');
}

export async function readImport(files) {
  if (!files.length) throw new Error('Choose a CBZ, ZIP, or a set of images.');
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (total > LIMIT) throw new Error('Choose files under 200 MB in total.');
  if (files.length === 1 && /\.(?:cbz|zip)$/i.test(files[0].name)) {
    return { title: files[0].name.replace(/\.[^.]+$/, ''), pages: await readZip(await files[0].arrayBuffer()) };
  }
  if (files.length > MAX_PAGES) throw new Error('Choose at most 800 pages per volume.');
  if (files.some(file => !imageName(file.name) || file.size > PAGE_LIMIT)) {
    throw new Error('Choose images smaller than 35 MB each, or one CBZ or ZIP archive.');
  }
  const sorted = files.toSorted((a, b) => natural.compare(a.name, b.name));
  return {
    title: files.length === 1 ? files[0].name.replace(/\.[^.]+$/, '') : 'Imported comic',
    pages: sorted.map(file => new Blob([file], { type: contentType(file.name) })),
  };
}

export async function readZip(buffer) {
  const view = new DataView(buffer);
  const u16 = pos => view.getUint16(pos, true);
  const u32 = pos => view.getUint32(pos, true);
  let end = buffer.byteLength - 22;
  const earliest = Math.max(0, end - 65535);
  while (end >= earliest && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== buffer.byteLength)) end--;
  if (end < earliest) throw new Error('The archive is incomplete or has an unsupported format.');

  const entries = u16(end + 10);
  const centralEnd = u32(end + 16) + u32(end + 12);
  let cursor = u32(end + 16);
  if (u16(end + 4) || u16(end + 6) || entries > 5000 || centralEnd > end) {
    throw new Error('Multi-part and oversized archives are unsupported.');
  }

  const records = [];
  let expanded = 0;
  for (let index = 0; index < entries; index++) {
    if (cursor + 46 > centralEnd || u32(cursor) !== 0x02014b50) throw new Error('The archive directory is damaged.');
    const nameLength = u16(cursor + 28);
    const next = cursor + 46 + nameLength + u16(cursor + 30) + u16(cursor + 32);
    if (next > centralEnd) throw new Error('The archive directory is incomplete.');
    const name = new TextDecoder().decode(new Uint8Array(buffer, cursor + 46, nameLength));
    if (imageName(name)) {
      const flags = u16(cursor + 8);
      const method = u16(cursor + 10);
      const packed = u32(cursor + 20);
      const size = u32(cursor + 24);
      const offset = u32(cursor + 42);
      expanded += size;
      if (flags & 1 || ![0, 8].includes(method)) throw new Error('Encrypted archives or unsupported compression cannot be read.');
      if (!size || size > PAGE_LIMIT || expanded > LIMIT || records.length >= MAX_PAGES) {
        throw new Error('The archive expands beyond the page or size limit.');
      }
      if (offset + 30 > centralEnd || u32(offset) !== 0x04034b50) throw new Error('A page header is missing.');
      const start = offset + 30 + u16(offset + 26) + u16(offset + 28);
      if (start + packed > u32(end + 16)) throw new Error('A page is incomplete.');
      records.push({ name, method, size, bytes: new Uint8Array(buffer, start, packed) });
    }
    cursor = next;
  }

  if (!records.length) throw new Error('No supported comic pages were found in the archive.');
  const pages = [];
  for (const { name, method, size, bytes } of records.sort((a, b) => natural.compare(a.name, b.name))) {
    const type = contentType(name);
    if (!method) {
      if (bytes.length !== size) throw new Error('An archive page has an incorrect size.');
      pages.push(new Blob([bytes], { type }));
      continue;
    }
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const parts = [];
    let written = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        written += value.length;
        if (written > size) {
          await reader.cancel();
          throw new Error('An archive page exceeds its declared size.');
        }
        parts.push(value);
      }
      if (written !== size) throw new Error('An archive page is incomplete.');
      pages.push(new Blob(parts, { type }));
    } finally {
      reader.releaseLock();
    }
  }
  return pages;
}
