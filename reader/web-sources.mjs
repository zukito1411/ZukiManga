import { chapterCoverage, englishChapters } from '../src/chapters.js';

export const webSources = {
  pill: { name: 'MangaPill', url: 'https://mangapill.com' },
  weeb: { name: 'Weeb Central', url: 'https://weebcentral.com' },
};
const imageHosts = new Set(['mangapill.com', 'cdn.readdetectiveconan.com', 'cdn.readkakegurui.com',
  'weebcentral.com', 'temp.compsci88.com']);
const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', hellip: '…' };
export const decodeHtml = value => String(value ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, key) => {
  if (key[0] !== '#') return entities[key.toLowerCase()] ?? all;
  const code = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});
const inert = html => String(html).replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1\s*>/gi, '');
export const plainText = html => decodeHtml(inert(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
function attrs(fragment) {
  return Object.fromEntries([...fragment.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)]
    .map(([, key, a, b, c]) => [key.toLowerCase(), decodeHtml(a ?? b ?? c)]));
}
function anchors(html) {
  return [...inert(html).matchAll(/<a\b([^>]*?)>([^]*?)<\/a\s*>/gi)]
    .map(([, tag, body]) => ({ ...attrs(tag), body, text: plainText(body) }));
}
function images(html) {
  return [...inert(html).matchAll(/<(?:img|source)\b([^>]*?)>/gi)].map(([, tag]) => attrs(tag));
}
function meta(html, name) {
  return [...html.matchAll(/<meta\b([^>]*?)>/gi)].map(([, tag]) => attrs(tag))
    .find(row => row.property === name || row.name === name)?.content ?? '';
}
function htmlOk(html) {
  if (/just a moment|verify (?:you are|you're) human|cf-chl-|captcha-container/i.test(html))
    throw new Error('The source is asking for browser verification. Try another reading source.');
}
function absolute(value, base) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value, base);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url : null;
  } catch { return null; }
}
export function sourceImage(value, provider) {
  const url = absolute(value, webSources[provider]?.url);
  return url && imageHosts.has(url.hostname) ? url.href : '';
}
export function sourcePath(provider, id, chapter = false) {
  if (provider === 'pill' && /^(?:\d+(?:-\d+)?)\.[a-z0-9][a-z0-9.-]*$/i.test(id)) {
    const dot = id.indexOf('.');
    return '/' + (chapter ? 'chapters' : 'manga') + '/' + id.slice(0, dot) + '/' + id.slice(dot + 1);
  }
  if (provider === 'weeb' && /^[0-9A-HJKMNP-TV-Z]{26}$/.test(id)) return '/' + (chapter ? 'chapters' : 'series') + '/' + id;
  throw new Error('Invalid reading source ID.');
}
function idFromUrl(provider, value, chapter = false) {
  const base = webSources[provider]?.url;
  const url = base && absolute(value, base);
  if (!url || url.origin !== base) return '';
  const match = provider === 'pill'
    ? url.pathname.match(chapter ? /^\/chapters\/(\d+-\d+)\/([a-z0-9][a-z0-9.-]*)\/?$/i : /^\/manga\/(\d+)\/([a-z0-9][a-z0-9.-]*)\/?$/i)
    : url.pathname.match(chapter ? /^\/chapters\/([0-9A-HJKMNP-TV-Z]{26})(?:\/[^/]*)?$/ : /^\/series\/([0-9A-HJKMNP-TV-Z]{26})(?:\/[^/]*)?$/);
  return match ? match.slice(1).join('.') : '';
}
const kind = text => /\bmanhwa\b/i.test(text) ? 'manhwa' : /\bmanhua\b/i.test(text) ? 'manhua' : 'manga';
export const sourceChapterKey = (provider, seriesId, id) => `source-chapter:${provider}:${seriesId}:${id}`;

export function parseSourceSearch(provider, html, { page = 1, type } = {}) {
  htmlOk(html);
  const found = new Map();
  for (const anchor of anchors(html)) {
    const id = idFromUrl(provider, anchor.href);
    if (!id) continue;
    const picture = images(anchor.body)[0];
    const title = plainText(anchor.body.match(/<div\b[^>]*font-black[^>]*>([^]*?)<\/div>/i)?.[1] || '') || anchor.text || picture?.alt || '';
    if (!title || /^(?:read|read now|show details)$/i.test(title)) continue;
    const cover = sourceImage(picture?.['data-src'] || picture?.srcset?.split(/\s|,/)[0] || picture?.src, provider);
    const previous = found.get(id);
    if (!previous || anchor.text || (!previous.cover && cover)) found.set(id, {
      id, key: provider + ':' + id, provider, type: type || kind(title), title,
      aliases: [], year: '', description: '', cover: cover || previous?.cover || '', url: webSources[provider].url + sourcePath(provider, id),
    });
  }
  const items = [...found.values()];
  const hasNext = provider === 'weeb' ? /<button\b[^>]*(?:hx-get|hx-post)/i.test(html)
    : anchors(html).some(row => /\bnext\b/i.test(row.text) || (row.href && Number(new URL(row.href, webSources[provider].url).searchParams.get('page')) > page));
  return { items, total: (page - 1) * 15 + items.length, hasNext, estimated: true };
}

export function parseSourceSeries(provider, id, html) {
  htmlOk(html);
  const title = plainText(html.match(/<h1\b[^>]*>([^]*?)<\/h1>/i)?.[1] ?? '');
  if (!title) throw new Error('The source title page could not be read.');
  const text = plainText(html);
  if (/Adult Content\s*:\s*Yes/i.test(text) || /(?:Genre|Tags)[^]*?\bHentai\b/i.test(text))
    throw new Error('This title is outside the supported catalog.');
  const alternate = html.match(/Associated Name[^]*?<ul\b[^>]*>([^]*?)<\/ul>/i)?.[1];
  const aliases = alternate ? [...alternate.matchAll(/<li\b[^>]*>([^]*?)<\/li>/gi)].map(row => plainText(row[1])) : [];
  const year = text.match(/(?:Released|Year)\s*:?\s*((?:19|20)\d{2})/)?.[1] ?? '';
  const typeText = text.match(/Type\s*:?\s*(Manga|Manhwa|Manhua)\b/i)?.[1] ?? '';
  const picture = images(html).find(row => (row.alt || '').toLowerCase().includes(title.toLowerCase())) || images(html).find(row => sourceImage(row['data-src'] || row.srcset?.split(/\s|,/)[0] || row.src, provider));
  return { id, key: provider + ':' + id, provider, type: kind(typeText), title, aliases, year,
    cover: sourceImage(meta(html, 'og:image') || picture?.['data-src'] || picture?.srcset?.split(/\s|,/)[0] || picture?.src, provider),
    description: meta(html, 'description') || meta(html, 'og:description'),
    status: text.match(/Status\s*:?\s*(Ongoing|Complete|Completed|Publishing|Finished|Hiatus|Canceled)/i)?.[1] ?? '',
    url: webSources[provider].url + sourcePath(provider, id), language: 'en' };
}

export function parseSourceChapters(provider, series, html) {
  htmlOk(html);
  if (provider === 'weeb' && /Show All Chapters/i.test(plainText(html)))
    throw new Error('The source returned a preview instead of its full chapter list.');
  const rows = anchors(html).flatMap(anchor => {
    const id = idFromUrl(provider, anchor.href, true);
    if (!id || (provider === 'pill' && !id.startsWith(series.id.split('.')[0] + '-'))) return [];
    const label = anchor.text;
    const number = label.match(/(?:chapter|episode|ch\.?|ep\.?|#)\s*(\d+(?:\.\d+)?)/i)?.[1] ?? null;
    const volume = label.match(/\b(?:season|s|volume|vol\.?)\s*(\d+)/i)?.[1] ?? '';
    return [{ id, key: sourceChapterKey(provider, series.id, id), seriesKey: series.key,
      title: number ? 'Chapter ' + number + (volume ? ' · Season/volume ' + volume : '') : label,
      number, volume, language: 'en', readable: true, pages: null }];
  });
  if (!rows.length && !/no chapters(?: available| found)?/i.test(plainText(html)))
    throw new Error('The full source chapter list could not be read.');
  return englishChapters(rows);
}

export function parseSourcePages(provider, html) {
  htmlOk(html);
  const containers = provider === 'pill' ? [...inert(html).matchAll(/<picture\b[^>]*>([^]*?)<\/picture>/gi)].map(row => row[1]).join('\n')
    : [...inert(html).matchAll(/<section\b[^>]*x-data=["'][^"']*scroll[^"']*["'][^>]*>([^]*?)<\/section>/gi)].map(row => row[1]).join('\n');
  const candidates = images(containers).filter(row => row['data-src'] || row.src);
  const pages = candidates.map(row => sourceImage(row['data-src'] || row.src, provider));
  if (!pages.length || pages.some(url => !url) || new Set(pages).size !== pages.length || pages.length > 1200)
    throw new Error('The source did not provide a valid complete page list.');
  const declared = [...plainText(html).matchAll(/page\s*\d+\s*\/\s*(\d+)/gi)].map(row => Number(row[1]));
  if (declared.length && Math.max(...declared) !== pages.length)
    throw new Error('Some chapter page links are missing from this source.');
  return pages;
}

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

export function createWebSources({ fetcher = (...args) => fetch(...args), resourceUrl = url => url, interval = 2000 } = {}) {
  const calls = new Map(), next = new Map();
  async function get(url) {
    const existing = calls.get(url);
    if (existing?.until > Date.now()) return existing.promise;
    const host = new URL(url).host;
    const start = Math.max(Date.now(), next.get(host) ?? 0);
    next.set(host, start + interval);
    if (calls.size >= 100) calls.delete(calls.keys().next().value);
    const promise = (async () => {
      if (start > Date.now()) await new Promise(resolve => setTimeout(resolve, start - Date.now()));
      const response = await fetcher(url, { signal: AbortSignal.timeout(12000) });
      const html = await response.text(); htmlOk(html);
      if (!response.ok) throw new Error(webSources[host === 'mangapill.com' ? 'pill' : 'weeb'].name + ' returned HTTP ' + response.status);
      return html;
    })().catch(error => { calls.delete(url); throw error; });
    calls.set(url, { promise, until: Date.now() + 180000 });
    return promise;
  }
  function seriesUrl(provider, id) { return webSources[provider].url + sourcePath(provider, id); }
  async function search(provider, { query = '', page = 1, type, sort = 'popular' } = {}) {
    if (provider === 'pill' && type && type !== 'manga') return { items: [], total: 0, hasNext: false };
    const url = new URL(provider === 'pill' ? '/search' : '/search/data', webSources[provider].url);
    if (provider === 'pill') { url.searchParams.set('q', query); url.searchParams.set('page', page); url.searchParams.set('type', 'manga'); }
    else {
      url.search = new URLSearchParams({ text: query, limit: '15', offset: (page - 1) * 15,
        display_mode: 'Full Display', adult: 'False', sort: query ? 'Best Match' : sort === 'recent' ? 'Latest Updates' : sort === 'title' ? 'Alphabet' : 'Popularity',
        order: sort === 'title' ? 'Ascending' : 'Descending' });
      if (type) url.searchParams.set('included_type', type[0].toUpperCase() + type.slice(1));
    }
    const result = parseSourceSearch(provider, await get(url.href), { page, type });
    result.items = result.items.map(item => ({ ...item, cover: item.cover && resourceUrl(item.cover) }));
    return result;
  }
  async function item(provider, id) {
    const series = parseSourceSeries(provider, id, await get(seriesUrl(provider, id)));
    return { ...series, cover: series.cover && resourceUrl(series.cover) };
  }
  async function chapters(series) {
    const url = series.provider === 'weeb' ? seriesUrl('weeb', series.id) + '/full-chapter-list' : seriesUrl('pill', series.id);
    return parseSourceChapters(series.provider, series, await get(url));
  }
  async function alternatives(original, providers = ['pill']) {
    const queries = [...new Set([original.title, ...(original.aliases ?? [])].filter(Boolean))].slice(0, 3);
    const outcomes = await Promise.allSettled(providers.filter(provider => provider !== original.provider && webSources[provider]).map(async provider => {
      for (const query of queries) {
        const result = await search(provider, { query, type: original.type });
        const matches = result.items.filter(candidate => sameEdition(original, candidate)).slice(0, 3);
        const exact = [];
        for (const candidate of matches) {
          const detail = await item(provider, candidate.id);
          if (sameEdition(original, detail)) exact.push(detail);
        }
        if (exact.length === 1) return { series: exact[0], chapters: await chapters(exact[0]) };
        if (exact.length > 1) return null; // Ambiguous editions require an explicit source choice.
      }
      return null;
    }));
    return { choices: outcomes.flatMap(row => row.status === 'fulfilled' && row.value ? [row.value] : []),
      failed: outcomes.filter(row => row.status === 'rejected').length };
  }
  async function chapter(key) {
    const [prefix, provider, seriesId, chapterId, extra] = key.split(':');
    if (prefix !== 'source-chapter' || extra !== undefined || !webSources[provider]) throw new Error('Invalid chapter.');
    const series = await item(provider, seriesId);
    const index = await chapters(series);
    const current = index.find(row => row.id === chapterId);
    if (!current) throw new Error('This source no longer lists the selected chapter.');
    const url = webSources[provider].url + sourcePath(provider, chapterId, true) + (provider === 'weeb' ? '/images?is_prev=False&reading_style=long_strip' : '');
    const pages = parseSourcePages(provider, await get(url));
    const position = index.indexOf(current);
    const next = index[position + 1];
    return { series, current: { ...current, feedPage: Math.floor(position / 100) + 1 },
      next: next && { ...next, feedPage: Math.floor((position + 1) / 100) + 1 }, pages: pages.map(resourceUrl) };
  }
  return { search, item, chapters, alternatives, chapter };
}
