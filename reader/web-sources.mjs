import { chapterCoverage, englishChapters, matchingEnglishChapter } from '../src/chapters.js';
import { decodeHtml, descriptionText, plainText } from '../src/html-text.js';
export { decodeHtml, plainText } from '../src/html-text.js';
import { automaticSources, bestReadingSource, combinedChapters, rankReadingSources, sameEdition, sourceChapterKey, sourcePath, webSources } from './source-contract.mjs';
import { normalizeGenres, selectedGenre } from '../src/genres.js';
export { automaticSources, bestReadingSource, sameEdition, sourceChapterKey, sourcePath, webSources } from './source-contract.mjs';

const imageHosts = new Set(['mangapill.com', 'cdn.readdetectiveconan.com', 'cdn.readkakegurui.com',
  'weebcentral.com', 'temp.compsci88.com', 'mangakatana.com', 'i1.mangakatana.com', 'i2.mangakatana.com', 'i3.mangakatana.com']);
const inert = html => String(html).replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1\s*>/gi, '');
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
  if (/just a moment|attention required.{0,30}cloudflare|verify (?:you are|you're) human|cf-chl-|captcha-container/i.test(html))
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
function idFromUrl(provider, value, chapter = false) {
  const base = webSources[provider]?.url;
  const url = base && absolute(value, base);
  if (!url || url.origin !== base) return '';
  if (provider === 'katana') {
    const match = url.pathname.match(chapter ? /^\/manga\/([a-z0-9][a-z0-9.-]*\.\d+)\/(c\d+(?:\.\d+)?)\/?$/i : /^\/manga\/([a-z0-9][a-z0-9.-]*\.\d+)\/?$/i);
    return match ? match.slice(1).join('.') : '';
  }
  const match = provider === 'pill'
    ? url.pathname.match(chapter ? /^\/chapters\/(\d+-\d+)\/([a-z0-9][a-z0-9.-]*)\/?$/i : /^\/manga\/(\d+)\/([a-z0-9][a-z0-9.-]*)\/?$/i)
    : url.pathname.match(chapter ? /^\/chapters\/([0-9A-HJKMNP-TV-Z]{26})(?:\/[^/]*)?$/ : /^\/series\/([0-9A-HJKMNP-TV-Z]{26})(?:\/[^/]*)?$/);
  return match ? match.slice(1).join('.') : '';
}
const kind = text => /\bmanhwa\b/i.test(text) ? 'manhwa' : /\bmanhua\b/i.test(text) ? 'manhua' : 'manga';

// Only structural data is read from these documents; source HTML and scripts are never executed.
function tree(html) {
  const root = { tag: '', attrs: {}, children: [] }, stack = [root];
  const voidTags = new Set(['img', 'source', 'meta', 'link', 'br', 'hr', 'input', 'area', 'base', 'embed', 'wbr']);
  for (const [token] of inert(html).matchAll(/<\/?[a-z][^>]*>|[^<]+/gi)) {
    if (!token.startsWith('<')) { stack.at(-1).children.push(token); continue; }
    const tag = token.match(/^<\/?([a-z][\w:-]*)/i)?.[1].toLowerCase();
    if (token.startsWith('</')) {
      const index = stack.findLastIndex(node => node.tag === tag);
      if (index > 0) stack.length = index;
    } else {
      const node = { tag, attrs: attrs(token), children: [] };
      stack.at(-1).children.push(node);
      if (!voidTags.has(tag) && !token.endsWith('/>')) stack.push(node);
    }
  }
  return root;
}
function all(node, test) {
  const result = [];
  function visit(current) {
    if (test(current)) result.push(current);
    for (const child of current.children) if (typeof child !== 'string') visit(child);
  }
  if (node) visit(node);
  return result;
}
const find = (node, test) => all(node, test)[0];
const hasClass = (node, name) => (node.attrs.class ?? '').split(/\s+/).includes(name);
const nodeMarkup = node => node ? '<' + (node.tag || 'div') + '>' + node.children.map(child => typeof child === 'string' ? child : nodeMarkup(child)).join('') + '</' + (node.tag || 'div') + '>' : '';
const nodeText = node => plainText(nodeMarkup(node));
const katanaGenres = document => all(find(document, node => hasClass(node, 'genres')), node => node.tag === 'a').map(nodeText);
const supportedKatana = genres => !genres.some(genre => /^(adult|erotica|hentai)$/i.test(genre));

function parseKatanaSeries(id, html) {
  const document = tree(html);
  const title = nodeText(find(document, node => node.tag === 'h1' && hasClass(node, 'heading')));
  if (!title) throw new Error('The source title page could not be read.');
  const info = all(document, node => hasClass(node, 'info')).find(node => find(node, child => child.tag === 'h1' && hasClass(child, 'heading'))) ?? document;
  const genres = katanaGenres(info);
  if (!supportedKatana(genres)) throw new Error('This title is outside the supported catalog.');
  const cover = find(find(document, node => hasClass(node, 'cover')), node => node.tag === 'img');
  const chapterList = find(document, node => hasClass(node, 'chapters'));
  const ending = all(chapterList, node => node.tag === 'a').find(node => /\[END\]/i.test(nodeText(node)));
  return { id, key: 'katana:' + id, provider: 'katana', type: kind(genres.join(' ')), title,
    aliases: nodeText(find(document, node => hasClass(node, 'alt_name'))).split(/\s*[;,]\s*/).filter(Boolean),
    year: '', genres: normalizeGenres(genres), cover: sourceImage(cover?.attrs.src, 'katana'),
    description: descriptionText(nodeMarkup(find(document, node => hasClass(node, 'summary')))),
    creator: all(document, node => hasClass(node, 'author')).map(nodeText).join(', '),
    status: nodeText(find(document, node => hasClass(node, 'status') && hasClass(node, 'value'))),
    lastChapter: ending ? nodeText(ending).match(/chapter\s*(\d+(?:\.\d+)?)/i)?.[1] : null,
    url: webSources.katana.url + sourcePath('katana', id), language: 'en' };
}

function parseKatanaSearch(html, { page, type, filtered = false }) {
  const document = tree(html);
  const heading = find(document, node => node.tag === 'h1' && hasClass(node, 'heading'));
  let items;
  if (heading) {
    const canonical = meta(html, 'og:url') || [...html.matchAll(/<link\b([^>]*)>/gi)].map(([, tag]) => attrs(tag)).find(row => row.rel === 'canonical')?.href;
    const id = idFromUrl('katana', canonical);
    if (!id) throw new Error('The source search returned an unrecognized title.');
    const item = parseKatanaSeries(id, html);
    items = !type || type === item.type ? [item] : [];
  } else {
    const list = find(document, node => node.attrs.id === 'book_list');
    if (!list && !/no (?:results|manga|books)|not found/i.test(nodeText(document)))
      throw new Error('The source catalog could not be read.');
    items = all(list, node => hasClass(node, 'item')).flatMap(card => {
      const title = find(find(card, node => node.tag === 'h3'), node => node.tag === 'a');
      const id = idFromUrl('katana', title?.attrs.href);
      const genres = katanaGenres(card);
      const format = genres.some(value => /^(?:manga|manhwa|manhua)$/i.test(value)) ? kind(genres.join(' ')) : filtered && type ? type : '';
      if (!id || !nodeText(title) || !supportedKatana(genres) || (type && type !== format)) return [];
      return [{ id, key: 'katana:' + id, provider: 'katana', type: format, title: nodeText(title),
        cover: sourceImage(find(card, node => node.tag === 'img')?.attrs.src, 'katana'), aliases: [], year: '', genres: normalizeGenres(genres), description: '',
        url: webSources.katana.url + sourcePath('katana', id), language: 'en' }];
    });
  }
  return { items: [...new Map(items.map(item => [item.id, item])).values()],
    total: items.length, hasNext: Boolean(find(document, node => node.tag === 'a' && hasClass(node, 'next') && hasClass(node, 'page-numbers'))), estimated: true };
}

function parseKatanaPages(html) {
  const scripts = [...html.matchAll(/<script\b[^>]*>([^]*?)<\/script>/gi)].map(row => row[1]);
  const script = scripts.find(value => /data-src['"],\s*[\w$]+/.test(value));
  const name = script?.match(/data-src['"],\s*([\w$]+)/)?.[1];
  const escaped = name?.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const array = escaped && script.match(new RegExp('\\b(?:var|let|const)\\s+' + escaped + '\\s*=\\s*\\[([^\\]]*)\\]'))?.[1];
  const pages = array ? [...array.matchAll(/'([^']*)'/g)].map(row => sourceImage(row[1].replaceAll('\\/', '/'), 'katana')) : [];
  const counts = [...html.matchAll(/\bdata-pages=["'](\d+)["']/g)].map(row => Number(row[1]));
  if (!pages.length || pages.length > 1200 || pages.some(url => !url || !/^https:\/\/i[123]\.mangakatana\.com\//.test(url)) ||
      new Set(pages).size !== pages.length || !counts.length || counts.some(count => count !== pages.length))
    throw new Error('The source did not provide a valid complete page list.');
  return pages;
}

export function parseSourceSearch(provider, html, { page = 1, type, filtered = false } = {}) {
  htmlOk(html);
  if (provider === 'katana') return parseKatanaSearch(html, { page, type, filtered });
  const found = new Map();
  for (const anchor of anchors(html)) {
    const id = idFromUrl(provider, anchor.href);
    if (!id) continue;
    const picture = images(anchor.body)[0];
    const title = plainText(anchor.body.match(/<div\b[^>]*font-black[^>]*>([^]*?)<\/div>/i)?.[1] || '') || anchor.text || plainText(picture?.alt) || '';
    if (!title || /^(?:read|read now|show details)$/i.test(title)) continue;
    const cover = sourceImage(picture?.['data-src'] || picture?.srcset?.split(/\s|,/)[0] || picture?.src, provider);
    const previous = found.get(id);
    if (!previous || anchor.text || (!previous.cover && cover)) found.set(id, {
      id, key: provider + ':' + id, provider, type: type || kind(title), title,
      aliases: [], year: '', genres: [], language: 'en', description: '', cover: cover || previous?.cover || '', url: webSources[provider].url + sourcePath(provider, id),
    });
  }
  const items = [...found.values()];
  const hasNext = provider === 'weeb' ? /<button\b[^>]*(?:hx-get|hx-post)/i.test(html)
    : anchors(html).some(row => /\bnext\b/i.test(row.text) || (row.href && Number(new URL(row.href, webSources[provider].url).searchParams.get('page')) > page));
  return { items, total: (page - 1) * 15 + items.length, hasNext, estimated: true };
}

export function parseSourceSeries(provider, id, html) {
  htmlOk(html);
  if (provider === 'katana') return parseKatanaSeries(id, html);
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
    description: descriptionText(meta(html, 'description') || meta(html, 'og:description')),
    status: text.match(/Status\s*:?\s*(Ongoing|Complete|Completed|Publishing|Finished|Hiatus|Canceled)/i)?.[1] ?? '',
    url: webSources[provider].url + sourcePath(provider, id), language: 'en' };
}

export function parseSourceChapters(provider, series, html) {
  htmlOk(html);
  if (provider === 'weeb' && /Show All Chapters/i.test(plainText(html)))
    throw new Error('The source returned a preview instead of its full chapter list.');
  let chapterAnchors;
  if (provider === 'katana') {
    const document = tree(html);
    const chapterList = find(document, node => hasClass(node, 'chapters'));
    if (!chapterList) throw new Error('The full source chapter list could not be read.');
    chapterAnchors = all(chapterList, node => node.tag === 'a').map(node => ({ href: node.attrs.href, text: nodeText(node) }));
  }
  const rows = (chapterAnchors ?? anchors(html)).flatMap(anchor => {
    const id = idFromUrl(provider, anchor.href, true);
    if (!id || (provider === 'pill' && !id.startsWith(series.id.split('.')[0] + '-')) ||
        (provider === 'katana' && !id.startsWith(series.id + '.c'))) return [];
    const label = anchor.text;
    const number = (provider === 'katana' ? id.match(/\.c(\d+(?:\.\d+)?)$/)?.[1] : null) ??
      label.match(/(?:chapter|episode|ch\.?|ep\.?|#)\s*(\d+(?:\.\d+)?)/i)?.[1] ?? null;
    const volume = label.match(/\b(?:season|s|volume|vol\.?)\s*(\d+)/i)?.[1] ?? '';
    return [{ id, key: sourceChapterKey(provider, series.id, id), seriesKey: series.key,
      title: provider === 'katana' ? label.replace(/^chaprer\b/i, 'Chapter') : number ? 'Chapter ' + number + (volume ? ' · Season/volume ' + volume : '') : label,
      number, volume, language: 'en', readable: true, pages: null }];
  });
  if (!rows.length && !/no chapters(?: available| found)?/i.test(plainText(html)))
    throw new Error('The full source chapter list could not be read.');
  return englishChapters(rows);
}

export function parseSourcePages(provider, html) {
  htmlOk(html);
  if (provider === 'katana') return parseKatanaPages(html);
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

export function createWebSources({ fetcher = (...args) => fetch(...args), resourceUrl = url => url, interval = 250, now = Date.now } = {}) {
  const calls = new Map(), next = new Map(), profiles = new Map(), indexes = new Map(), resolutions = new Map();
  const active = new Map(), waiting = [];
  const put = (map, key, value, size = 100) => { if (map.size >= size) map.delete(map.keys().next().value); map.set(key, value); return value; };
  function drain() {
    for (let at = waiting.length - 1; at >= 0; at--) if (waiting[at].deadline <= now()) waiting.splice(at, 1)[0].reject(Error('Reading request expired.'));
    for (let at = 0; at < waiting.length;) {
      const task = waiting[at];
      if ((active.get(task.host) || 0) >= 2) { at++; continue; }
      waiting.splice(at, 1); active.set(task.host, (active.get(task.host) || 0) + 1);
      Promise.resolve().then(task.work).then(task.resolve, task.reject).finally(() => { active.set(task.host, active.get(task.host) - 1); drain(); });
    }
  }
  async function get(url, { refresh = false, ttl = 180000, deadline = Infinity } = {}) {
    const existing = calls.get(url);
    if (!refresh && existing?.until > now()) return existing.promise;
    const host = new URL(url).host, end = Math.min(deadline, now() + 25000);
    const controller = new AbortController(); let timer;
    const work = async () => {
      if (controller.signal.aborted || now() >= end) throw Error('Reading request expired.');
      const start = Math.max(now(), next.get(host) ?? 0); next.set(host, start + interval);
      if (start > now()) await new Promise(resolve => setTimeout(resolve, start - now()));
      if (controller.signal.aborted || now() >= end) throw Error('Reading request expired.');
      const response = await fetcher(url, { signal: controller.signal });
      const html = await response.text(); htmlOk(html);
      if (!response.ok) throw Error('Reading request unavailable.');
      return html;
    };
    const pending = new Promise((resolve, reject) => { waiting.push({ host, deadline: end, work, resolve, reject }); drain(); });
    const promise = Promise.race([pending, new Promise((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(Error('Reading request timed out.')); }, Math.max(1, end - now()));
    })]).catch(error => { calls.delete(url); throw error; }).finally(() => clearTimeout(timer));
    put(calls, url, { promise, until: now() + ttl }); return promise;
  }
  function remember(value) {
    const prior = profiles.get(value.key) ?? {};
    const reference = ({ readingOptions, alternativeSources, editionKeys, ...row }) => row;
    const result = { ...prior, ...value, type: value.type || prior.type,
      aliases: [...new Set([prior.title, ...(prior.aliases ?? []), value.title, ...(value.aliases ?? [])].filter(Boolean))] };
    for (const field of ['description', 'cover', 'creator', 'year']) if (!result[field] && prior[field]) result[field] = prior[field];
    for (const field of ['readingOptions', 'alternativeSources']) result[field] = [...new Map([...(prior[field] ?? []), ...(value[field] ?? [])].map(row => [row.key, reference(row)])).values()];
    return put(profiles, value.key, result, 150);
  }
  const seriesUrl = (provider, id) => webSources[provider].url + sourcePath(provider, id);
  async function search(provider, { query = '', page = 1, type, genre = '', sort = 'popular', deadline = Infinity } = {}) {
    if (!webSources[provider] || type && !webSources[provider].formats.includes(type)) return { items: [], total: 0, hasNext: false };
    genre = selectedGenre(genre);
    const url = new URL(provider === 'katana' ? (query ? '/page/' + page : '/manga/page/' + page) : provider === 'pill' ? '/search' : '/search/data', webSources[provider].url);
    if (provider === 'katana') {
      if (query) { url.searchParams.set('search', query); url.searchParams.set('search_by', 'book_name'); }
      else {
        url.search = new URLSearchParams({ filter: '1', order: sort === 'title' ? 'az' : sort === 'recent' ? 'latest' : 'numc',
          exclude: 'adult_erotica_hentai' + (type === 'manga' ? '_manhwa_manhua' : ''), include_mode: 'and', chapters: '1' });
        const included = [type !== 'manga' && type, genre].filter(Boolean).map(value => value.replaceAll('-', '_'));
        if (included.length) url.searchParams.set('include', included.join('_'));
      }
    } else if (provider === 'pill') {
      url.searchParams.set('q', query); url.searchParams.set('page', page); url.searchParams.set('type', 'manga');
    } else {
      url.search = new URLSearchParams({ text: query, limit: '15', offset: (page - 1) * 15, display_mode: 'Full Display', adult: 'False',
        sort: query ? 'Best Match' : sort === 'recent' ? 'Latest Updates' : sort === 'title' ? 'Alphabet' : 'Popularity', order: sort === 'title' ? 'Ascending' : 'Descending' });
      if (type) url.searchParams.set('included_type', type[0].toUpperCase() + type.slice(1));
    }
    try {
      const result = parseSourceSearch(provider, await get(url.href, { deadline }), { page, type, filtered: provider === 'katana' && !query });
      result.items = result.items.map(item => remember({ ...item, genres: [...new Set([...(item.genres ?? []), ...(!query && provider === 'katana' && genre ? [genre] : [])])],
        cover: item.cover && resourceUrl(item.cover) }));
      return result;
    } catch (error) { calls.delete(url.href); throw error; }
  }
  async function readIndex(original, { refresh = false, deadline = Infinity } = {}) {
    const { provider, id } = original, key = provider + ':' + id;
    const existing = indexes.get(key);
    if (!refresh && existing?.until > now()) return existing.promise;
    const url = seriesUrl(provider, id);
    const promise = (async () => {
      for (let attempt = 0; attempt < 2 && now() < deadline; attempt++) {
        try {
          const html = await get(url, { refresh: refresh || attempt > 0, deadline });
          const detail = parseSourceSeries(provider, id, html);
          const chapters = parseSourceChapters(provider, detail, provider === 'weeb' ? await get(url + '/full-chapter-list', { refresh, deadline }) : html);
          const series = remember({ ...detail, cover: detail.cover && resourceUrl(detail.cover), chapterAvailability: 'indexed',
            chapterCoverage: chapterCoverage(chapters, detail.lastChapter), availableChapters: chapters.length });
          if (chapters.length) return { series, chapters };
          calls.delete(url);
          if (attempt) return { series, chapters };
        } catch (error) { calls.delete(url); if (attempt || now() >= deadline) throw error; }
      }
      throw Error('Reading index unavailable.');
    })().then(value => { if (!value.chapters.length) indexes.delete(key); return value; }).catch(error => { indexes.delete(key); throw error; });
    put(indexes, key, { promise, until: now() + 180000 }); return promise;
  }
  async function item(provider, id) { return (await readIndex({ provider, id })).series; }
  async function chapters(series) { return (await readIndex(series)).chapters; }
  async function available(original, options) {
    try { const value = await readIndex(original, options); return value.chapters.length ? value : null; } catch { return null; }
  }
  async function alternatives(original, providers = automaticSources(original.type), { deadline = now() + 18000 } = {}) {
    const queries = [...new Set([original.title, ...(original.aliases ?? [])].filter(Boolean))].slice(0, 2);
    const outcomes = await Promise.allSettled(providers.filter(provider => provider !== original.provider && webSources[provider]).map(async provider => {
      for (const query of queries) {
        if (now() >= deadline) return null;
        const result = await search(provider, { query, deadline });
        const matches = result.items.filter(candidate => sameEdition(original, candidate)).slice(0, 3);
        const exact = (await Promise.all(matches.map(candidate => available(candidate, { deadline })))).filter(value => value && sameEdition(original, value.series));
        if (exact.length === 1) return exact[0];
        if (exact.length > 1) return null;
      }
      return null;
    }));
    return { choices: outcomes.flatMap(row => row.status === 'fulfilled' && row.value ? [row.value] : []), failed: outcomes.filter(row => row.status === 'rejected').length };
  }
  function readingResult(choices, original) {
    const expected = Math.max(0, Number(original.lastChapter) || 0, Number(original.chapterCoverage?.lastAvailable) || 0);
    const ordered = rankReadingSources(choices, expected), chapters = combinedChapters(ordered);
    const series = remember({ ...ordered[0].series, chapterCoverage: chapterCoverage(chapters, Math.max(expected, ...ordered.map(value => value.latest))),
      availableChapters: chapters.length, readingOptions: ordered.map(value => value.series), editionKeys: ordered.map(value => value.series.key) });
    return { series, chapters, choices: ordered };
  }
  async function resolve(original, { discover = false, refresh = false, deadline = now() + 45000, onUpdate } = {}) {
    original = remember(original);
    const existing = resolutions.get(original.key);
    if (!discover && !refresh && existing?.until > now()) { onUpdate?.(existing.value); return existing.value; }
    const candidates = [original, ...(original.readingOptions ?? []), ...(original.alternativeSources ?? [])].filter(value => webSources[value.provider]);
    const choices = [];
    const publish = () => {
      const result = readingResult(choices, original);
      put(resolutions, original.key, { value: result, until: now() + 180000 });
      for (const choice of choices) put(resolutions, choice.series.key, { value: result, until: now() + 180000 });
      onUpdate?.(result); return result;
    };
    for (const candidate of new Map(candidates.map(value => [value.key, value])).values()) {
      const value = await available(candidate, { refresh, deadline });
      if (value && (value.series.key === original.key || sameEdition(original, value.series))) choices.push(value);
      if (choices.length && !discover) break;
    }
    const current = choices.length ? publish() : null;
    if (!discover && current?.series.chapterCoverage.complete) return current;
    const repair = async () => {
      const checked = new Set(choices.map(value => value.series.provider));
      const extra = await alternatives(current?.series ?? original, automaticSources(original.type).filter(provider => !checked.has(provider)), { deadline: Math.min(deadline, now() + 18000) });
      choices.push(...extra.choices);
      if (!choices.length) throw Error('Reading index unavailable.');
      return publish();
    };
    if (current && !discover && onUpdate) { repair().catch(() => {}); return current; }
    return repair();
  }
  async function openChapter(key, { refresh = false } = {}) {
    const [prefix, provider, seriesId, chapterId, extra] = String(key).split(':');
    if (prefix !== 'source-chapter' || extra !== undefined || !webSources[provider]) throw Error('Invalid chapter.');
    sourcePath(provider, seriesId); sourcePath(provider, chapterId, true);
    const { series, chapters: index } = await readIndex({ provider, id: seriesId });
    const current = index.find(row => row.id === chapterId);
    if (!current) { const error = Error('This source no longer lists the selected chapter.'); error.invalidChapter = true; throw error; }
    const url = webSources[provider].url + sourcePath(provider, chapterId, true) + (provider === 'weeb' ? '/images?is_prev=False&reading_style=long_strip' : '');
    let pages;
    try {
      const html = await get(url, { refresh, ttl: provider === 'katana' ? 30000 : 180000 });
      const canonical = meta(html, 'og:url') || [...html.matchAll(/<link\b([^>]*)>/gi)].map(([, tag]) => attrs(tag)).find(row => row.rel === 'canonical')?.href;
      if (canonical && idFromUrl(provider, canonical, true) !== current.id) throw Error('The source returned a different chapter.');
      pages = parseSourcePages(provider, html).map(resourceUrl);
    } catch (error) { calls.delete(url); throw error; }
    const unified = resolutions.get(series.key), all = unified?.until > now() ? unified.value.chapters : index;
    const logical = matchingEnglishChapter(all, current, index) ?? current, position = all.findIndex(row => row.key === logical.key);
    const next = all[position + 1];
    return { series: unified?.until > now() ? unified.value.series : series, current: { ...current, feedPage: Math.floor(position / 100) + 1 },
      next: next && { ...next, feedPage: Math.floor((position + 1) / 100) + 1 }, pages, index: all };
  }
  async function fallbackChapter(original, current, { exclude = [], index = [] } = {}) {
    const resolved = await resolve(original, { discover: true });
    for (const choice of resolved.choices.filter(value => !exclude.includes(value.series.provider))) {
      const match = matchingEnglishChapter(choice.chapters, current, index);
      if (match) try { return await openChapter(match.key, { refresh: true }); } catch { /* Try the remaining matching edition. */ }
    }
    throw Error('Matching chapter unavailable.');
  }
  async function chapter(key, options = {}) {
    try { return await openChapter(key, options); }
    catch (error) {
      if (error.invalidChapter && !options.hint) throw error;
      const [, provider, seriesId, chapterId] = String(key).split(':'), known = profiles.get(provider + ':' + seriesId);
      const original = known ?? (options.hint?.title ? { ...options.hint, key: provider + ':' + seriesId, provider, id: seriesId,
        title: options.hint.title.replace(/\s+·\s+(?:chapter|episode|ch\.?)[\s\S]*$/i, ''), language: 'en' } : null);
      const number = sourcePath(provider, chapterId, true).match(/(?:chapter[-\s]*|\.c)(\d+(?:\.\d+)?)/i)?.[1] ?? options.hint?.title?.match(/(?:chapter|episode|ch\.?)\s*(\d+(?:\.\d+)?)/i)?.[1];
      if (!original || !number) throw error;
      try { return await fallbackChapter(original, { number, volume: '', language: 'en' }, { exclude: [provider] }); } catch { throw error; }
    }
  }
  return { search, item, chapters, alternatives, available, resolve, chapter, fallbackChapter, remember, healthy: () => true };
}
