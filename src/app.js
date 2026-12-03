import { archivePages, catalog, formats, httpsUrl, itemByKey, matchText, providers, readableSeries, seriesSummary } from './catalog.js';
import { addBook, booksForSeries, entrySaved, library, localBooks, openBook, rememberPage, removeBook, saveItem } from './library.js';
import { readImport } from './import.js';
import { icon } from './icons.js';
import { episodes, pepperSeries } from './episodes.js';
import { chapterCoverage, matchingEnglishChapter, nextChapterGap, nextEnglishChapter } from './chapters.js';
import { chapterImage, chapterKey, dexChapter, dexChapterIndex, directEnabled } from './direct.js';
import { bestReadingSource, extraSourcesEnabled, isExtraSource, sourceReader, webSources } from './sources.js';
import { readZoom, saveZoom } from './reader-layout.js';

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
const sourceList = Object.entries(providers).filter(([id]) => id !== 'local' && (extraSourcesEnabled || !isExtraSource(id)));
const encode = encodeURIComponent;
function feedQuery(page) {
  return page > 1 ? '?feed=' + page : '';
}
const titleUrl = (key, page) => '#/title/' + encode(key) + feedQuery(page);
const readerUrl = (key, page) => '#/reader/' + encode(key) + feedQuery(page);
const defaultSource = extraSourcesEnabled ? 'all' : directEnabled ? 'dex' : 'kitsu';
let readingZoom = readZoom();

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
  const type = Object.hasOwn(formats, key) ? key : 'manga';
  let source = p.get('source');
  if (kind === 'browse' && webSources[source] && !webSources[source].formats.includes(type)) source = defaultSource;
  return {
    kind: ['browse', 'search', 'library', 'title', 'reader'].includes(kind) ? kind : 'discover',
    type,
    key,
    page,
    query: (p.get('q') || '').slice(0, 150),
    source: ['dex', 'kitsu', ...(extraSourcesEnabled ? ['all', ...Object.keys(webSources)] : [])].includes(source) ? source : defaultSource,
    sort: ['title', 'recent'].includes(p.get('sort')) ? p.get('sort') : 'popular',
    comicPage: Math.min(10000, Math.max(1, Math.floor(Number(p.get('comics')) || 1))),
    feedPage: Math.min(100, Math.max(1, Math.floor(Number(p.get('feed')) || 1))),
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
    const href = resume ? readerUrl(item.key, item.feedPage) : titleUrl(item.key);
    return `<a class="catalog-card" href="${href}" aria-label="${esc(item.title)}">
      ${cover(item)}
      <strong title="${esc(item.title)}">${esc(item.title)}</strong>
      <span class="card-meta">${resume && progress
        ? 'Page ' + (progress.index + 1) + ' of ' + progress.count
        : esc((providers[item.provider]?.name ?? '') + (item.year ? ' · ' + item.year : '') + (item.provider === 'kitsu' ? ' · Title index' : item.chapterAvailability === 'unverified' ? ' · Availability unchecked' : ''))}</span>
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
  const last = Object.values(library.progress).filter(row => !row.item.key.startsWith('dex-chapter:') || row.item.chapterLanguage === 'en').sort((a, b) => b.time - a.time).slice(0, 6).map(row => row.item);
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
        ? (await catalog({ type, provider: extraSourcesEnabled ? 'all' : 'dex', size: 6 })).items.slice(0, 6)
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
    ${showSource ? `<label>Catalog <select data-filter="source">${[...(extraSourcesEnabled ? ['all', ...Object.keys(webSources).filter(id => view.kind === 'search' || webSources[id].formats.includes(view.type))] : []), 'dex', 'kitsu'].map(id => `<option value="${id}" ${view.source === id ? 'selected' : ''}>${id === 'all' ? 'All English reading sources' : esc(providers[id].name)}${id === 'kitsu' ? ' title index' : ''}</option>`).join('')}</select></label>` : ''}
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
    const result = await catalog(options);
    const provider = options.provider;
    if (ticket !== renderNumber) return;
    const source = result.federated ? result.sources.map(id => providers[id].name).join(' + ') : providers[provider].name;
    element.innerHTML = `<div class="results-meta"><span>${esc(source)}${result.cached ? ' · Includes saved catalog entries' : ''}</span><span>${Number(result.estimated ? result.items.length : result.total).toLocaleString()} ${result.estimated ? 'matches on this page' : 'catalog matches'}</span></div>
      ${result.items.length ? cards(result.items) : state('search', 'No titles on this page', 'Try another search or source.')}
      ${result.failedSources?.length ? `<p class="source-status">Some sources could not be reached: ${esc(result.failedSources.map(id => providers[id].name).join(', '))}. Available results are shown.</p>` : ''}
      ${pager(options.page, result, pageKey)}`;
  } catch (error) {
    if (ticket === renderNumber) element.innerHTML = state('offline', 'Catalog unavailable', isExtraSource(options.provider) ? error.message : 'Check your connection, then try loading this page again.', action('refresh', 'Try again', '', 'secondary'));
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
  if (!rows.length && !feed?.hasNext && page === 1) return '';
  const paging = page > 1 || feed?.hasNext ? `<nav class="pager" aria-label="Chapter list pages">
    ${page > 1 ? link(titleUrl(itemKey, page - 1), 'Previous', 'previous', 'button secondary') : '<span></span>'}
    <span>Page ${page}</span>
    ${feed?.hasNext ? link(titleUrl(itemKey, page + 1), 'Next', 'next', 'button secondary advance') : '<span></span>'}
  </nav>` : '';
  return `<section class="source-actions"><div class="chapter-heading"><h2>${title}</h2></div>
    ${feed ? `<p>${feed.total} English chapter entries. Full source index loaded; individual page availability is checked when opened.</p>` : ''}
    <div class="episodes">${rows.map(row =>
      link(readerUrl(row.key, row.feedPage), row.title, 'book', 'episode')).join('')}</div>${paging}</section>`;
}

function coverageNotice(coverage) {
  if (!coverage) return '';
  const gaps = coverage.gaps.slice(0, 8).map(gap =>
    (gap.volume ? 'Vol. ' + gap.volume + ': ' : '') + (gap.from === gap.to ? gap.from : gap.from + '–' + gap.to));
  const tailMissing = coverage.expectedLast != null && coverage.lastAvailable != null && coverage.lastAvailable < coverage.expectedLast;
  if (!gaps.length && !tailMissing) return '';
  const summary = gaps.length ? 'Numbering gaps in this source: ' + gaps.join(', ') + (coverage.gaps.length > 8 ? '…' : '') + '.' : '';
  const tail = tailMissing ? 'The source ends at chapter ' + coverage.lastAvailable + '; the catalog lists chapter ' + coverage.expectedLast + '.' : '';
  return `<div class="source-actions"><p>${esc([summary, tail].filter(Boolean).join(' '))}</p><p>This source does not provide a verified complete English edition.</p></div>`;
}

async function detail(ticket) {
  main.innerHTML = `<div role="status" class="loading">Loading title…</div>`;
  let page = view.feedPage;
  let item = await routeItem(view.key);
  if (item && isExtraSource(item.provider) && extraSourcesEnabled) item = { ...item, ...await sourceReader.item(item.provider, item.id) };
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
  let chapterIndex = [];
  let choices = [];
  let alternativeFailures = 0;
  if (!canRead && !web) {
    try {
      series = isExtraSource(item.provider) ? await sourceReader.item(item.provider, item.id) : await readableSeries(item);
      if (series) {
        const index = isExtraSource(series.provider) ? await sourceReader.chapters(series) :
          (await dexChapterIndex(series.id)).map((row, i) => ({ ...row, key: chapterKey(row.id), feedPage: Math.floor(i / 100) + 1, chapterLanguage: 'en' }));
        choices.push({ series, chapters: index });
      }
    } catch { chapterError = true; }
    const primary = choices[0];
    const expected = series?.lastChapter ?? item.lastChapter;
    const coverage = primary && chapterCoverage(primary.chapters, expected);
    const needsAlternative = !primary?.chapters.length || coverage.gaps.length ||
      (coverage.expectedLast != null && coverage.lastAvailable < coverage.expectedLast);
    if (extraSourcesEnabled && needsAlternative) {
      if (ticket !== renderNumber) return;
      main.querySelector('[role="status"]').textContent = 'Checking English reading sources…';
      const alternatives = await sourceReader.alternatives(item);
      choices.push(...alternatives.choices);
      alternativeFailures = alternatives.failed;
    }
    const selected = bestReadingSource(choices, expected);
    if (selected) {
      series = selected.series;
      chapterIndex = selected.chapters;
      page = Math.min(page, Math.max(1, Math.ceil(chapterIndex.length / 100)));
      feed = { total: chapterIndex.length, hasNext: page * 100 < chapterIndex.length };
      chapters = chapterIndex.slice((page - 1) * 100, page * 100);
      chapterError = false;
      remember(choices.map(choice => choice.series));
    }
  }
  const imported = await associated;
  if (ticket !== renderNumber) return;
  remember(imported);
  const seriesProgress = Object.values(library.progress).filter(row => {
    const entry = row.item;
    if (entry.provider === 'local') return imported.some(book => book.key === entry.key);
    return entry.seriesKey === series?.key && Boolean(series) &&
      entry.chapterLanguage === 'en';
  }).sort((a, b) => b.time - a.time)[0];
  const startingChapter = seriesProgress?.item ?? chapterIndex[0] ?? chapters[0] ?? imported[0];
  const coverage = feed ? chapterCoverage(chapterIndex, series.lastChapter ?? item.lastChapter) : null;
  const publisherLinks = (series?.links ?? item.links ?? []).filter(row => row.name === 'Official English edition' && httpsUrl(row.url));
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
        startingChapter ? link(readerUrl(startingChapter.key, startingChapter.feedPage), seriesProgress ? 'Continue reading' : 'Start reading', 'book', 'button primary') : ''}
        ${local ? action('remove-local', 'Remove file', 'close', 'secondary')
          : action('save', entrySaved(item.key) ? 'Saved' : 'Save to library', entrySaved(item.key) ? 'checked' : 'bookmark', 'secondary')}
        ${!local ? action('import-title', 'Import chapters', 'plus', 'secondary') : ''}
      </div>
      ${feed ? `<p class="source-status">Reading from ${esc(providers[series.provider].name)}. Chapters stay in this edition’s order.</p>` : ''}
      ${choices.length > 1 ? `<section class="source-actions"><h2>Reading sources</h2>${choices.map(choice => link(titleUrl(choice.series.key), providers[choice.series.provider].name + ' · ' + choice.chapters.length + ' English chapter entries', 'book', 'button secondary')).join('')}</section>` : ''}
      ${item.alternativeSources?.length ? `<section class="source-actions"><h2>Other reading sources</h2>${item.alternativeSources.map(alternative => link(titleUrl(alternative.key), providers[alternative.provider].name, 'book', 'button secondary')).join('')}</section>` : ''}
      ${alternativeFailures ? '<p class="source-status">An additional source could not be reached. Its coverage is unknown.</p>' : ''}
      ${chapterList(web ? 'Episodes' : 'English chapters', chapters, feed, item.key, web ? 1 : page)}
      ${coverageNotice(coverage)}
      ${publisherLinks.map(row => `<div class="source-actions"><a class="button secondary" href="${esc(httpsUrl(row.url))}" target="_blank" rel="noopener noreferrer">${esc(row.name)}</a></div>`).join('')}
      ${chapterList('On this device', imported, null, item.key, 1)}
      ${!canRead && !web && !chapters.length ? `<div class="source-actions">
        <p>${chapterError ? 'The complete English chapter list could not be loaded. Try again.' :
          'No hosted English chapters' +
          (page > 1 ? ' on this page.' : ' for this title.')}</p>
        ${chapterError ? action('refresh', 'Try again', '', 'secondary') : ''}
        ${extraSourcesEnabled ? link('#/search?q=' + encode(item.title) + '&source=weeb', 'Search Weeb Central', 'search', 'button secondary') : ''}
        <p>English editions can be missing or restricted by the source or publisher. A title listing does not guarantee readable chapters.</p></div>` : ''}
      ${web ? `<div class="source-actions">${pepperCredit}</div>` : ''}</div>
    </section>`;
}

function closeReader() {
  if (!reader) return;
  reader.observer?.disconnect();
  reader.restoreObserver?.disconnect();
  reader.resumeController?.abort();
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
}

function pageFigure(url, index, lazy) {
  return `<figure class="reading-page" data-page="${index}">
    <img src="${esc(url)}" alt="Page ${index + 1}" ${lazy ? 'loading="lazy"' : ''} ${reader.item.provider === 'dex' ? 'crossorigin="anonymous"' : ''} decoding="async" referrerpolicy="no-referrer">
    <figcaption hidden>Page ${index + 1} could not load. <button type="button" data-action="retry-page">Retry</button>${reader.item.provider === 'katana' ? ' <button type="button" data-action="reload-chapter">Refresh page links</button>' : ''}${extraSourcesEnabled && reader.chapter ? ' <button type="button" data-action="change-source">Try another English source</button>' : ''}</figcaption>
  </figure>`;
}

const pepperCredit = '<p>© David Revoy and contributors · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>. Full credits are included with each episode.</p>';

function chapterCredit(item) {
  if (item.provider === 'web' && item.seriesKey) return pepperCredit;
  if (isExtraSource(item.provider)) return `<p>Chapter provided by <a href="${esc(providers[item.provider].url)}" target="_blank" rel="noopener noreferrer">${esc(providers[item.provider].name)}</a></p>`;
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
  const gap = current.chapter && nextChapterGap(current.chapter, current.nextEpisode);
  main.innerHTML = `<div class="reader">
    <header class="reader-toolbar">
      <a href="${titleUrl(item.seriesKey ?? item.key, item.feedPage)}" class="icon-button" aria-label="Back to title">${icon('back')}</a>
      <h1 title="${esc(item.title)}">${esc(item.title)}</h1>
      <span id="page-counter" class="reader-progress" aria-label="Reading progress"></span>
      <div class="reader-zoom" role="group" aria-label="Reading size">
        <button type="button" class="icon-button" data-action="zoom-out" aria-label="Smaller pages" ${readingZoom === 100 ? 'disabled' : ''}>−</button>
        <button type="button" id="zoom-level" data-action="zoom-reset" aria-label="Reset to fit width">${readingZoom}%</button>
        <button type="button" class="icon-button" data-action="zoom-in" aria-label="Larger pages" ${readingZoom === 200 ? 'disabled' : ''}>+</button>
      </div>
    </header>
    <div class="reader-viewport" style="--reading-zoom:${readingZoom / 100}"><section id="reading-pages" class="reading-pages scroll-pages" aria-label="Comic pages">
    ${urls.map((url, index) => pageFigure(url, index, index !== current.index)).join('')}
    </section></div>
    ${current.chapterIndexError ? `<aside class="reader-credit"><p>The complete chapter list could not be loaded. The next chapter is not verified.</p>${action('refresh', 'Retry chapters', '', 'secondary')}</aside>` : ''}
    ${credit ? `<aside class="reader-credit">${credit}</aside>` : ''}
    ${gap ? `<aside class="reader-credit"><p>This source does not list ${gap.from === gap.to ? 'chapter ' + gap.from : 'chapters ' + gap.from + '–' + gap.to} between these entries.</p>${extraSourcesEnabled ? action('find-next-chapter', 'Find chapter ' + gap.from + ' in another source', '', 'secondary') : ''}</aside>` : ''}
    ${current.nextEpisode ? `<footer class="reader-controls">${action('next', gap ? 'Next listed · Chapter ' + current.nextEpisode.number : item.provider === 'web' ? 'Next episode' : 'Next chapter', 'next', 'primary advance')}</footer>` : ''}
  </div>`;
  updatePosition(index);
  requestAnimationFrame(() => {
    if (reader !== current) return;
    const toolbarHeight = Math.ceil(main.querySelector('.reader-toolbar').getBoundingClientRect().height);
    main.querySelector('.reader').style.setProperty('--reader-toolbar-height', toolbarHeight + 'px');
    document.querySelector('[data-page="' + index + '"]')?.scrollIntoView({ block: 'start' });
    // Lazy images above a saved page can change height after the initial scroll.
    // Keep that page anchored until the reader starts interacting with the document.
    if (index > 0) {
      current.restoring = true;
      current.resumeController = new AbortController();
      const stopRestoring = () => {
        current.restoring = false;
        current.restoreObserver.disconnect();
        current.resumeController.abort();
      };
      current.restoreObserver = new ResizeObserver(() => {
        if (reader === current && current.restoring)
          document.querySelector('[data-page="' + index + '"]')?.scrollIntoView({ block: 'start' });
      });
      [...main.querySelectorAll('[data-page]')].slice(0, index + 1).forEach(page => current.restoreObserver.observe(page));
      for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
        window.addEventListener(type, stopRestoring, { passive: true, signal: current.resumeController.signal });
    }
    const visible = new Map();
    current.observer = new IntersectionObserver(entries => {
      if (reader !== current) return;
      for (const entry of entries) {
        const page = Number(entry.target.dataset.page);
        if (entry.isIntersecting) visible.set(page, entry.intersectionRect.height);
        else visible.delete(page);
      }
      if (current.restoring) return;
      let mostVisible = 0;
      let next = current.index;
      for (const [page, height] of visible) if (height > mostVisible) { next = page; mostVisible = height; }
      if (next !== current.index) updatePosition(next);
    }, { rootMargin: '-' + toolbarHeight + 'px 0px 0px 0px', threshold: [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1] });
    main.querySelectorAll('[data-page]').forEach(page => current.observer.observe(page));
  });
}

async function openReader(ticket) {
  main.innerHTML = `<div role="status" class="loading">Opening reader…</div>`;
  const key = view.key;
  if (key.startsWith('dex-chapter:')) {
    await openDexReader(key, view.feedPage, ticket);
    return;
  }
  if (key.startsWith('source-chapter:') && extraSourcesEnabled) {
    await openSourceReader(key, ticket);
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

async function openSourceReader(key, ticket) {
  const { series, current, next, pages } = await sourceReader.chapter(key);
  if (ticket !== renderNumber) return;
  const item = { ...series, id: current.id, key, seriesKey: series.key, feedPage: current.feedPage, chapterLanguage: 'en',
    title: series.title + ' · ' + current.title };
  remember([series]);
  const index = Math.min(pages.length - 1, library.progress[key]?.index ?? 0);
  reader = { item, urls: pages, index, nextEpisode: next, series, chapter: current };
  document.title = 'Reading ' + item.title + ' · ZukiManga';
  paintReader();
}

async function openDexReader(key, page, ticket) {
  const chapter = await dexChapter(key.slice('dex-chapter:'.length));
  if (ticket !== renderNumber) return;
  if (!chapter || chapter.language !== 'en') {
    main.innerHTML = state('book', 'English chapter unavailable', 'This chapter has no pages available in the app.', link('#/browse/manga', 'Browse titles', 'back', 'button secondary'));
    return;
  }
  const { series, pages, groups } = chapter;
  const chapterLanguage = 'en';
  const item = { ...series, id: chapter.id, key, seriesKey: series.key, feedPage: page,
    chapterLanguage, title: series.title + ' · ' + chapter.title, groups };
  remember([series]);
  let nextEpisode;
  let chapterIndexError = false;
  try {
    const chapters = await dexChapterIndex(series.id);
    const next = nextEnglishChapter(chapters, chapter);
    if (next) nextEpisode = { ...next, key: chapterKey(next.id), feedPage: Math.floor(chapters.indexOf(next) / 100) + 1, chapterLanguage };
  } catch { chapterIndexError = true; }
  if (ticket !== renderNumber) return;
  const urls = Array.from({ length: pages }, (_, i) => chapterImage(chapter.id, i));
  const index = Math.min(urls.length - 1, library.progress[key]?.index ?? 0);
  reader = { item, urls, index, nextEpisode, chapterIndexError, series, chapter };
  document.title = 'Reading ' + item.title + ' · ZukiManga';
  paintReader();
}

async function anotherChapterSource(current) {
  const alternatives = await sourceReader.alternatives(current.series);
  const choices = alternatives.choices.map(choice => ({ ...choice, match: matchingEnglishChapter(choice.chapters, current.chapter) })).filter(choice => choice.match);
  const best = bestReadingSource(choices, current.series.lastChapter);
  if (best) return best.match;
  if (current.series.provider !== 'dex') {
    const series = await readableSeries(current.series);
    if (series) {
      const chapters = await dexChapterIndex(series.id);
      const match = matchingEnglishChapter(chapters, current.chapter);
      if (match) return { ...match, key: chapterKey(match.id), feedPage: Math.floor(chapters.indexOf(match) / 100) + 1 };
    }
  }
  return null;
}

function openDialog(heading, body) {
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${heading}</h2><form method="dialog"><button class="icon-button" aria-label="Close">${icon('close')}</button></form></div>${body}`;
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  dialog.showModal();
}

function about() {
  openDialog('About ZukiManga', `<p>Browse series, save titles, and read public-domain comics or your own files. Your library and progress stay on this device.</p>
    <ul class="about-sources">${sourceList.map(([id, source]) => `<li><a href="${source.url}" target="_blank" rel="noopener noreferrer">${source.name} ${icon('external', 14)}</a>
      <span>${({ katana: 'English manga, manhwa and manhua chapters', pill: 'English manga chapters', weeb: 'English chapters; source verification may limit access', kitsu: 'Live series metadata', dex: 'Manga, manhwa, and manhua chapters and translator credits', archive: 'Public-domain comics and scans', web: 'Open webcomic episodes' })[id]}</span></li>`).join('')}</ul>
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
  } catch (error) {
    if (ticket === renderNumber) main.innerHTML = state('info', 'Couldn’t open this page',
      extraSourcesEnabled && (view.key.startsWith('source-chapter:') || isExtraSource(view.key.split(':')[0])) ? error.message : 'Check your connection or try again.', action('refresh', 'Try again', '', 'secondary'));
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
  if (el.dataset.filter) {
    location.hash = listUrl({ [el.dataset.filter]: el.value, page: 1, comicPage: 1 });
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
  if (reader && ['zoom-in', 'zoom-out', 'zoom-reset'].includes(name)) {
    const current = reader, index = current.index;
    current.restoring = false;
    current.restoreObserver?.disconnect();
    current.resumeController?.abort();
    readingZoom = saveZoom(name === 'zoom-reset' ? 100 : readingZoom + (name === 'zoom-in' ? 25 : -25));
    main.querySelector('.reader-viewport').style.setProperty('--reading-zoom', readingZoom / 100);
    main.querySelector('#zoom-level').textContent = readingZoom + '%';
    main.querySelector('[data-action="zoom-out"]').disabled = readingZoom === 100;
    main.querySelector('[data-action="zoom-in"]').disabled = readingZoom === 200;
    requestAnimationFrame(() => {
      if (reader === current) document.querySelector('[data-page="' + index + '"]')?.scrollIntoView({ block: 'start', inline: 'start' });
    });
  }
  if (name === 'next' && reader?.nextEpisode) {
    location.hash = readerUrl(reader.nextEpisode.key, reader.nextEpisode.feedPage);
  }
  if (name === 'retry-page') {
    const img = button.closest('figure').querySelector('img');
    img.hidden = false;
    button.closest('figcaption').hidden = true;
    img.src = img.src;
  }
  if (['change-source', 'find-next-chapter'].includes(name) && reader?.chapter) {
    const current = reader;
    button.disabled = true;
    button.textContent = 'Checking English sources…';
    try {
      const gap = name === 'find-next-chapter' && nextChapterGap(current.chapter, current.nextEpisode);
      const match = await anotherChapterSource(gap ? { ...current, chapter: { ...current.chapter, number: String(gap.from) } } : current);
      if (reader !== current) return;
      if (match) location.hash = readerUrl(match.key, match.feedPage);
      else message('No other matching English chapter was found in the sources reached.');
    } catch { if (reader === current) message('Other reading sources could not be reached. Try again.'); }
    finally { button.disabled = false; button.textContent = 'Try another English source'; }
  }
  if (name === 'reload-chapter' && reader?.item.provider === 'katana') {
    const current = reader;
    button.disabled = true;
    try {
      await sourceReader.chapter(current.item.key, { refresh: true });
      if (reader === current) render();
    } catch { message('Fresh page links could not be loaded. Try again.'); }
    finally { button.disabled = false; }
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

window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; });
window.addEventListener('hashchange', render);
if (!globalThis.ZukiMangaAndroid && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* Browsing still works without offline support. */ });
}
render();
