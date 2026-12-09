import { chapterCoverage, englishChapters } from '../src/chapters.js';

export const webSources = {
  katana: { name: 'MangaKatana', url: 'https://mangakatana.com', formats: ['manga', 'manhwa', 'manhua'], automatic: true },
  pill: { name: 'MangaPill', url: 'https://mangapill.com', formats: ['manga'], automatic: true },
  mread: { name: 'MangaRead', url: 'https://www.mangaread.org', formats: ['manga', 'manhwa', 'manhua'], automatic: true },
  plus: { name: 'ManhuaPlus', url: 'https://manhuaplus.com', formats: ['manhua', 'manhwa'], automatic: true },
  weeb: { name: 'Weeb Central', url: 'https://weebcentral.com', formats: ['manga', 'manhwa', 'manhua'], automatic: false },
};
export const automaticSources = type => Object.keys(webSources).filter(id => webSources[id].automatic && (!type || webSources[id].formats.includes(type)));
export function sourcePath(provider, id, chapter = false) {
  if (provider === 'katana') {
    const match = String(id).match(chapter ? /^([a-z0-9][a-z0-9.-]*\.\d+)\.(c\d+(?:\.\d+)?)$/i : /^([a-z0-9][a-z0-9.-]*\.\d+)$/i);
    if (match) return '/manga/' + match[1] + (chapter ? '/' + match[2] : '');
    throw new Error('Invalid reading source ID.');
  }
  if (provider === 'pill' && /^(?:\d+(?:-\d+)?)\.[a-z0-9][a-z0-9.-]*$/i.test(id)) {
    const dot = id.indexOf('.');
    return '/' + (chapter ? 'chapters' : 'manga') + '/' + id.slice(0, dot) + '/' + id.slice(dot + 1);
  }
  if (['mread', 'plus'].includes(provider)) {
    const match = String(id).match(chapter ? /^([a-z0-9][a-z0-9-]*)~([a-z0-9][a-z0-9.-]*)$/i : /^([a-z0-9][a-z0-9-]*)$/i);
    if (match) return '/manga/' + match[1] + '/' + (chapter ? match[2] + '/' : '');
    throw new Error('Invalid reading source ID.');
  }
  if (provider === 'weeb' && /^[0-9A-HJKMNP-TV-Z]{26}$/.test(id)) return '/' + (chapter ? 'chapters' : 'series') + '/' + id;
  throw new Error('Invalid reading source ID.');
}
export const sourceChapterKey = (provider, seriesId, id) => `source-chapter:${provider}:${seriesId}:${id}`;

function titleKey(value) { return String(value).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); }
export function exactTitleMatch(query) {
  const key = titleKey(query ?? '');
  return item => Boolean(key) && [item.title, ...(item.aliases ?? [])].some(name => titleKey(name) === key);
}

export function exactTitleOrder(matches) {
  return (a, b) => Number(matches(b)) - Number(matches(a));
}

export function sameEdition(item, candidate) {
  const names = new Set([item.title, ...(item.aliases ?? [])].map(titleKey).filter(Boolean));
  const variant = title => [...String(title).toLowerCase().matchAll(/full[- ]?colou?r|colou?red|webtoon|remake|reboot|one[- ]?shot/g)].map(value => value[0].replace(/[- ]/g, '')).sort().join(':');
  return variant(item.title) === variant(candidate.title) && (!item.type || !candidate.type || item.type === candidate.type) && (!item.year || !candidate.year || item.year === candidate.year) &&
    [candidate.title, ...(candidate.aliases ?? [])].some(name => names.has(titleKey(name)));
}
export function rankReadingSources(choices, expectedLast) {
  const valid = choices.filter(choice => choice.chapters?.length);
  const latest = Math.max(Number(expectedLast) || 0, ...valid.map(choice => chapterCoverage(choice.chapters).lastAvailable ?? 0));
  return valid.map(choice => {
    const coverage = chapterCoverage(choice.chapters, latest || undefined);
    const missing = coverage.gaps.reduce((sum, gap) => sum + gap.to - gap.from + 1, 0) +
      [...coverage.volumeGaps, ...coverage.partGaps].reduce((sum, gap) => sum + gap.to - gap.from + 1, 0) + coverage.unresolved + coverage.missingTail;
    return { ...choice, missing, latest: coverage.lastAvailable ?? 0 };
  }).sort((a, b) => a.missing - b.missing || b.latest - a.latest || b.chapters.length - a.chapters.length || a.series.key.localeCompare(b.series.key));
}
export const bestReadingSource = (choices, expectedLast) => rankReadingSources(choices, expectedLast)[0];

export function combinedChapters(choices) {
  const ordered = rankReadingSources(choices);
  if (!ordered.length) return [];
  // Season resets cannot safely be stitched across providers with different volume metadata.
  const hasReset = rows => {
    const volumes = new Map();
    for (const row of rows) {
      if (row.number == null || !row.volume) continue;
      const previous = volumes.get(row.number);
      if (previous && previous !== row.volume) return true;
      volumes.set(row.number, row.volume);
    }
    return false;
  };
  if (ordered.some(choice => hasReset(choice.chapters))) return ordered[0].chapters;
  const rows = new Map();
  for (const choice of ordered) for (const row of choice.chapters) {
    const id = row.number != null && row.number !== '' ? 'number:' + Number(row.number) : 'special:' + titleKey(row.title);
    if (!rows.has(id)) rows.set(id, row);
  }
  return englishChapters([...rows.values()]);
}
