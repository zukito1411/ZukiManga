import { chapterCoverage } from '../src/chapters.js';

export const webSources = {
  katana: { name: 'MangaKatana', url: 'https://mangakatana.com', formats: ['manga', 'manhwa', 'manhua'], automatic: true },
  pill: { name: 'MangaPill', url: 'https://mangapill.com', formats: ['manga'], automatic: true },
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
  if (provider === 'weeb' && /^[0-9A-HJKMNP-TV-Z]{26}$/.test(id)) return '/' + (chapter ? 'chapters' : 'series') + '/' + id;
  throw new Error('Invalid reading source ID.');
}
export const sourceChapterKey = (provider, seriesId, id) => `source-chapter:${provider}:${seriesId}:${id}`;

function titleKey(value) { return String(value).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); }
export function sameEdition(item, candidate) {
  const names = new Set([item.title, ...(item.aliases ?? [])].map(titleKey).filter(Boolean));
  return (!item.type || item.type === candidate.type) && (!item.year || !candidate.year || item.year === candidate.year) &&
    [candidate.title, ...(candidate.aliases ?? [])].some(name => names.has(titleKey(name)));
}
export function bestReadingSource(choices, expectedLast) {
  const scored = choices.filter(choice => choice.chapters?.length).map(choice => {
    const coverage = chapterCoverage(choice.chapters, expectedLast);
    const missing = coverage.gaps.reduce((sum, gap) => sum + gap.to - gap.from + 1, 0) +
      Math.max(0, (coverage.expectedLast ?? 0) - (coverage.lastAvailable ?? 0));
    return { ...choice, missing };
  });
  return scored.sort((a, b) => a.missing - b.missing || b.chapters.length - a.chapters.length)[0];
}

