const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

function numberKey(value) {
  const text = String(value ?? '').trim();
  return /^\d+(?:\.\d+)?$/.test(text) ? String(Number(text)) : text.toLowerCase();
}

export function chapterIdentity(chapter) {
  const number = numberKey(chapter.number);
  return number ? numberKey(chapter.volume) + ':' + number : 'id:' + chapter.id;
}

export function compareChapters(a, b) {
  const compare = (x, y) => /^\d+(?:\.\d+)?$/.test(x ?? '') && /^\d+(?:\.\d+)?$/.test(y ?? '')
    ? Number(x) - Number(y) : natural.compare(x ?? '', y ?? '');
  return compare(a.volume, b.volume) || compare(a.number, b.number) || natural.compare(a.id, b.id);
}

function volumeResets(chapters) {
  const numbers = new Map();
  for (const chapter of chapters) {
    if (!chapter.number || chapter.volume == null || chapter.volume === '') continue;
    const key = numberKey(chapter.number);
    if (!numbers.has(key)) numbers.set(key, new Set());
    numbers.get(key).add(numberKey(chapter.volume));
  }
  return [...numbers.values()].some(volumes => volumes.size > 1);
}

export function englishChapters(chapters) {
  chapters = chapters.filter(chapter => chapter.language === 'en' && chapter.id &&
    ((Number.isInteger(chapter.pages) && chapter.pages > 0) || (chapter.readable === true && chapter.pages === null)));
  if (chapters.length === 1 && !chapters[0].number && /\bone[ -]?shot\b/i.test(chapters[0].title ?? '')) chapters = [{ ...chapters[0], number: '1' }];
  const resets = volumeResets(chapters);
  const editions = new Map();
  for (const chapter of chapters) {
    const key = !resets && chapter.number != null && chapter.number !== '' ? numberKey(chapter.number) : chapterIdentity(chapter);
    const previous = editions.get(key);
    if (!previous || String(chapter.updatedAt ?? '') > String(previous.updatedAt ?? '')) editions.set(key, chapter);
  }
  return [...editions.values()].sort((a, b) => resets ? compareChapters(a, b) : compareChapters({ ...a, volume: '' }, { ...b, volume: '' }));
}

export function chapterCoverage(chapters, expectedLastChapter) {
  const resets = volumeResets(chapters);
  const volumes = new Map();
  let unresolved = 0;
  for (const chapter of chapters) {
    const number = Number(chapter.number);
    if (!/^\d+(?:\.\d+)?$/.test(chapter.number ?? '') || !Number.isFinite(number)) {
      if (!/\b(?:extras?|special|bonus|prologue|epilogue|omake|side stor(?:y|ies)|afterword|foreword|postscript|illustrations?|credits|author[’']?s? notes?|character profiles?|volume covers?)\b/i.test(chapter.title ?? '')) unresolved++;
      continue;
    }
    const volume = resets ? numberKey(chapter.volume) : '';
    if (!volumes.has(volume)) volumes.set(volume, new Set());
    volumes.get(volume).add(number);
  }
  const gaps = [];
  const volumeGaps = [];
  const partGaps = [];
  const namedVolumes = [...new Set(chapters.map(row => row.volume).filter(value => /^\d+$/.test(value ?? '')).map(Number))];
  const firstVolume = namedVolumes.filter(value => value >= 1).sort((a, b) => a - b)[0];
  if (!resets && firstVolume > 1) volumeGaps.push({ from: 1, to: firstVolume - 1 });
  let previousVolume = 0, lastAvailable = null;
  for (const [volume, values] of [...volumes].sort(([a], [b]) => natural.compare(a, b))) {
    if (resets) {
      if (!/^\d+$/.test(volume)) unresolved++;
      else {
        const current = Number(volume);
        if (current > previousVolume + 1) volumeGaps.push({ from: previousVolume + 1, to: current - 1 });
        previousVolume = current;
      }
    }
    const whole = new Set([...values].filter(number => number >= 1 && Number.isInteger(number)));
    const parts = new Map();
    for (const number of values) {
      const main = Math.floor(number), part = Number(String(number).split('.')[1]);
      if (main < 1 || whole.has(main) || !part) continue;
      if (!parts.has(main)) parts.set(main, new Set());
      parts.get(main).add(part);
    }
    for (const [main, values] of parts) {
      const ordered = [...values].sort((a, b) => a - b); let previous = 0;
      for (const part of ordered) {
        if (part > previous + 1) partGaps.push({ volume, chapter: main, from: previous + 1, to: part - 1 });
        previous = part;
      }
      if (ordered[0] === 1 && ordered.length === ordered.at(-1)) whole.add(main);
    }
    const numbers = [...whole].sort((a, b) => a - b);
    const latest = Math.max(...values);
    let previous = 0;
    for (const number of numbers) {
      if (number > previous + 1) gaps.push({ volume, from: previous + 1, to: number - 1 });
      previous = number;
    }
    if (Math.floor(latest) > previous) gaps.push({ volume, from: previous + 1, to: Math.floor(latest) });
    lastAvailable = latest;
  }
  const expected = Number(expectedLastChapter);
  const expectedLast = expectedLastChapter != null && expectedLastChapter !== '' && Number.isFinite(expected) ? expected : null;
  const missingTail = Math.max(0, (expectedLast ?? 0) - (lastAvailable ?? 0));
  return { available: chapters.length, gaps, volumeGaps, partGaps, unresolved, lastAvailable, expectedLast, missingTail,
    complete: lastAvailable >= 1 && !gaps.length && !volumeGaps.length && !partGaps.length && !unresolved && missingTail === 0 };
}

export async function loadEnglishChapters(fetchPage, { maxPages = 100 } = {}) {
  const chapters = [];
  const seenPages = new Set();
  for (let page = 1; page <= maxPages; page++) {
    const feed = await fetchPage(page);
    if (!feed || !Array.isArray(feed.items) || typeof feed.hasNext !== 'boolean') {
      throw new Error('The source did not return a complete English chapter list.');
    }
    const fingerprint = feed.items.map(row => row.id).join(',');
    if (feed.items.length && seenPages.has(fingerprint)) throw new Error('The source repeated a chapter page. Try again.');
    if (feed.items.length) seenPages.add(fingerprint);
    chapters.push(...feed.items);
    if (!feed.hasNext) return englishChapters(chapters);
  }
  throw new Error('The source chapter limit was reached. The chapter list could not be fully loaded.');
}

export function nextEnglishChapter(chapters, current) {
  const identity = chapterIdentity(current);
  let index = chapters.findIndex(row => row.id === current.id || chapterIdentity(row) === identity);
  if (index < 0 && current.number != null) {
    const matches = chapters.filter(row => numberKey(row.number) === numberKey(current.number));
    if (matches.length === 1) index = chapters.indexOf(matches[0]);
  }
  return index >= 0 ? chapters[index + 1] : undefined;
}

export function matchingEnglishChapter(chapters, current, reference = []) {
  const number = numberKey(current.number);
  if (!/^\d+(?:\.\d+)?$/.test(number)) return undefined;
  const matches = chapters.filter(row => row.language === 'en' && numberKey(row.number) === number);
  const volume = numberKey(current.volume);
  const reset = reference.some(row => numberKey(row.number) === number && row.volume && volume && numberKey(row.volume) !== volume);
  if (reset && matches.some(row => !numberKey(row.volume))) return matches.find(row => numberKey(row.volume) === volume);
  if (matches.length === 1) return !volume || !numberKey(matches[0].volume) || numberKey(matches[0].volume) === volume ? matches[0] : undefined;
  const sameVolume = volume ? matches.filter(row => numberKey(row.volume) === volume) : [];
  return sameVolume.length === 1 ? sameVolume[0] : undefined;
}

export function nextChapterGap(current, next) {
  if (!/^\d+(?:\.\d+)?$/.test(current?.number ?? '') || !/^\d+(?:\.\d+)?$/.test(next?.number ?? '')) return null;
  if (current.volume && next.volume && numberKey(current.volume) !== numberKey(next.volume)) return null;
  const from = Math.floor(Number(current.number)) + 1, to = Math.ceil(Number(next.number)) - 1;
  return to >= from ? { from, to } : null;
}
