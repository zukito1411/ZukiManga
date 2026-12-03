import { archivePages, catalog, formats, httpsUrl, itemByKey, matchText, providers, readableSeries, seriesSummary } from './catalog.js';
import { addBook, booksForSeries, entrySaved, library, localBooks, openBook, persist, rememberPage, removeBook, saveItem } from './library.js';
import { readImport } from './import.js';
import { icon } from './icons.js';
import { episodes, pepperSeries } from './episodes.js';
import { chapterImage, chapterKey, dexChapter, dexChapters, directEnabled } from './direct.js';

const main = document.querySelector('#main');
const dialog = document.querySelector('#dialog');
const files = document.querySelector('#files');
const toast = document.querySelector('#toast');
const cache = new Map();
const nav = [
  ['discover', 'Discover', '#/'],
  ['browse', 'Browse', '#/browse/manga'],
  ['search', 'Search', '#/search'],
  ['library', 'My library', '#/library'],
];
const sourceList = Object.entries(providers).filter(([id]) => id !== 'local');
const encode = encodeURIComponent;
const languageCode = /^[a-z]{2,3}(?:-[a-z]{2,4})?$/;
const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });
function languageLabel(code) {
  if (code === 'all') return 'All available languages';
  const label = ({ 'es-la': 'Latin American Spanish', 'pt-br': 'Brazilian Portuguese',
    'zh-ro': 'Chinese (romanized)', 'ja-ro': 'Japanese (romanized)', 'ko-ro': 'Korean (romanized)' })[code];
  if (label) return label;
  try { return languageNames.of(code); } catch { return code; }
}
function feedQuery(page, language) {
  const params = new URLSearchParams();
  if (page > 1) params.set('feed', page);
  if (language) params.set('lang', language);
  return params.size ? '?' + params : '';
}
const titleUrl = (key, page, language) => '#/title/' + encode(key) + feedQuery(page, language);
const readerUrl = (key, page, language) => '#/reader/' + encode(key) + feedQuery(page, language);
const defaultSource = directEnabled ? 'dex' : 'kitsu';

let view = {};
let renderNumber = 0;
let toastTimer;
let reader;
let installPrompt;
let pendingImportTitle;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function message(text) {
  toast.textContent = text;
  toast.dataset.open = 'true';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.dataset.open = 'false'; }, 3300);
}

function parsePath() {
  const raw = location.hash.startsWith('#/') ? location.hash.slice(2) : '';
  const [path, query] = raw.split('?');
  const [kind = '', param = ''] = path.split('/');
  const p = new URLSearchParams(query);
  let key = '';
  try { key = decodeURIComponent(param); } catch { /* Invalid links open the error view. */ }
  const page = Math.min(10000, Math.max(1, Math.floor(Number(p.get('page')) || 1)));
  const language = p.get('lang') ?? '';
  return {
    kind: ['browse', 'search', 'library', 'title', 'reader'].includes(kind) ? kind : 'discover',
    type: Object.hasOwn(formats, key) ? key : 'manga',
    key,
    page,
    query: (p.get('q') || '').slice(0, 150),
    source: ['dex', 'kitsu'].includes(p.get('source')) ? p.get('source') : defaultSource,
    sort: ['title', 'recent'].includes(p.get('sort')) ? p.get('sort') : 'popular',
    comicPage: Math.min(10000, Math.max(1, Math.floor(Number(p.get('comics')) || 1))),
    feedPage: Math.min(100, Math.max(1, Math.floor(Number(p.get('feed')) || 1))),
    chapterLanguage: language === 'all' || languageCode.test(language) ? language : '',
  };
}

function listUrl(next = {}) {
  const { kind, type, page, query, sort, source, comicPage } = { ...view, ...next };
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if (page > 1) params.set('page', page);
  if (comicPage > 1 && kind === 'search') params.set('comics', comicPage);
  if (sort !== 'popular') params.set('sort', sort);
  if (source !== defaultSource) params.set('source', source);
  const path = kind === 'search' ? '#/search' : '#/browse/' + type;
  return path + (params.size ? '?' + params : '');
}

function link(href, label, glyph, cls = 'button') {
  return `<a class="${cls}" href="${esc(href)}">${glyph ? icon(glyph) : ''}<span>${esc(label)}</span></a>`;
}

function action(name, text, glyph, cls = '') {
  return `<button type="button" class="button ${cls}" data-action="${name}">${glyph ? icon(glyph) : ''}<span>${esc(text)}</span></button>`;
}

function brand() {
  return `<a class="brand" href="#/" aria-label="ZukiManga home"><img src="./icons/icon-192.png" alt="" width="43" height="43"><span>Zuki<span>Manga</span></span></a>`;
}

function active(kind) {
  return view.kind === kind;
}

function menu(items, mobile = false) {
  return items.map(([kind, label, href]) => `<a href="${href}" class="nav-item${active(kind) ? ' selected' : ''}" ${active(kind) ? 'aria-current="page"' : ''}>${icon(kind, 19)}<span>${mobile && kind === 'library' ? 'Library' : label}</span></a>`).join('');
}

function searchBar() {
  return `<form class="searchbar" role="search" data-search>
    ${icon('search', 19)}<label class="sr-only" for="title-search">Search titles</label>
    <input id="title-search" name="q" type="search" autocomplete="off" maxlength="150" placeholder="Search titles…" value="${view.kind === 'search' ? esc(view.query) : ''}">
    <button class="search-submit" type="submit" aria-label="Search">${icon('arrow', 17)}</button>
  </form>`;
}

function chrome() {
  const categoryLinks = Object.entries(formats).map(([kind, name]) => {
    const selected = view.kind === 'browse' && view.type === kind;
    return `<a class="nav-item${selected ? ' selected' : ''}" href="#/browse/${kind}" ${selected ? 'aria-current="page"' : ''}>${icon(kind, 19)}<span>${name}</span></a>`;
  }).join('');
  document.querySelector('#sidebar').innerHTML = `${brand()}
    <nav aria-label="Main navigation"><div class="nav-group">${menu(nav)}</div>
    <div class="nav-label">Catalog</div><div class="nav-group">${categoryLinks}</div></nav>
    <div class="sidebar-bottom"><button class="nav-item" type="button" data-action="about">${icon('info', 19)}<span>About &amp; sources</span></button></div>`;
  document.querySelector('#topbar').innerHTML = `<div class="topbar-inner">
    <div class="mobile-brand">${brand()}</div><div class="topbar-title">${esc(view.kind === 'library' ? 'My library' : view.kind === 'title' ? 'Title details' : view.kind.charAt(0).toUpperCase() + view.kind.slice(1))}</div>
    ${searchBar()}
    <button class="button import secondary" type="button" data-action="import" aria-label="Import comics">${icon('plus', 19)}<span>Import comics</span></button>
  </div>`;
  document.querySelector('#mobile-nav').innerHTML = menu(nav, true);
}

function categoryTabs(selected = '') {
  return `<nav class="category-tabs" aria-label="Catalog categories">${Object.entries(formats).map(([id, name]) =>
    `<a class="category-tab${id === selected ? ' active' : ''}" href="#/browse/${id}" ${id === selected ? 'aria-current="page"' : ''}>${icon(id, 18)}${name}</a>`).join('')}</nav>`;
}

function cover(item, cls = '') {
  const tone = [...item.key].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 6;
  return `<div class="cover tone-${tone} ${cls}">
    <div class="cover-placeholder" aria-hidden="true">${icon(item.type, 34)}<span>${esc(item.title)}</span></div>
    ${item.cover ? `<img src="${esc(httpsUrl(item.cover))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}
  </div>`;
}

function remember(items) {
  for (const item of items) {
    if (cache.size >= 250 && !cache.has(item.key)) cache.delete(cache.keys().next().value);
    cache.set(item.key, item);
  }
  return items;
}

function cards(items, { resume = false } = {}) {
  remember(items);
  return `<div class="card-grid">${items.map(item => {
    const progress = library.progress[item.key];
    const href = resume ? readerUrl(item.key, item.feedPage, item.feedLanguage || item.chapterLanguage) : titleUrl(item.key);
    return `<a class="catalog-card" href="${href}" aria-label="${esc(item.title)}">
      ${cover(item)}
      <strong title="${esc(item.title)}">${esc(item.title)}</strong>
      <span class="card-meta">${resume && progress
        ? 'Page ' + (progress.index + 1) + ' of ' + progress.count
        : esc((providers[item.provider]?.name ?? '') + (item.year ? ' · ' + item.year : ''))}</span>
      ${resume && progress ? `<progress value="${progress.index + 1}" max="${progress.count}" aria-label="Reading progress"></progress>` : ''}
    </a>`;
  }).join('')}</div>`;
}

function skeleton(count = 6) {
  return `<div class="card-grid skeleton" role="status" aria-label="Loading titles">${'<div><div></div><span></span><span></span></div>'.repeat(count)}</div>`;
}

function state(glyph, title, detail, controls = '') {
  return `<div class="empty">${icon(glyph, 32)}<h2>${esc(title)}</h2><p>${esc(detail)}</p>${controls}</div>`;
}

const discoverRows = [
  ['manga', 'kitsu', 'Popular manga'], ['manhwa', 'kitsu', 'Popular manhwa'],
  ['manhua', 'kitsu', 'Popular manhua'], ['comics', 'archive', 'Comics to read'],
];
const localCatalog = new URL('../data/catalog.json', import.meta.url).href;
let discoverySnapshot;
function getDiscovery() {
  discoverySnapshot ??= fetch(localCatalog).then(r => {
    if (!r.ok) throw new Error('The starter catalog could not be loaded.');
    return r.json();
  }).catch(error => { discoverySnapshot = null; throw error; });
  return discoverySnapshot;
}

async function discover(ticket) {
  const last = Object.values(library.progress).sort((a, b) => b.time - a.time).slice(0, 6).map(row => row.item);
  main.innerHTML = `<section class="hero">
    <div class="hero-content"><p class="hero-kicker"><span></span> MANGA &amp; COMICS</p>
    <h1>Find your<br>next chapter.</h1>
    <p>Explore manga, manhwa, manhua, and classic comics in one reader.</p>
    <div class="hero-actions">${link('#/browse/manga', 'Browse manga', 'arrow', 'button primary')}${link('#/browse/comics', 'Read comics', 'book', 'button hero-secondary')}</div></div>
    </section>
    <div class="discover-tabs">${categoryTabs()}</div>
    ${last.length ? `<section class="shelf"><div class="shelf-head"><h2>Continue reading</h2>${link('#/library', 'My library', 'arrow', 'text-link')}</div>${cards(last, { resume: true })}</section>` : ''}
    ${discoverRows.map(([type, , heading]) => `<section class="shelf" aria-labelledby="shelf-${type}">
      <div class="shelf-head"><h2 id="shelf-${type}">${heading}</h2>${link('#/browse/' + type, 'View all', 'arrow', 'text-link')}</div>
      <div data-shelf="${type}">${skeleton()}</div></section>`).join('')}
    <footer class="footer">${action('about', 'About & sources', 'info', 'quiet')}</footer>`;
  let data;
  try { data = await getDiscovery(); } catch { /* Each shelf can load directly below. */ }
  await Promise.all(discoverRows.map(async ([type, provider]) => {
    try {
      const rows = directEnabled && provider === 'kitsu'
        ? (await catalog({ type, provider: 'dex', size: 6 })).items
        : data ? data[provider].filter(item => item.type === type).slice(0, 6)
          : (await catalog({ type, provider, size: 6 })).items;
      const sample = type === 'comics' ? [pepperSeries, ...rows.slice(0, 5)] : rows;
      if (ticket === renderNumber) main.querySelector('[data-shelf="' + type + '"]').innerHTML = sample.length
        ? cards(sample) : state(type, 'No titles right now', 'Open the full catalog for more results.');
    } catch {
      if (ticket === renderNumber) main.querySelector('[data-shelf="' + type + '"]').innerHTML =
        state('offline', 'Catalog unavailable', 'Check your connection or try again.');
    }
  }));
}

function controls(showSource = true) {
  return `<div class="catalog-controls">
    ${showSource ? `<label>Catalog <select data-filter="source"><option value="dex" ${view.source === 'dex' ? 'selected' : ''}>MangaDex chapters</option><option value="kitsu" ${view.source === 'kitsu' ? 'selected' : ''}>Kitsu title index</option></select></label>` : ''}
    <label>Sort <select data-filter="sort">
      <option value="popular">${view.query ? 'Relevance' : 'Popular'}</option>
      <option value="recent" ${view.sort === 'recent' ? 'selected' : ''}>Newest</option>
      <option value="title" ${view.sort === 'title' ? 'selected' : ''}>Title A–Z</option>
    </select></label></div>`;
}

function pager(page, results, pageKey = 'page') {
  if (page === 1 && !results.hasNext) return '';
  return `<nav class="pager" aria-label="Results pages">
    ${page > 1 ? link(listUrl({ [pageKey]: page - 1 }), 'Previous', 'previous', 'button secondary') : '<span></span>'}
    <span>Page ${page}</span>
    ${results.hasNext ? link(listUrl({ [pageKey]: page + 1 }), 'Next', 'next', 'button secondary advance') : '<span></span>'}
  </nav>`;
}

async function resultSection(element, options, ticket, pageKey) {
  try {
    let result = await catalog(options);
    let provider = options.provider;
    if (provider === 'dex' && options.query && result.total === 0) {
      const extra = await catalog({ ...options, provider: 'kitsu' });
      if (extra.total) {
        result = extra;
        provider = 'kitsu';
      }
    }
    if (ticket !== renderNumber) return;
    const source = providers[provider].name;
    element.innerHTML = `<div class="results-meta"><span>${esc(source)}${result.cached ? ' · Saved catalog' : ''}</span><span>${Number(result.total).toLocaleString()} catalog matches</span></div>
      ${result.items.length ? cards(result.items) : state('search', 'No titles on this page', 'Try another search or source.')}
      ${pager(options.page, result, pageKey)}`;
  } catch {
    if (ticket === renderNumber) element.innerHTML = state('offline', 'Catalog unavailable', 'Check your connection, then try loading this page again.', action('refresh', 'Try again', '', 'secondary'));
  }
}

async function browse(ticket) {
  const { type, page, sort, source } = view;
  const provider = type === 'comics' ? 'archive' : source;
  main.innerHTML = `<div class="page-head"><h1>${formats[type]}</h1>
    <p>${type === 'comics' ? 'Browse and read digitized public-domain comics.' : 'Browse series and read available chapters in ZukiManga.'}</p></div>
    ${categoryTabs(type)}${controls(provider !== 'archive')}
    ${type === 'comics' && page === 1 ? `<a class="featured-series" href="${titleUrl(pepperSeries.key)}"><img src="${pepperSeries.cover}" alt="" loading="lazy"><div><span>Open webcomic</span><strong>Pepper &amp; Carrot</strong><small>Read episodes in ZukiManga</small></div>${icon('arrow')}</a>` : ''}
    <div id="results">${skeleton(12)}</div>`;
  await resultSection(main.querySelector('#results'), { type, page, provider, sort }, ticket);
}

async function search(ticket) {
  const { query, page, comicPage, sort, source } = view;
  main.innerHTML = `<div class="page-head"><h1>Search</h1><p>Search manga, manhwa, manhua, and classic comics by title.</p></div>
    <form class="query-form" role="search" data-search>
      <label class="sr-only" for="query">Title</label><input id="query" name="q" type="search" autocomplete="off" maxlength="150" value="${esc(query)}" placeholder="Enter a title…">
      <button class="button primary" type="submit">${icon('search')}<span>Search</span></button></form>
    ${query ? `${controls()}<section class="shelf"><div class="shelf-head"><h2>Manga, manhwa &amp; manhua</h2></div>
      <div id="series-results">${skeleton()}</div></section>
      <section class="shelf"><div class="shelf-head"><h2>Comics</h2></div>${comicPage === 1 && matchText(pepperSeries, query) ? `<div class="shelf">${cards([pepperSeries])}</div>` : ''}<div id="comic-results">${skeleton()}</div></section>` :
      state('search', 'Find a title', 'Enter a title above or explore the catalog.', link('#/browse/manga', 'Browse manga', 'arrow', 'button secondary'))}`;
  if (!query) return;
  await Promise.all([
    resultSection(main.querySelector('#series-results'), { provider: source, query, page, sort }, ticket),
    resultSection(main.querySelector('#comic-results'), { provider: 'archive', query, page: comicPage, sort }, ticket, 'comics'),
  ]);
}

async function libraryScreen(ticket) {
  const saved = Object.values(library.saved);
  const last = Object.values(library.progress).sort((a, b) => b.time - a.time).slice(0, 12).map(row => row.item);
  main.innerHTML = `<div class="page-head with-action"><div><h1>My library</h1><p>Saved titles, reading progress, and comics on this device.</p></div>
    ${action('import', 'Import comics', 'plus', 'primary')}</div>
    ${last.length ? `<section class="shelf"><div class="shelf-head"><h2>Continue reading</h2></div>${cards(last, { resume: true })}</section>` : ''}
    <section class="shelf"><div class="shelf-head"><h2>Saved titles</h2></div>${saved.length ? cards(saved) :
      state('bookmark', 'No saved titles yet', 'Save a title from its details page to keep it here.', link('#/browse/manga', 'Browse catalog', 'arrow', 'button secondary'))}</section>
    <section class="shelf"><div class="shelf-head"><h2>On this device</h2></div><div id="local-books" role="status">Loading imported comics…</div></section>`;
  try {
    const items = await localBooks();
    if (ticket !== renderNumber) return;
    main.querySelector('#local-books').innerHTML = items.length ? cards(items) :
      state('file', 'No imported comics', 'Import a CBZ, ZIP, or a set of images to read offline.', action('import', 'Choose files', 'plus', 'secondary'));
  } catch {
    if (ticket === renderNumber) main.querySelector('#local-books').textContent = 'Local file storage is unavailable in this browser.';
  }
}

async function routeItem(key) {
  if (key === pepperSeries.key) return pepperSeries;
  if (key.startsWith('web:')) return (await episodes()).find(item => item.key === key);
  return cache.get(key) || library.saved[key] ||
    (key.startsWith('local:') ? (await openBook(key.slice(6)))?.item : await itemByKey(key));
}

function chapterList(title, rows, feed, itemKey, page) {
  const language = feed?.language;
  const options = [...new Set([...(feed?.languages ?? []), language])]
    .filter(code => code && code !== 'all').sort();
  if (!rows.length && !options.length && !feed?.hasNext && page === 1) return '';
  const paging = page > 1 || feed?.hasNext ? `<nav class="pager" aria-label="Chapter list pages">
    ${page > 1 ? link(titleUrl(itemKey, page - 1, language), 'Previous', 'previous', 'button secondary') : '<span></span>'}
    <span>Page ${page}</span>
    ${feed?.hasNext ? link(titleUrl(itemKey, page + 1, language), 'Next', 'next', 'button secondary advance') : '<span></span>'}
  </nav>` : '';
  const picker = options.length ? `<label>Chapter language <select data-chapter-language>
    ${['all', ...options].map(code => `<option value="${esc(code)}"${code === language ? ' selected' : ''}>${esc(languageLabel(code))}</option>`).join('')}
    </select></label>` : '';
  const missingEnglish = language === 'all' && options.length && !options.includes('en');
  return `<section class="source-actions"><div class="chapter-heading"><h2>${title}</h2>${picker}</div>
    ${missingEnglish ? '<p>This source has no hosted English chapters for this title.</p>' : ''}
    <div class="episodes">${rows.map(row =>
    link(readerUrl(row.key, row.feedPage, row.chapterLanguage),
      row.title + (language === 'all' && row.language ? ' · ' + languageLabel(row.language) : ''), 'book', 'episode')).join('')}</div>${paging}</section>`;
}

async function detail(ticket) {
  main.innerHTML = `<div role="status" class="loading">Loading title…</div>`;
  const page = view.feedPage;
  const requestedLanguage = view.chapterLanguage;
  const item = await routeItem(view.key);
  if (ticket !== renderNumber) return;
  if (!item) {
    main.innerHTML = state('book', 'Title unavailable', 'The title may have moved or may be unavailable offline.', link('#/', 'Discover', 'discover', 'button secondary'));
    return;
  }
  remember([item]);
  document.title = item.title + ' · ZukiManga';
  const canRead = item.provider === 'archive' || item.provider === 'local';
  const local = item.provider === 'local';
  const associated = local ? [] : booksForSeries(item.key).catch(() => []);
  const progress = library.progress[item.key];
  const web = item.provider === 'web';
  let chapters = web ? await episodes() : [];
  let feed;
  let series = web ? pepperSeries : null;
  let chapterError = false;
  if (!canRead && !web) {
    try {
      series = await readableSeries(item);
      feed = series && await dexChapters(series.id, page, requestedLanguage);
      chapters = (feed?.items ?? []).map(chapter => ({
        ...chapter, key: chapterKey(chapter.id), feedPage: page, chapterLanguage: feed.language,
      }));
    } catch { chapterError = true; }
  }
  const imported = await associated;
  if (ticket !== renderNumber) return;
  remember(imported);
  const seriesProgress = Object.values(library.progress).filter(row => {
    const entry = row.item;
    if (entry.provider === 'local') return imported.some(book => book.key === entry.key);
    return entry.seriesKey === series?.key && Boolean(series) &&
      (!requestedLanguage || requestedLanguage === 'all' || entry.chapterLanguage === requestedLanguage);
  }).sort((a, b) => b.time - a.time)[0];
  const startingChapter = seriesProgress?.item ?? chapters[0] ?? imported[0];
  const synopsis = seriesSummary(item.description);
  main.innerHTML = `<a class="text-link detail-back" href="${local ? '#/library' : '#/browse/' + item.type}">${icon('back', 16)} ${local ? 'My library' : formats[item.type]}</a>
    <section class="detail">
      ${cover(item, 'detail-cover')}
      <div class="detail-info"><p class="eyebrow">${formats[item.type]} <span>·</span> ${esc(providers[item.provider].name)}</p>
      <h1>${esc(item.title)}</h1>
      <p class="detail-meta">${esc([item.creator, item.year, item.status, item.count ? item.count + (local ? ' pages' : ' chapters') : ''].filter(Boolean).join(' · '))}</p>
      ${synopsis ? `<p class="description">${esc(synopsis)}</p>` : ''}
      <div class="detail-actions">
      ${canRead ? link(readerUrl(item.key), progress ? 'Continue reading' : 'Start reading', 'book', 'button primary') :
        startingChapter ? link(readerUrl(startingChapter.key, startingChapter.feedPage, startingChapter.feedLanguage || startingChapter.chapterLanguage), seriesProgress ? 'Continue reading' : 'Start reading', 'book', 'button primary') : ''}
        ${local ? action('remove-local', 'Remove file', 'close', 'secondary')
          : action('save', entrySaved(item.key) ? 'Saved' : 'Save to library', entrySaved(item.key) ? 'checked' : 'bookmark', 'secondary')}
        ${!local ? action('import-title', 'Import chapters', 'plus', 'secondary') : ''}
      </div>
      ${chapterList(web ? 'Episodes' : 'Chapters', chapters, feed, item.key, web ? 1 : page)}
      ${chapterList('On this device', imported, null, item.key, 1)}
      ${!canRead && !web && !chapters.length ? `<div class="source-actions">
        <p>${chapterError ? 'The chapter service is temporarily unavailable.' :
          'No hosted chapters' + (requestedLanguage && requestedLanguage !== 'all' ? ' in ' + esc(languageLabel(requestedLanguage)) : '') +
          (page > 1 ? ' on this page.' : ' for this title.')}</p>
        ${chapterError ? action('refresh', 'Try again', '', 'secondary') : ''}</div>` : ''}
      ${web ? `<div class="source-actions">${pepperCredit}</div>` : ''}</div>
    </section>`;
}

function closeReader() {
  if (!reader) return;
  reader.observer?.disconnect();
  for (const url of reader.urls) if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  reader = undefined;
}

function updatePosition(index) {
  if (!reader) return;
  reader.index = Math.min(reader.urls.length - 1, Math.max(0, index));
  const { item, index: current, urls } = reader;
  rememberPage(item, current, urls.length);
  const label = document.querySelector('#page-counter');
  if (label) label.textContent = 'Page ' + (current + 1) + ' / ' + urls.length;
  const select = document.querySelector('#page-picker');
  if (select) select.value = current;
  document.querySelector('[data-action="previous"]').disabled = current === 0;
  const next = document.querySelector('[data-action="next"]');
  next.disabled = current === urls.length - 1 && !reader.nextEpisode;
  next.querySelector('span').textContent = current === urls.length - 1 && reader.nextEpisode
    ? (item.provider === 'dex' ? 'Next chapter' : 'Next episode') : 'Next';
}

function goPage(index) {
  if (!reader) return;
  const current = Math.max(0, Math.min(reader.urls.length - 1, index));
  updatePosition(current);
  if (library.mode === 'scroll') {
    document.querySelector('[data-page="' + current + '"]')?.scrollIntoView({ block: 'start' });
  } else {
    document.querySelector('#reading-pages').innerHTML = pageFigure(reader.urls[current], current, false);
    window.scrollTo(0, 0);
  }
}

function pageFigure(url, index, lazy) {
  return `<figure class="reading-page" data-page="${index}">
    <img src="${esc(url)}" alt="Page ${index + 1}" ${lazy ? 'loading="lazy"' : ''} ${reader.item.provider === 'dex' ? 'crossorigin="anonymous"' : ''} decoding="async" referrerpolicy="no-referrer">
    <figcaption hidden>Page ${index + 1} could not load. <button type="button" data-action="retry-page">Retry</button></figcaption>
  </figure>`;
}

const pepperCredit = '<p>© David Revoy and contributors · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>. Full credits are included with each episode.</p>';

function chapterCredit(item) {
  if (item.provider === 'web' && item.seriesKey) return pepperCredit;
  if (item.provider !== 'dex') return '';
  const groups = (item.groups ?? []).map(group =>
    `<a href="https://mangadex.org/group/${encode(group.id)}" target="_blank" rel="noopener noreferrer">${esc(group.name)}</a>`);
  return `<p>Chapter provided by <a href="https://mangadex.org/" target="_blank" rel="noopener noreferrer">MangaDex</a>${groups.length ? ' · ' + groups.join(', ') : ''}</p>`;
}

function paintReader() {
  const current = reader;
  current.observer?.disconnect();
  const { item, urls, index } = current;
  const credit = chapterCredit(item);
  const scroll = library.mode === 'scroll';
  main.innerHTML = `<div class="reader">
    <header class="reader-toolbar">
      <a href="${titleUrl(item.seriesKey ?? item.key, item.feedPage, item.feedLanguage)}" class="icon-button" aria-label="Back to title">${icon('back')}</a>
      <h1 title="${esc(item.title)}">${esc(item.title)}</h1>
      <div class="reader-options"><label>${icon(scroll ? 'scroll' : 'page', 17)}<span class="sr-only">Reading mode</span>
      <select data-reader="mode"><option value="page">Paged</option><option value="scroll" ${scroll ? 'selected' : ''}>Scroll</option></select></label>
      <label><span class="sr-only">Reading direction</span><select data-reader="direction" ${scroll ? 'disabled' : ''}><option value="ltr">Left to right</option><option value="rtl" ${library.direction === 'rtl' ? 'selected' : ''}>Right to left</option></select></label></div>
    </header>
    <section id="reading-pages" class="reading-pages ${scroll ? 'scroll-pages' : 'paged'}" aria-label="Comic pages">
    ${scroll ? urls.map((url, index) => pageFigure(url, index, true)).join('') : pageFigure(urls[index], index, false)}
    </section>
    ${credit ? `<aside class="reader-credit">${credit}</aside>` : ''}
    <footer class="reader-controls">
      ${action('previous', 'Previous', 'previous', 'secondary')}
      <label class="page-control"><span id="page-counter"></span><select id="page-picker" data-reader="jump" aria-label="Jump to a page">
      ${urls.map((_, i) => `<option value="${i}">Page ${i + 1}</option>`).join('')}</select></label>
      ${action('next', 'Next', 'next', 'secondary advance')}
    </footer>
  </div>`;
  updatePosition(index);
  if (!scroll) return;
  requestAnimationFrame(() => {
    if (reader !== current || library.mode !== 'scroll') return;
    document.querySelector('[data-page="' + index + '"]')?.scrollIntoView({ block: 'start' });
    const visible = new Map();
    current.observer = new IntersectionObserver(entries => {
      if (reader !== current) return;
      for (const entry of entries) {
        const page = Number(entry.target.dataset.page);
        if (entry.isIntersecting) visible.set(page, entry.intersectionRect.height);
        else visible.delete(page);
      }
      let mostVisible = 0;
      let next = current.index;
      for (const [page, height] of visible) if (height > mostVisible) { next = page; mostVisible = height; }
      if (next !== current.index) updatePosition(next);
    }, { rootMargin: '-60px 0px -64px 0px', threshold: [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1] });
    main.querySelectorAll('[data-page]').forEach(page => current.observer.observe(page));
  });
}

async function openReader(ticket) {
  main.innerHTML = `<div role="status" class="loading">Opening reader…</div>`;
  const key = view.key;
  if (key.startsWith('dex-chapter:')) {
    await openDexReader(key, view.feedPage, view.chapterLanguage, ticket);
    return;
  }
  const item = await routeItem(key);
  if (ticket !== renderNumber) return;
  if (!item || (!['archive', 'local'].includes(item.provider) && !item.pages)) {
    main.innerHTML = state('book', 'Reader unavailable', 'Open the title details for reading options.', link(titleUrl(key), 'Back to title', 'back', 'button secondary'));
    return;
  }
  let urls = null;
  let nextEpisode;
  if (item.provider === 'web') {
    const chapters = await episodes();
    urls = item.pages;
    nextEpisode = chapters[chapters.findIndex(chapter => chapter.key === key) + 1];
  } else if (item.provider === 'archive') {
    try { urls = await archivePages(item); } catch { /* The title remains available when scans go offline. */ }
  } else {
    const book = await openBook(item.id);
    if (ticket !== renderNumber) return;
    urls = book?.pages.map(page => URL.createObjectURL(page)) ?? null;
  }
  if (ticket !== renderNumber) return;
  if (!urls?.length) {
    main.innerHTML = state('book', 'No pages available', 'The source did not provide pages for this title.', link(titleUrl(key), 'Back to title', 'back', 'button secondary'));
    return;
  }
  const index = Math.min(urls.length - 1, library.progress[key]?.index ?? 0);
  reader = { item, urls, index, nextEpisode };
  document.title = 'Reading ' + item.title + ' · ZukiManga';
  paintReader();
}

async function openDexReader(key, page, feedLanguage, ticket) {
  const chapter = await dexChapter(key.slice('dex-chapter:'.length));
  if (ticket !== renderNumber) return;
  if (!chapter) {
    main.innerHTML = state('book', 'Chapter unavailable', 'This chapter has no pages available in the app.', link('#/browse/manga', 'Browse titles', 'back', 'button secondary'));
    return;
  }
  const { series, pages, groups } = chapter;
  const chapterLanguage = chapter.language ?? 'en';
  const item = { ...series, id: chapter.id, key, seriesKey: series.key, feedPage: page,
    chapterLanguage, feedLanguage, title: series.title + ' · ' + chapter.title, groups };
  remember([series]);
  let nextEpisode;
  try {
    const feed = await dexChapters(series.id, page, feedLanguage || chapterLanguage);
    const i = feed?.items.findIndex(row => row.id === chapter.id) ?? -1;
    const isNext = row => row.language === chapterLanguage && (row.number == null || row.number !== chapter.number);
    let next = i >= 0 ? feed.items.slice(i + 1).find(isNext) : null;
    let nextPage = page;
    if (i >= 0 && !next && feed.hasNext) {
      nextPage++;
      next = (await dexChapters(series.id, nextPage, feedLanguage || chapterLanguage))?.items.find(isNext);
    }
    if (next) nextEpisode = { key: chapterKey(next.id), feedPage: nextPage, chapterLanguage: feedLanguage || chapterLanguage };
  } catch { /* The selected chapter can still be read. */ }
  if (ticket !== renderNumber) return;
  const urls = Array.from({ length: pages }, (_, i) => chapterImage(chapter.id, i));
  const index = Math.min(urls.length - 1, library.progress[key]?.index ?? 0);
  reader = { item, urls, index, nextEpisode };
  document.title = 'Reading ' + item.title + ' · ZukiManga';
  paintReader();
}

function openDialog(heading, body) {
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${heading}</h2><form method="dialog"><button class="icon-button" aria-label="Close">${icon('close')}</button></form></div>${body}`;
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  dialog.showModal();
}

function about() {
  openDialog('About ZukiManga', `<p>Browse series, save titles, and read public-domain comics or your own files. Your library and progress stay on this device.</p>
    <ul class="about-sources">${sourceList.map(([id, source]) => `<li><a href="${source.url}" target="_blank" rel="noopener noreferrer">${source.name} ${icon('external', 14)}</a>
      <span>${({ kitsu: 'Live series metadata', dex: 'Manga, manhwa, and manhua chapters and translator credits', archive: 'Public-domain comics and scans', web: 'Open webcomic episodes' })[id]}</span></li>`).join('')}</ul>
    <p>Use your browser’s Install app menu to add ZukiManga to your home screen.</p>
    ${installPrompt ? action('install', 'Install ZukiManga', 'down', 'primary') : ''}`);
}

async function render() {
  const ticket = ++renderNumber;
  closeReader();
  view = parsePath();
  document.body.classList.toggle('reading', view.kind === 'reader');
  document.title = 'ZukiManga';
  window.scrollTo(0, 0);
  chrome();
  try {
    await ({ discover, browse, search, library: libraryScreen, title: detail, reader: openReader })[view.kind](ticket);
  } catch {
    if (ticket === renderNumber) main.innerHTML = state('info', 'Couldn’t open this page', 'Check your connection or try again.', action('refresh', 'Try again', '', 'secondary'));
  }
}

document.addEventListener('submit', event => {
  if (!event.target.matches('[data-search]')) return;
  event.preventDefault();
  const query = String(new FormData(event.target).get('q') ?? '').trim().slice(0, 150);
  location.hash = '#/search' + (query ? '?q=' + encode(query) : '');
});

document.addEventListener('change', event => {
  const el = event.target;
  if (Object.hasOwn(el.dataset, 'chapterLanguage')) {
    location.hash = titleUrl(view.key, 1, el.value);
    return;
  }
  if (el.dataset.filter) {
    location.hash = listUrl({ [el.dataset.filter]: el.value, page: 1, comicPage: 1 });
  }
  if (el.dataset.reader === 'jump') goPage(Number(el.value));
  if (el.dataset.reader === 'mode' || el.dataset.reader === 'direction') {
    library[el.dataset.reader] = el.value;
    persist();
    if (el.dataset.reader === 'mode') paintReader();
  }
});

document.addEventListener('click', async event => {
  if (event.target.closest('.skip')) {
    event.preventDefault();
    main.focus();
    main.scrollIntoView({ block: 'start' });
    return;
  }
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const name = button.dataset.action;
  if (name === 'about') about();
  if (name === 'import' || name === 'import-title') {
    pendingImportTitle = name === 'import-title' ? cache.get(view.key) : undefined;
    files.click();
  }
  if (name === 'refresh') render();
  if (name === 'previous') goPage(reader.index - 1);
  if (name === 'next') {
    if (reader.index === reader.urls.length - 1 && reader.nextEpisode) {
      location.hash = readerUrl(reader.nextEpisode.key, reader.nextEpisode.feedPage, reader.nextEpisode.chapterLanguage);
    }
    else goPage(reader.index + 1);
  }
  if (name === 'retry-page') {
    const img = button.closest('figure').querySelector('img');
    img.hidden = false;
    button.closest('figcaption').hidden = true;
    img.src = img.src;
  }
  if (name === 'save') {
    const key = view.key;
    const item = cache.get(key);
    if (!item) return;
    const saved = saveItem(item);
    const isSaved = entrySaved(key);
    button.innerHTML = icon(isSaved ? 'checked' : 'bookmark') + '<span>' + (isSaved ? 'Saved' : 'Save to library') + '</span>';
    message(saved ? (isSaved ? 'Saved to your library.' : 'Removed from your library.') : 'This browser could not save the change.');
  }
  if (name === 'remove-local') {
    const item = cache.get(view.key);
    if (!item || !confirm('Remove this comic from ZukiManga on this device?')) return;
    try {
      await removeBook(item.id);
      cache.delete(item.key);
      location.hash = '#/library';
      message('Comic removed.');
    } catch { message('The comic could not be removed.'); }
  }
  if (name === 'install' && installPrompt) {
    const prompt = installPrompt;
    installPrompt = null;
    dialog.close();
    await prompt.prompt();
  }
});

files.addEventListener('change', async () => {
  const title = pendingImportTitle;
  pendingImportTitle = undefined;
  const selection = [...files.files];
  files.value = '';
  if (!selection.length) return;
  message('Importing comic…');
  try {
    const book = await readImport(selection);
    const item = await addBook(book.title || 'Imported comic', book.pages, title);
    remember([item]);
    location.hash = readerUrl(item.key);
    message('Comic saved for offline reading.');
  } catch (error) { message(error.message || 'The comic could not be imported.'); }
});

document.addEventListener('error', event => {
  const img = event.target;
  if (!(img instanceof HTMLImageElement)) return;
  if (img.closest('.cover')) img.hidden = true;
  if (img.closest('.reading-page')) {
    img.hidden = true;
    img.nextElementSibling.hidden = false;
  }
}, true);

document.addEventListener('keydown', event => {
  if (!reader || dialog.open || /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) return;
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
  if (step) {
    event.preventDefault();
    goPage(reader.index + step * (library.direction === 'rtl' && library.mode === 'page' ? -1 : 1));
  }
});

let touchStart;
main.addEventListener('touchstart', event => {
  if (reader && library.mode === 'page' && event.target.closest('.reading-page') && event.touches.length === 1) {
    touchStart = { x: event.touches[0].clientX, y: event.touches[0].clientY };
  } else touchStart = undefined;
}, { passive: true });
main.addEventListener('touchend', event => {
  if (!touchStart || !reader) return;
  const dx = event.changedTouches[0].clientX - touchStart.x;
  const dy = event.changedTouches[0].clientY - touchStart.y;
  touchStart = undefined;
  if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    goPage(reader.index + (dx < 0 ? 1 : -1) * (library.direction === 'rtl' ? -1 : 1));
  }
}, { passive: true });

window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; });
window.addEventListener('hashchange', render);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* Browsing still works without offline support. */ });
}
render();
