const DEX = 'https://api.mangadex.org';
const AGENT = 'ZukiManga/1.0 (https://github.com/zukito1411/ZukiManga)';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TYPES = { manga: ['ja'], manhwa: ['ko'], manhua: ['zh', 'zh-hk'] };
const PAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
const RATINGS = ['safe', 'suggestive'];
const FEED_SIZE = 100;
const SEARCH_SIZE = 20;
const LANGUAGE = /^[a-z]{2,3}(?:-[a-z]{2,4})?$/;

class GatewayError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function paramsFor(values = {}) {
  const params = new URLSearchParams(values);
  for (const rating of RATINGS) params.append('contentRating[]', rating);
  return params;
}

function normalizeTitle(map) {
  return map?.en ?? Object.values(map ?? {})[0] ?? '';
}

function safeEnglishLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function formatOf(language) {
  return Object.keys(TYPES).find(type => TYPES[type].includes(language));
}

function seriesItem(entry) {
  const a = entry?.attributes;
  const type = formatOf(a?.originalLanguage);
  const title = a?.title?.en || a?.altTitles?.find(row => row.en)?.en || normalizeTitle(a?.title);
  if (!UUID.test(entry?.id) || !type || !title || !RATINGS.includes(a.contentRating)) return null;
  const coverName = entry.relationships?.find(row => row.type === 'cover_art')?.attributes?.fileName;
  return {
    key: 'dex:' + entry.id,
    id: entry.id,
    provider: 'dex',
    type,
    title,
    aliases: (a.altTitles ?? []).slice(0, 30).flatMap(Object.values),
    description: a.description?.en ?? '',
    lastChapter: a.lastChapter ?? null,
    links: a.links?.engtl && safeEnglishLink(a.links.engtl) ? [{ name: 'Official English edition', url: safeEnglishLink(a.links.engtl) }] : [],
    languages: (a.availableTranslatedLanguages ?? []).filter(language => LANGUAGE.test(language)),
    year: a.year ? String(a.year) : '',
    status: a.status,
    cover: /^[a-z0-9._-]+\.(?:jpg|jpeg|png|webp)$/i.test(coverName ?? '')
      ? 'https://uploads.mangadex.org/covers/' + entry.id + '/' + coverName + '.256.jpg' : '',
    malId: /^\d+$/.test(a.links?.mal ?? '') ? a.links.mal : '',
    url: 'https://mangadex.org/title/' + entry.id,
  };
}

export function imageNode(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.search || url.hash ||
      !/^(?:uploads\.mangadex\.org|[a-z0-9.-]+\.mangadex\.network)$/i.test(url.hostname) ||
      !/^\/(?:[a-z0-9_-]+\/?)*$/i.test(url.pathname)) return '';
    return url.href.replace(/\/$/, '');
  } catch { return ''; }
}

function readManifest(raw, expectedPages) {
  const base = imageNode(raw?.baseUrl);
  const chapter = raw?.chapter;
  if (!base || !/^[a-f0-9]{16,64}$/i.test(chapter?.hash ?? '')) return null;
  const variants = [['data-saver', chapter.dataSaver], ['data', chapter.data]];
  for (const [mode, files] of variants) {
    if (Array.isArray(files) && files.length === expectedPages && files.length > 0 && files.length <= 1200 &&
        files.every(file => /^[a-z0-9_.-]+\.(?:jpe?g|png|webp|gif|avif)$/i.test(file))) {
      return { base, hash: chapter.hash, mode, files };
    }
  }
  return null;
}

function pageNumber(value, cap) {
  const n = Number(value ?? 1);
  return Number.isInteger(n) && n >= 1 && n <= cap ? n : 1;
}

function integerParam(value, fallback, min, max) {
  const n = Number(value);
  return value !== null && Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

export function createGateway({
  fetcher = (url, init) => fetch(url, init),
  origins = ['https://zukito1411.github.io'],
  excludedGroups = [],
  excludedChapters = [],
  resourceUrl,
} = {}) {
  const cache = new Map();
  const denyGroups = new Set(excludedGroups);
  const denyChapters = new Set(excludedChapters);
  const imageManifests = [];
  let blockedUntil = 0;
  let nextRequest = 0;
  const allowed = new Set(origins);

  async function upstream(path, maxAge = 90_000) {
    const now = Date.now();
    const cached = cache.get(path);
    if (cached && cached.expires > now) return cached.value;
    if (blockedUntil > now || nextRequest - now > 2_500) {
      throw new GatewayError(503, 'MangaDex is busy. Try again shortly.');
    }
    const start = Math.max(now, nextRequest);
    if (path.startsWith('/at-home/server/')) {
      while (imageManifests.length && imageManifests[0] <= now - 60_000) imageManifests.shift();
      if (imageManifests.length >= 40) throw new GatewayError(503, 'Try opening the chapter again shortly.');
      imageManifests.push(start);
    }
    nextRequest = start + 225;
    if (cache.size >= 450) cache.delete(cache.keys().next().value);
    const value = (async () => {
      if (start > now) await new Promise(resolve => setTimeout(resolve, start - now));
      const response = await fetcher(DEX + path, { headers: { 'User-Agent': AGENT }, redirect: 'manual', signal: AbortSignal.timeout(8500) });
      if (response.status === 404 || response.status === 410) return null;
      if (response.status === 429) {
        const retry = Number(response.headers.get('Retry-After')) || 20;
        blockedUntil = Date.now() + Math.min(180, retry) * 1000;
        throw new GatewayError(503, 'MangaDex is busy. Try again shortly.');
      }
      if (!response.ok) throw new GatewayError(502, 'MangaDex did not return this resource.');
      const result = await response.json();
      if (result?.result !== 'ok') throw new GatewayError(502, 'Invalid MangaDex response.');
      return result;
    })().catch(error => { cache.delete(path); throw error; });
    cache.set(path, { value, expires: now + maxAge });
    return value;
  }

  function chapterItem(entry) {
    const a = entry?.attributes;
    if (!UUID.test(entry?.id) || denyChapters.has(entry.id) ||
      a?.externalUrl || a?.translatedLanguage !== 'en' || !Number.isInteger(a.pages) ||
      a.pages < 1 || a.pages > 1200) return null;
    const groups = (entry.relationships ?? []).filter(row => row.type === 'scanlation_group');
    if (groups.some(group => denyGroups.has(group.id))) return null;
    const seriesId = entry.relationships?.find(row => row.type === 'manga')?.id;
    if (!UUID.test(seriesId)) return null;
    const title = ['Chapter ' + (a.chapter || '—'), a.title].filter(Boolean).join(' · ');
    return { id: entry.id, seriesId, title, number: a.chapter, volume: a.volume, language: a.translatedLanguage,
      pages: a.pages, updatedAt: a.updatedAt ?? '', groups: groups.filter(row => UUID.test(row.id)).map(row => ({
        id: row.id, name: row.attributes?.name || 'Scanlation group',
      })) };
  }

  async function getSeries(id) {
    return seriesItem((await upstream('/manga/' + id + '?includes[]=cover_art', 120_000))?.data);
  }

  async function getChapter(id, includeSeries = true) {
    const chapter = chapterItem((await upstream('/chapter/' + id + '?includes[]=scanlation_group'))?.data);
    if (!chapter) return null;
    const series = await getSeries(chapter.seriesId);
    if (!series) return null;
    return includeSeries ? { ...chapter, series } : chapter;
  }

  async function chapterPages(id, expectedPages) {
    return readManifest(await upstream('/at-home/server/' + id + '?forcePort443=true', 90_000), expectedPages);
  }

  async function search(url) {
    const query = (url.searchParams.get('q') || '').trim().slice(0, 150);
    const page = pageNumber(url.searchParams.get('page'), 500);
    const type = url.searchParams.get('type');
    const limit = integerParam(url.searchParams.get('limit'), SEARCH_SIZE, 1, SEARCH_SIZE);
    const offset = (page - 1) * limit;
    const params = paramsFor({ limit, offset, 'includes[]': 'cover_art', hasAvailableChapters: 'true' });
    params.set('availableTranslatedLanguage[]', 'en');
    const languages = Object.hasOwn(TYPES, type) ? TYPES[type] : Object.values(TYPES).flat();
    for (const language of languages) {
      params.append('originalLanguage[]', language);
    }
    if (query) params.set('title', query);
    const sort = url.searchParams.get('sort');
    if (sort === 'title') params.set('order[title]', 'asc');
    else if (sort === 'recent') params.set('order[latestUploadedChapter]', 'desc');
    else if (!query) params.set('order[followedCount]', 'desc');
    const result = await upstream('/manga?' + params);
    return { items: (result?.data ?? []).map(seriesItem).filter(item => item && (!item.languages.length || item.languages.includes('en'))),
      total: result?.total ?? 0, hasNext: offset + limit < Math.min(result?.total ?? 0, 10000) };
  }

  async function feed(id, url) {
    const series = await getSeries(id);
    if (!series) return null;
    const page = pageNumber(url.searchParams.get('page'), 100);
    const offset = (page - 1) * FEED_SIZE;
    const params = paramsFor({ limit: FEED_SIZE, offset,
      'includes[]': 'scanlation_group', 'order[volume]': 'asc', 'order[chapter]': 'asc',
      'order[createdAt]': 'asc', 'translatedLanguage[]': 'en',
      includeExternalUrl: '0', includeFutureUpdates: '0', includeEmptyPages: '0', includeUnavailable: '0' });
    const result = await upstream('/manga/' + id + '/feed?' + params);
    const total = result?.total ?? 0;
    if (offset + FEED_SIZE >= 10000 && total > 10000) {
      throw new GatewayError(502, 'The source chapter limit was reached. The chapter list could not be fully loaded.');
    }
    return { items: (result?.data ?? []).map(chapterItem).filter(Boolean),
      page, language: 'en', languages: ['en'], total,
      hasNext: offset + FEED_SIZE < total };
  }

  async function readPage(chapter, index, ctx) {
    const id = chapter.id;
    const manifest = await chapterPages(id, chapter.pages);
    const file = manifest?.files[index];
    if (!file) return null;
    const target = manifest.base + '/' + manifest.mode + '/' + manifest.hash + '/' + file;
    const start = Date.now();
    let response;
    try {
      response = await fetcher(target, { headers: { 'User-Agent': AGENT }, redirect: 'manual', signal: AbortSignal.timeout(14000) });
    } finally {
      if (new URL(manifest.base).hostname.endsWith('.mangadex.network') && ctx?.waitUntil) {
        const bytes = Number(response?.headers.get('Content-Length')) || 0;
        ctx.waitUntil(fetcher('https://api.mangadex.network/report', {
          method: 'POST', signal: AbortSignal.timeout(5000),
          headers: { 'Content-Type': 'application/json', 'User-Agent': AGENT },
          body: JSON.stringify({ url: target, success: Boolean(response?.ok), bytes, duration: Date.now() - start,
            cached: /^(?:HIT|REVALIDATED)/i.test(response?.headers.get('X-Cache') ?? '') }),
        }).then(reply => reply.body?.cancel()).catch(() => {}));
      }
    }
    const type = response.headers.get('Content-Type')?.split(';')[0]?.toLowerCase();
    if (!response.ok || !PAGE_TYPES.includes(type)) {
      await response.body?.cancel();
      cache.delete('/at-home/server/' + id + '?forcePort443=true');
      throw new GatewayError(502, 'This chapter page is temporarily unavailable.');
    }
    return new Response(response.body, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=90' } });
  }

  async function cover(id, filename) {
    const url = 'https://uploads.mangadex.org/covers/' + id + '/' + filename;
    const response = await fetcher(url, { headers: { 'User-Agent': AGENT }, redirect: 'manual', signal: AbortSignal.timeout(8500) });
    const type = response.headers.get('Content-Type')?.split(';')[0]?.toLowerCase();
    if (!response.ok || !PAGE_TYPES.includes(type)) { await response.body?.cancel(); return null; }
    return new Response(response.body, { headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' } });
  }

  function publicSeries(item, origin) {
    const cover = item.cover && (resourceUrl ? resourceUrl(item.cover) : origin + '/api/cover/' + item.id + '/' + item.cover.split('/').at(-1));
    return { ...item, cover };
  }

  return async function gateway(request, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const headers = new Headers({ Vary: 'Origin', 'X-Content-Type-Options': 'nosniff' });
    if (origin && allowed.has(origin)) headers.set('Access-Control-Allow-Origin', origin);
    function json(data, status = 200) {
      return Response.json(data, { status, headers: new Headers([...headers, ['Cache-Control', 'no-store']]) });
    }
    if (origin && !allowed.has(origin)) return json({ error: 'Origin is not allowed.' }, 403);
    if (request.method !== 'GET') return json({ error: 'Method is not allowed.' }, 405);
    const [, prefix, kind, id, operation, index, extra] = url.pathname.split('/');
    if (url.pathname === '/' || url.pathname === '/api/health') return json({ service: 'ZukiManga chapter reader', source: 'MangaDex' });
    if (prefix !== 'api' || extra !== undefined) return json({ error: 'Not found.' }, 404);
    try {
      if (kind === 'catalog' && id === undefined) {
        const result = await search(url);
        return json({ ...result, items: result.items.map(item => publicSeries(item, url.origin)) });
      }
      if (!UUID.test(id)) return json({ error: 'Not found.' }, 404);
      let data;
      let binary;
      if (kind === 'series' && operation === undefined) {
        const series = await getSeries(id);
        data = series && publicSeries(series, url.origin);
      } else if (kind === 'series' && operation === 'chapters' && index === undefined) {
        data = await feed(id, url);
      } else if (kind === 'chapter' && operation === undefined) {
        const chapter = await getChapter(id);
        const manifest = chapter && await chapterPages(id, chapter.pages);
        data = manifest && { ...chapter, series: publicSeries(chapter.series, url.origin), pages: manifest.files.length,
          ...(resourceUrl ? { images: manifest.files.map(file => resourceUrl(manifest.base + '/' + manifest.mode + '/' + manifest.hash + '/' + file)) } : {}) };
      } else if (kind === 'chapter' && operation === 'page' && /^\d{1,4}$/.test(index)) {
        const chapter = await getChapter(id, false);
        if (chapter) binary = await readPage(chapter, Number(index), ctx);
      } else if (kind === 'cover' && /^[a-z0-9._-]{1,100}\.256\.jpg$/i.test(operation ?? '') && index === undefined) {
        binary = await cover(id, operation);
      }
      if (binary) {
        for (const [name, value] of headers) binary.headers.set(name, value);
        return binary;
      }
      return data ? json(data) : json({ error: 'No hosted pages or title found.' }, 404);
    } catch (error) {
      const status = error instanceof GatewayError ? error.status : 502;
      if (!(error instanceof GatewayError)) {
        const detail = String(error?.message ?? '').replace(/https?:\/\/\S+/g, '[upstream]').slice(0, 160);
        console.error('MangaDex request failed:', error?.name, detail);
      }
      return json({ error: error instanceof GatewayError ? error.message : 'The chapter source is temporarily unavailable.' }, status);
    }
  };
}

let worker;
export default {
  fetch(request, env, ctx) {
    worker ??= createGateway({
      origins: ['https://zukito1411.github.io', ...(env.READER_ORIGINS ?? '').split(',').filter(Boolean)],
      excludedGroups: (env.DEX_EXCLUDED_GROUPS ?? '').split(',').filter(Boolean),
      excludedChapters: (env.DEX_EXCLUDED_CHAPTERS ?? '').split(',').filter(Boolean),
    });
    return worker(request, ctx);
  },
};
