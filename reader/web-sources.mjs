import { chapterCoverage, englishChapters, matchingEnglishChapter } from '../src/chapters.js';
import { decodeHtml, descriptionText, plainText } from '../src/html-text.js';
export { decodeHtml, plainText } from '../src/html-text.js';
import { automaticSources, bestReadingSource, combinedChapters, rankReadingSources, sameEdition, sourceChapterKey, sourcePath, webSources } from './source-contract.mjs';
import { genres as genreLabels, matchesGenre, normalizeGenres, selectedGenre } from '../src/genres.js';
export { automaticSources, bestReadingSource, sameEdition, sourceChapterKey, sourcePath, webSources } from './source-contract.mjs';

const imageHosts = new Set(['mangapill.com', 'cdn.readdetectiveconan.com', 'cdn.readkakegurui.com',
  'weebcentral.com', 'temp.compsci88.com', 'mangakatana.com', 'i1.mangakatana.com', 'i2.mangakatana.com', 'i3.mangakatana.com', 'www.mangaread.org', 'mangaread.org', 'manhuaplus.com', 'manhuaplus.top']);
const madara = provider => ['mread', 'plus'].includes(provider);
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
const linked = (html, rel) => [...html.matchAll(/<link\b([^>]*)>/gi)]
  .map(([, tag]) => attrs(tag)).find(row => row.rel === rel)?.href;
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
  return url && (imageHosts.has(url.hostname) || provider === 'plus' && /^[a-z0-9-]+\.files\.wordpress\.com$/.test(url.hostname)) ? url.href : '';
}
function idFromUrl(provider, value, chapter = false) {
  const base = webSources[provider]?.url;
  const url = base && absolute(value, base);
  if (!url || (url.origin !== base && !(provider === 'plus' && url.origin === 'https://manhuaplus.top') && !(provider === 'mread' && url.origin === 'https://mangaread.org'))) return '';
  if (madara(provider)) {
    const match = url.pathname.match(chapter ? /^\/manga\/([a-z0-9][a-z0-9-]*)\/([a-z0-9][a-z0-9.-]*)\/?$/i : /^\/manga\/([a-z0-9][a-z0-9-]*)\/?$/i);
    return match ? match.slice(1).join('~') : '';
  }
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
function find(node, test) {
  if (!node || test(node)) return node;
  for (const child of node.children) {
    if (typeof child === 'string') continue;
    const match = find(child, test);
    if (match) return match;
  }
}
const hasClass = (node, name) => (node.attrs.class ?? '').split(/\s+/).includes(name);
const nodeMarkup = node => node ? '<' + (node.tag || 'div') + '>' + node.children.map(child => typeof child === 'string' ? child : nodeMarkup(child)).join('') + '</' + (node.tag || 'div') + '>' : '';
const nodeText = node => plainText(nodeMarkup(node));
const katanaGenres = document => all(find(document, node => hasClass(node, 'genres')), node => node.tag === 'a').map(nodeText);
const supportedKatana = genres => !genres.some(genre => /^(adult|erotica|hentai)$/i.test(genre));
const katanaUpdate = node => Date.parse(nodeText(find(node, child => hasClass(child, 'update_time')))) || 0;

function parseKatanaSeries(id, document) {
  const title = nodeText(find(document, node => node.tag === 'h1' && hasClass(node, 'heading')));
  if (!title) throw new Error('The source title page could not be read.');
  const info = all(document, node => hasClass(node, 'info')).find(node => find(node, child => child.tag === 'h1' && hasClass(child, 'heading'))) ?? document;
  const genres = katanaGenres(info);
  if (genres.some(value => /^manhwa$/i.test(value)) && genres.some(value => /^manhua$/i.test(value))) throw Error('Conflicting title format.');
  if (!supportedKatana(genres)) throw new Error('This title is outside the supported catalog.');
  const cover = find(find(document, node => hasClass(node, 'cover')), node => node.tag === 'img');
  const chapterList = find(document, node => hasClass(node, 'chapters'));
  const ending = all(chapterList, node => node.tag === 'a').find(node => /\[END\]/i.test(nodeText(node)));
  return { id, key: 'katana:' + id, provider: 'katana', type: kind(genres.join(' ')), typeEvidence: genres.some(value => /^(manga|manhwa|manhua)$/i.test(value)) ? 'taxonomy' : 'inferred', title,
    aliases: nodeText(find(document, node => hasClass(node, 'alt_name'))).split(/\s*[;,]\s*/).filter(Boolean),
    year: '', updatedAt: katanaUpdate(chapterList), genres: normalizeGenres(genres), cover: sourceImage(cover?.attrs.src, 'katana'),
    description: descriptionText(nodeMarkup(find(document, node => hasClass(node, 'summary')))),
    creator: all(document, node => hasClass(node, 'author')).map(nodeText).join(', '),
    status: nodeText(find(document, node => hasClass(node, 'status') && hasClass(node, 'value'))),
    lastChapter: ending ? nodeText(ending).match(/chapter\s*(\d+(?:\.\d+)?)/i)?.[1] : null,
    url: webSources.katana.url + sourcePath('katana', id), language: 'en' };
}

function parseKatanaSearch(html, { type, filtered = false }) {
  const document = tree(html);
  const heading = find(document, node => node.tag === 'h1' && hasClass(node, 'heading'));
  let items, redirectId;
  if (heading) {
    const canonical = meta(html, 'og:url') || linked(html, 'canonical');
    const id = idFromUrl('katana', canonical);
    if (!id) throw new Error('The source search returned an unrecognized title.');
    redirectId = id;
    const item = parseKatanaSeries(id, document);
    items = !type || type === item.type ? [item] : [];
  } else {
    const list = find(document, node => node.attrs.id === 'book_list');
    if (!list && !/no (?:results|manga|books)|not found/i.test(nodeText(document)))
      throw new Error('The source catalog could not be read.');
    items = all(list, node => hasClass(node, 'item')).flatMap(card => {
      const title = find(find(card, node => node.tag === 'h3'), node => node.tag === 'a');
      const id = idFromUrl('katana', title?.attrs.href);
      const genres = katanaGenres(card);
      if (genres.some(value => /^manhwa$/i.test(value)) && genres.some(value => /^manhua$/i.test(value))) return [];
      const format = genres.some(value => /^(?:manga|manhwa|manhua)$/i.test(value)) ? kind(genres.join(' ')) : filtered && type ? type : '';
      if (!id || !nodeText(title) || !supportedKatana(genres) || (type && format && type !== format)) return [];
      return [{ id, key: 'katana:' + id, provider: 'katana', type: format, typeEvidence: format ? 'directory' : '', title: nodeText(title),
        cover: sourceImage(find(card, node => node.tag === 'img')?.attrs.src, 'katana'), aliases: [], year: '', updatedAt: katanaUpdate(card),
        genres: normalizeGenres(genres), genreEvidence: genres.length ? 'directory' : '', description: '',
        url: webSources.katana.url + sourcePath('katana', id), language: 'en' }];
    });
  }
  return { items: [...new Map(items.map(item => [item.id, item])).values()],
    total: items.length, hasNext: !redirectId && Boolean(linked(html, 'next') || find(document, node => node.tag === 'a' && hasClass(node, 'next') && hasClass(node, 'page-numbers'))), estimated: true,
    ...(redirectId ? { redirectId } : {}) };
}

function parseMadaraSearch(provider, html, { page }) {
  const document = tree(html), found = new Map();
  const links = all(document, node => node.tag === 'a' && node.attrs.href);
  const covers = new Map();
  for (const link of links) {
    const id = idFromUrl(provider, link.attrs.href);
    if (!id || covers.has(id)) continue;
    const picture = find(link, node => node.tag === 'img');
    if (picture) covers.set(id, picture.attrs);
  }
  const headings = all(document, node => ['h3', 'h5'].includes(node.tag) || hasClass(node, 'post-title'));
  for (const heading of headings) {
    const anchor = find(heading, node => node.tag === 'a' && idFromUrl(provider, node.attrs.href));
    const id = anchor && idFromUrl(provider, anchor.attrs.href), title = nodeText(anchor);
    if (!id || !title) continue;
    const picture = covers.get(id);
    found.set(id, { id, key: provider + ':' + id, provider, title, aliases: [], type: '', genres: [], language: 'en',
      cover: sourceImage(picture?.['data-src'] || picture?.['data-lazy-src'] || picture?.src, provider),
      url: webSources[provider].url + sourcePath(provider, id) });
  }
  return { items: [...found.values()], total: found.size, estimated: true,
    hasNext: Boolean(linked(html, 'next')) || /(?:class|id)=["'][^"']*(?:c-ajax-pagination|load-more|loadmore)/i.test(html) || links.some(link =>
      /\bnext\b/i.test(link.attrs.rel || '') || /^(next|older posts|next page)$/i.test(nodeText(link)) || Number(link.attrs.href.match(/\/page\/(\d+)/)?.[1]) > page) };
}
function parseMadaraSeries(provider, id, html) {
  const document = tree(html), originalTitle = nodeText(find(document, node => node.tag === 'h1'));
  let title = originalTitle;
  if (!title) throw Error('The source title page could not be read.');
  const fields = all(document, node => hasClass(node, 'post-content_item'));
  const field = label => fields.find(node => new RegExp('^' + label + '\\b', 'i').test(nodeText(find(node, child => hasClass(child, 'summary-heading')))));
  const value = label => nodeText(find(field(label), node => hasClass(node, 'summary-content')));
  const genreContainer = find(document, node => hasClass(node, 'genres-content')) ?? field('Genre');
  const genreNames = all(genreContainer, node => node.tag === 'a').map(nodeText);
  if (genreNames.some(value => /^(adult|erotica|hentai)$/i.test(value))) throw Error('Unsupported catalog title.');
  const type = value('Type') || genreNames.filter(value => /^(manga|manhwa|manhua)$/i.test(value)).join(' ');
  const formats = [...new Set(type.toLowerCase().match(/\b(?:manga|manhwa|manhua)\b/g) || [])];
  if (formats.length !== 1 || /novel/i.test(type)) throw Error('Unconfirmed title format.');
  if (/colou?r/i.test(type) && !/colou?r/i.test(title)) title += ' (Full Color)';
  const cover = find(document, node => hasClass(node, 'summary_image'));
  const image = find(cover, node => node.tag === 'img');
  return { id, key: provider + ':' + id, provider, title, aliases: [...new Set([originalTitle, ...value('Alternative').split(/\s*[;]\s*/)].filter(Boolean))],
    type: formats[0], typeEvidence: 'taxonomy', language: 'en', genres: normalizeGenres(genreNames),
    cover: sourceImage(image?.attrs['data-src'] || image?.attrs.src || meta(html, 'og:image'), provider),
    description: descriptionText(nodeMarkup(find(document, node => hasClass(node, 'description-summary')))),
    creator: value('Author'), year: value('Release').match(/(?:19|20)\d{2}/)?.[0] || '', status: value('Status'),
    url: webSources[provider].url + sourcePath(provider, id) };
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
  if (madara(provider)) return parseMadaraSearch(provider, html, { page });
  const found = new Map();
  const links = anchors(html);
  for (const anchor of links) {
    const id = idFromUrl(provider, anchor.href);
    if (!id) continue;
    const picture = images(anchor.body)[0];
    const title = plainText(anchor.body.match(/<div\b[^>]*font-black[^>]*>([^]*?)<\/div>/i)?.[1] || '') || anchor.text || plainText(picture?.alt) || '';
    if (!title || /^(?:read|read now|show details)$/i.test(title)) continue;
    const cover = sourceImage(picture?.['data-src'] || picture?.srcset?.split(/\s|,/)[0] || picture?.src, provider);
    const previous = found.get(id);
    if (!previous || anchor.text || (!previous.cover && cover)) found.set(id, {
      id, key: provider + ':' + id, provider, type: provider === 'pill' ? 'manga' : '', title,
      aliases: [], year: '', genres: [], language: 'en', description: '', cover: cover || previous?.cover || '', url: webSources[provider].url + sourcePath(provider, id),
    });
  }
  const items = [...found.values()];
  const hasNext = provider === 'weeb' ? /<button\b[^>]*(?:hx-get|hx-post)/i.test(html)
    : Boolean(linked(html, 'next')) || links.some(row => /\bnext\b/i.test(row.text) || Number(absolute(row.href, webSources[provider].url)?.searchParams.get('page')) > page);
  return { items, total: (page - 1) * 15 + items.length, hasNext, estimated: true };
}

export function parseSourceSeries(provider, id, html) {
  htmlOk(html);
  if (provider === 'katana') return parseKatanaSeries(id, tree(html));
  if (madara(provider)) return parseMadaraSeries(provider, id, html);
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
  const genres = normalizeGenres(anchors(html).filter(row => /\/(?:genre|genres)\/|[?&]genre=/.test(row.href || '')).map(row => row.text));
  return { id, key: provider + ':' + id, provider, type: typeText ? kind(typeText) : provider === 'pill' ? 'manga' : '', title, aliases, genres, year,
    cover: sourceImage(meta(html, 'og:image') || picture?.['data-src'] || picture?.srcset?.split(/\s|,/)[0] || picture?.src, provider),
    description: descriptionText(meta(html, 'description') || meta(html, 'og:description')),
    status: text.match(/Status\s*:?\s*(Ongoing|Complete|Completed|Publishing|Finished|Hiatus|Canceled)/i)?.[1] ?? '',
    url: webSources[provider].url + sourcePath(provider, id), language: 'en' };
}

export function parseSourceChapters(provider, series, html, document) {
  htmlOk(html);
  if (provider === 'weeb' && /Show All Chapters/i.test(plainText(html)))
    throw new Error('The source returned a preview instead of its full chapter list.');
  let chapterAnchors;
  if (provider === 'katana') {
    const chapterList = find(document ?? tree(html), node => hasClass(node, 'chapters'));
    if (!chapterList) throw new Error('The full source chapter list could not be read.');
    chapterAnchors = all(chapterList, node => node.tag === 'a').map(node => ({ href: node.attrs.href, text: nodeText(node) }));
  }
  const rows = (chapterAnchors ?? anchors(html)).flatMap(anchor => {
    const id = idFromUrl(provider, anchor.href, true);
    if (!id || (provider === 'pill' && !id.startsWith(series.id.split('.')[0] + '-')) ||
        (provider === 'katana' && !id.startsWith(series.id + '.c')) ||
        (madara(provider) && !id.startsWith(series.id + '~'))) return [];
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
  if (madara(provider)) {
    const document = tree(html);
    const containers = all(document, node => hasClass(node, provider === 'plus' ? 'read-container' : 'page-break'));
    const selected = containers.length ? containers : all(document, node => hasClass(node, 'reading-content'));
    const pages = [...new Set(selected.flatMap(node => all(node, child => child.tag === 'img')).map(node => sourceImage(node.attrs['data-src'] || node.attrs['data-lazy-src'] || node.attrs.src, provider)))];
    if (!pages.length || pages.length > 1200 || pages.some(url => !url)) throw Error('The source did not provide a valid complete page list.');
    return pages;
  }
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

export function createWebSources({ fetcher = (...args) => fetch(...args), resourceUrl = url => url, interval = 100, now = Date.now, cache, imageProbe } = {}) {
  const calls = new Map(), next = new Map(), profiles = new Map(), indexes = new Map(), resolutions = new Map(), qualifications = new Map(), manifests = new Map();
  const fresh = 15 * 60 * 1000;
  const load = key => Promise.resolve(cache?.get(key)).catch(() => null);
  const save = (key, value, ttl = fresh) => Promise.resolve(cache?.set(key, value, ttl)).catch(() => {});
  const forget = key => Promise.resolve(cache?.remove(key)).catch(() => {});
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
  async function get(url, { refresh = false, ttl = 180000, deadline = Infinity, method = 'GET' } = {}) {
    const existing = calls.get(url);
    if (!refresh && existing?.until > now()) return existing.promise;
    const host = new URL(url).host, end = Math.min(deadline, now() + 25000);
    const controller = new AbortController(); let timer;
    const work = async () => {
      if (controller.signal.aborted || now() >= end) throw Error('Reading request expired.');
      const start = Math.max(now(), next.get(host) ?? 0); next.set(host, start + interval);
      if (start > now()) await new Promise(resolve => setTimeout(resolve, start - now()));
      if (controller.signal.aborted || now() >= end) throw Error('Reading request expired.');
      const response = await fetcher(url, { signal: controller.signal, method });
      const html = await response.text(); htmlOk(html);
      if (!response.ok) throw Error('Reading request unavailable.');
      return html;
    };
    const pending = new Promise((resolve, reject) => { waiting.push({ host, deadline: end, work, resolve, reject }); drain(); });
    const promise = Promise.race([pending, new Promise((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(Error('Reading request timed out.')); }, Math.max(1, end - now()));
    })]).catch(error => { if (calls.get(url)?.promise === promise) calls.delete(url); throw error; }).finally(() => clearTimeout(timer));
    put(calls, url, { promise, until: now() + ttl }); return promise;
  }
  function remember(value) {
    const prior = profiles.get(value.key) ?? {};
    const keepType = !value.type || prior.typeEvidence === 'taxonomy' && value.typeEvidence !== 'taxonomy';
    const reference = ({ readingOptions, alternativeSources, editionKeys, ...row }) => row;
    const result = { ...prior, ...value, type: keepType ? prior.type : value.type, typeEvidence: keepType ? prior.typeEvidence : value.typeEvidence,
      aliases: [...new Set([prior.title, ...(prior.aliases ?? []), value.title, ...(value.aliases ?? [])].filter(Boolean))] };
    for (const field of ['description', 'cover', 'creator', 'year', 'updatedAt']) if (!result[field] && prior[field]) result[field] = prior[field];
    for (const field of ['readingOptions', 'alternativeSources']) result[field] = [...new Map([...(prior[field] ?? []), ...(value[field] ?? [])].map(row => [row.key, reference(row)])).values()];
    return put(profiles, value.key, result, 150);
  }
  const seriesUrl = (provider, id) => webSources[provider].url + sourcePath(provider, id);
  async function search(provider, { query = '', page = 1, type, genre = '', sort = 'popular', deadline = Infinity } = {}) {
    if (!webSources[provider] || type && !webSources[provider].formats.includes(type)) return { items: [], total: 0, hasNext: false };
    genre = selectedGenre(genre);
    const url = new URL(provider === 'katana' ? (query ? '/page/' + page : '/manga/page/' + page) : provider === 'pill' ? '/search' : madara(provider) ? (query ? '/page/' + page + '/' : '/manga/page/' + page + '/') : '/search/data', webSources[provider].url);
    if (provider === 'katana') {
      if (query) { url.searchParams.set('search', query); url.searchParams.set('search_by', 'book_name'); }
      else {
        url.search = new URLSearchParams({ filter: '1', order: sort === 'title' ? 'az' : sort === 'recent' ? 'latest' : 'numc',
          exclude: 'adult_erotica_hentai' + (type === 'manga' ? '_manhwa_manhua' : ''), include_mode: 'and', chapters: '1' });
        // Thriller is not a directory filter on this provider; still check its title tags locally.
        const included = [type !== 'manga' && type, genre !== 'thriller' && genre].filter(Boolean);
        if (included.length) url.searchParams.set('include', included.join('_'));
      }
    } else if (provider === 'pill') {
      url.searchParams.set('q', query); url.searchParams.set('page', page); url.searchParams.set('type', 'manga');
      if (genre) url.searchParams.set('genre', genre === 'school-life' ? 'School' : genreLabels[genre]);
    } else if (madara(provider)) {
      if (provider === 'mread' && !query && (genre || type)) url.pathname = '/genres/' + (genre || type) + '/page/' + page + '/';
      if (query) { url.searchParams.set('s', query); url.searchParams.set('post_type', 'wp-manga'); }
      url.searchParams.set('m_orderby', sort === 'title' ? 'alphabet' : sort === 'recent' ? 'latest' : 'views');
    } else {
      url.search = new URLSearchParams({ text: query, limit: '15', offset: (page - 1) * 15, display_mode: 'Full Display', adult: 'False',
        sort: query ? 'Best Match' : sort === 'recent' ? 'Latest Updates' : sort === 'title' ? 'Alphabet' : 'Popularity', order: sort === 'title' ? 'Ascending' : 'Descending' });
      if (type) url.searchParams.set('included_type', type[0].toUpperCase() + type.slice(1));
    }
    try {
      const html = await get(url.href, { deadline });
      const result = parseSourceSearch(provider, html, { page, type, filtered: provider === 'katana' && !query });
      if (result.redirectId) {
        const detailUrl = seriesUrl(provider, result.redirectId);
        if (!(calls.get(detailUrl)?.until > now())) put(calls, detailUrl, { promise: Promise.resolve(html), until: now() + 180000 });
      }
      result.items = result.items.map(item => remember({ ...item, cover: item.cover && resourceUrl(item.cover) }));
      return result;
    } catch (error) { calls.delete(url.href); throw error; }
  }
  async function readIndex(original, { refresh = false, deadline = Infinity } = {}) {
    const { provider, id } = original, key = provider + ':' + id;
    const existing = indexes.get(key);
    if (!refresh && existing?.until > now()) return existing.promise;
    const url = seriesUrl(provider, id);
    const indexUrl = madara(provider) ? url.replace(/\/$/, '') + '/ajax/chapters/' : provider === 'weeb' ? url + '/full-chapter-list' : url;
    const promise = (async () => {
      const persisted = !refresh && await load('index:' + key);
      if (persisted?.series?.key === key && persisted.chapters?.length) { remember(persisted.series); return persisted; }
      for (let attempt = 0; attempt < 2 && now() < deadline; attempt++) {
        try {
          const html = await get(url, { refresh: refresh || attempt > 0, deadline });
          const document = provider === 'katana' ? tree(html) : null;
          const detail = document ? parseKatanaSeries(id, document) : parseSourceSeries(provider, id, html);
          // A source-filtered directory is valid format evidence when the detail omits the format tag.
          const directory = [original, profiles.get(key)].find(value => value?.type && value.typeEvidence === 'directory');
          if (detail.typeEvidence === 'inferred' && directory) {
            detail.type = directory.type;
            detail.typeEvidence = 'directory';
          }
          let indexHtml = provider === 'weeb' ? await get(indexUrl, { refresh, deadline }) : html;
          // MangaRead's inline list is only a preview: its documented full index endpoint is required.
          if (provider === 'mread' || provider === 'plus' && !/wp-manga-chapter/i.test(html))
            indexHtml = await get(indexUrl, { refresh, deadline, method: 'POST' });
          const chapters = parseSourceChapters(provider, detail, indexHtml, document);
          const series = remember({ ...detail, cover: detail.cover && resourceUrl(detail.cover), chapterAvailability: 'indexed',
            chapterCoverage: chapterCoverage(chapters, detail.lastChapter), availableChapters: chapters.length });
          if (chapters.length) {
            const value = { series, chapters };
            if (refresh) await forget('proof:' + key);
            void save('index:' + key, value);
            return value;
          }
          calls.delete(url); calls.delete(indexUrl);
          if (attempt) return { series, chapters };
        } catch (error) { calls.delete(url); calls.delete(indexUrl); if (attempt || now() >= deadline) throw error; }
      }
      throw Error('Reading index unavailable.');
    })().then(value => { if (!value.chapters.length) indexes.delete(key); return value; }).catch(error => { indexes.delete(key); throw error; });
    put(indexes, key, { promise, until: now() + fresh }); return promise;
  }
  async function item(provider, id) { return (await readIndex({ provider, id })).series; }
  async function chapters(series) { return (await readIndex(series)).chapters; }
  async function available(original, options) {
    try { const value = await readIndex(original, options); return value.chapters.length ? value : null; } catch { return null; }
  }
  async function probeImage(url, deadline) {
    if (imageProbe) return imageProbe(resourceUrl(url), { deadline });
    const controller = new AbortController(), end = Math.min(deadline, now() + 4000);
    let timer, stream;
    try {
      const probe = async () => {
        const response = await fetcher(url, { signal: controller.signal, headers: { Range: 'bytes=0-63' } });
        if (!response.ok) throw Error('Opening page unavailable.');
        stream = response.body?.getReader();
        if (!stream) throw Error('Opening page unavailable.');
        let bytes = new Uint8Array();
        while (bytes.length < 16) {
          const part = await stream.read(); if (part.done) break;
          const combined = new Uint8Array(Math.min(64, bytes.length + part.value.length));
          combined.set(bytes); combined.set(part.value.slice(0, combined.length - bytes.length), bytes.length); bytes = combined;
        }
        const text = new TextDecoder('latin1').decode(bytes);
        const image = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ||
          bytes[0] === 137 && text.slice(1, 4) === 'PNG' || /^GIF8[79]a/.test(text) ||
          text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP' || text.slice(4, 8) === 'ftyp' && /avif|avis/.test(text.slice(8));
        if (!image) throw Error('Opening page is not an image.');
      };
      await Promise.race([probe(), new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(Error('Opening page timed out.')); }, Math.max(1, end - now())); })]);
    } finally { clearTimeout(timer); controller.abort(); stream?.cancel().catch(() => {}); }
  }
  async function qualify(original, { deadline = now() + 8000, type, genre } = {}) {
    const taskKey = JSON.stringify([original.key, type || '', genre || '']);
    const existing = qualifications.get(taskKey); if (existing) return existing;
    const promise = (async () => {
      const proofKey = 'proof:' + original.key;
      const [proof, value] = await Promise.all([load(proofKey), available(original, { deadline })]);
      if (!value?.series.chapterCoverage.complete || value.series.language !== 'en' || type && value.series.type !== type || !matchesGenre(value.series, genre)) return null;
      const opening = value.chapters.find(row => Number(row.number) === 1) ?? value.chapters[0];
      if (!opening) return null;
      const latestListed = value.series.chapterCoverage.lastAvailable;
      // Older installs stored the entire index in this record. Reuse that proof when it matches.
      const previous = proof?.readability ?? proof?.series?.readability;
      const previousOpening = proof?.opening ?? proof?.chapters?.find(row => Number(row.number) === 1)?.key;
      let readability = previous?.openingPage && previous.latestListed === latestListed && previousOpening === opening.key &&
        (proof.count ?? proof.chapters?.length) === value.chapters.length ? previous : null;
      if (!readability) {
        const pages = await pageManifest(value.series, opening, { deadline });
        await probeImage(pages[0], deadline);
        readability = { openingPage: true, checkedAt: now(), latestListed };
        void save(proofKey, { opening: opening.key, count: value.chapters.length, readability });
      }
      const verified = { ...value, series: remember({ ...value.series, chapterAvailability: 'verified', readability }) };
      put(indexes, original.key, { promise: Promise.resolve(verified), until: now() + fresh });
      return verified;
    })().catch(() => null);
    qualifications.set(taskKey, promise);
    try { return await promise; } finally { qualifications.delete(taskKey); }
  }
  async function alternatives(original, providers = automaticSources(original.type), { deadline = now() + 18000 } = {}) {
    const queries = [...new Set([original.title, ...(original.aliases ?? [])].filter(Boolean))].slice(0, 2);
    const choices = []; let failed = 0;
    for (const provider of providers.filter(provider => provider !== original.provider && webSources[provider])) {
      if (now() >= deadline) break;
      try {
        const end = Math.min(deadline, now() + 5000);
        for (const query of queries) {
          if (now() >= end) break;
          const result = await search(provider, { query, deadline: end });
          const matches = result.items.filter(candidate => sameEdition(original, candidate)).slice(0, 2);
          const exact = [];
          for (const candidate of matches) { const value = await available(candidate, { deadline: end }); if (value && sameEdition(original, value.series)) exact.push(value); }
          if (exact.length === 1) { choices.push(exact[0]); break; }
          if (exact.length > 1) break;
        }
        if (choices.some(value => value.series.chapterCoverage.complete)) break;
      } catch { failed++; }
    }
    return { choices, failed };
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
  async function pageManifest(series, current, { refresh = false, deadline = Infinity } = {}) {
    const { provider } = series, chapterId = current.id, key = current.key;
    const ttl = provider === 'katana' ? 30000 : fresh, cacheKey = 'pages:' + key;
    const prior = manifests.get(key); if (!refresh && prior?.until > now()) return prior.promise;
    const promise = (async () => {
      const cached = !refresh && await load(cacheKey); if (cached?.length) return cached;
      const url = webSources[provider].url + sourcePath(provider, chapterId, true) + (provider === 'weeb' ? '/images?is_prev=False&reading_style=long_strip' : '');
      try {
        const html = await get(url, { refresh, ttl, deadline });
        const canonical = meta(html, 'og:url') || linked(html, 'canonical');
        if (canonical && idFromUrl(provider, canonical, true) !== current.id) throw Error('The source returned a different chapter.');
        const pages = parseSourcePages(provider, html);
        void save(cacheKey, pages, ttl); return pages;
      } catch (error) { calls.delete(url); await forget(cacheKey); await forget('proof:' + series.key); throw error; }
    })().catch(error => { manifests.delete(key); throw error; });
    put(manifests, key, { promise, until: now() + ttl }); return promise;
  }
  async function openChapter(key, { refresh = false } = {}) {
    const [prefix, provider, seriesId, chapterId, extra] = String(key).split(':');
    if (prefix !== 'source-chapter' || extra !== undefined || !webSources[provider]) throw Error('Invalid chapter.');
    sourcePath(provider, seriesId); sourcePath(provider, chapterId, true);
    const { series, chapters: index } = await readIndex({ provider, id: seriesId });
    const current = index.find(row => row.id === chapterId);
    if (!current) { const error = Error('This source no longer lists the selected chapter.'); error.invalidChapter = true; throw error; }
    const pages = await pageManifest(series, current, { refresh });
    const unified = resolutions.get(series.key), all = unified?.until > now() ? unified.value.chapters : index;
    const logical = matchingEnglishChapter(all, current, index) ?? current, position = all.findIndex(row => row.key === logical.key);
    const next = all[position + 1];
    return { series: unified?.until > now() ? unified.value.series : series, current: { ...current, feedPage: Math.floor(position / 100) + 1 },
      next: next && { ...next, feedPage: Math.floor((position + 1) / 100) + 1 }, pages: pages.map(resourceUrl), index: all };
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
  return { search, item, chapters, alternatives, available, qualify, resolve, chapter, fallbackChapter, remember, healthy: () => true };
}
