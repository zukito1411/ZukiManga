import { archivePages, bundledCatalog, cachedReadingCatalog, catalog, formats, httpsUrl, itemByKey, matchText, seriesSummary } from './catalog.js';
import { addBook, booksForSeries, entrySaved, library, localBooks, openBook, rememberPage, removeBook, saveItem } from './library.js';
import { readImport } from './import.js';
import { icon } from './icons.js';
import { episodes, pepperSeries } from './episodes.js';
import { matchingEnglishChapter, nextChapterGap } from './chapters.js';
import { displayItem, isRetiredKey, retiredTitle } from './retired-sources.js';
import { bestReadingSource, extraSourcesEnabled, isExtraSource, sourceReader, sameEdition, webSources } from './sources.js';
import { readZoom, saveZoom } from './reader-layout.js';
import { genres, selectedGenre } from './genres.js';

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
const encode = encodeURIComponent;
const listRoute = value => /^#\/(?:search|browse(?:\/(?:manga|manhwa|manhua|comics))?|library)?(?:\?[^#]*)?$/.test(value ?? '') ? value : '';
function feedQuery(page, from) {
  const params = new URLSearchParams();
  if (page > 1) params.set('feed', page);
  if (from) params.set('from', from);
  return params.size ? '?' + params : '';
}
const titleUrl = (key, page, from = view.from) => '#/title/' + encode(key) + feedQuery(page, from);
const readerUrl = (key, page, from = view.from) => '#/reader/' + encode(key) + feedQuery(page, from);
const defaultSource = extraSourcesEnabled ? 'all' : 'kitsu';
let readingZoom = readZoom();

let view = {};
let renderNumber = 0;
let toastTimer;
let reader;
let installPrompt;
let pendingImportTitle;
let titleRecovery;
let catalogNavigation;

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
  if (extraSourcesEnabled && source === 'kitsu') source = defaultSource;
  if (kind === 'browse' && isExtraSource(source) && !webSources[source].formats.includes(type)) source = defaultSource;
  return {
    kind: ['browse', 'search', 'library', 'title', 'reader'].includes(kind) ? kind : 'discover',
    type,
    key,
    page,
    query: (p.get('q') || '').trim().slice(0, 150),
    from: listRoute(p.get('from')),
    source: ['kitsu', ...(extraSourcesEnabled ? ['all', ...Object.keys(webSources)] : [])].includes(source) ? source : defaultSource,
    sort: ['title', 'recent'].includes(p.get('sort')) ? p.get('sort') : 'popular',
    genre: selectedGenre(p.get('genre')),
    comicPage: Math.min(10000, Math.max(1, Math.floor(Number(p.get('comics')) || 1))),
    feedPage: Math.min(100, Math.max(1, Math.floor(Number(p.get('feed')) || 1))),
  };
}

function listUrl(next = {}) {
  const { kind, type, page, query, sort, source, comicPage, genre } = { ...view, ...next };
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if (page > 1) params.set('page', page);
  if (comicPage > 1 && kind === 'search') params.set('comics', comicPage);
  if (sort !== 'popular') params.set('sort', sort);
  if (selectedGenre(genre)) params.set('genre', genre);
  if (source !== defaultSource) params.set('source', source);
  const path = kind === 'discover' ? '#/' : kind === 'search' ? '#/search' : '#/browse/' + type;
  return path + (params.size ? '?' + params : '');
}
const categoryUrl = type => listUrl({ kind: 'browse', type, query: '', page: 1, comicPage: 1, source: defaultSource });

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
  return items.map(([kind, label, href]) => `<a href="${esc(kind === 'browse' ? categoryUrl('manga') : href)}" class="nav-item${active(kind) ? ' selected' : ''}" ${active(kind) ? 'aria-current="page"' : ''}>${icon(kind, 19)}<span>${mobile && kind === 'library' ? 'Library' : label}</span></a>`).join('');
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
    return `<a class="nav-item${selected ? ' selected' : ''}" href="${esc(categoryUrl(kind))}" ${selected ? 'aria-current="page"' : ''}>${icon(kind, 19)}<span>${name}</span></a>`;
  }).join('');
  document.querySelector('#sidebar').innerHTML = `${brand()}
    <nav aria-label="Main navigation"><div class="nav-group">${menu(nav)}</div>
    <div class="nav-label">Catalog</div><div class="nav-group">${categoryLinks}</div></nav>
    <div class="sidebar-bottom"><button class="nav-item" type="button" data-action="about">${icon('info', 19)}<span>About ZukiManga</span></button></div>`;
  document.querySelector('#topbar').innerHTML = `<div class="topbar-inner">
    <div class="mobile-brand">${brand()}</div><div class="topbar-title">${esc(view.kind === 'library' ? 'My library' : view.kind === 'title' ? 'Title details' : view.kind.charAt(0).toUpperCase() + view.kind.slice(1))}</div>
    ${searchBar()}
    <button class="button import secondary" type="button" data-action="import" aria-label="Import comics">${icon('plus', 19)}<span>Import comics</span></button>
  </div>`;
  document.querySelector('#mobile-nav').innerHTML = menu(nav, true);
}

function categoryTabs(selected = '') {
  return `<nav class="category-tabs" aria-label="Catalog categories">${Object.entries(formats).map(([id, name]) =>
    `<a class="category-tab${id === selected ? ' active' : ''}" href="${esc(categoryUrl(id))}" ${id === selected ? 'aria-current="page"' : ''}>${icon(id, 18)}${name}</a>`).join('')}</nav>`;
}

function cover(item, cls = '') {
  item = displayItem(item);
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
  items = items.map(displayItem);
  const unique = [];
  for (const item of items) {
    const online = isExtraSource(item.provider) || item.provider === 'kitsu';
    const comparable = value => ({ ...value, title: value.seriesKey ? value.title.replace(/\s+·\s+(?:chapter|episode|ch\.?)[\s\S]*$/i, '') : value.title });
    const existing = online && unique.find(value => (isExtraSource(value.provider) || value.provider === 'kitsu') && sameEdition(comparable(item), comparable(value)));
    if (!existing) unique.push(item);
  }
  items = unique;
  remember(items);
  const from = listRoute(location.hash || '#/');
  return `<div class="card-grid">${items.map(item => {
    const progress = library.progress[item.key];
    const href = resume ? readerUrl(item.key, item.feedPage, from) : titleUrl(item.key, undefined, from);
    return `<a class="catalog-card" href="${esc(href)}" aria-label="${esc(item.title)}">
      ${cover(item)}
      <strong title="${esc(item.title)}">${esc(item.title)}</strong>
      <span class="card-meta">${resume && progress
        ? 'Page ' + (progress.index + 1) + ' of ' + progress.count
        : esc([formats[item.type] ?? (isExtraSource(item.provider) ? 'Series' : 'Saved title'), item.year,
          item.availableChapters ? item.availableChapters + ' English chapters' : '', item.chapterAvailability === 'indexed' ? 'Pages checked on open' : ''].filter(Boolean).join(' · '))}</span>
      ${resume && progress ? `<progress value="${progress.index + 1}" max="${progress.count}" aria-label="Reading progress"></progress>` : ''}
    </a>`;
  }).join('')}</div>`;
}

function skeleton(count = 6) {
  return `<div class="card-grid skeleton" role="status" aria-label="Loading titles">${'<div><div></div><span></span><span></span></div>'.repeat(count)}</div>`;
}

const cardsSignature = items => items.map(item => [item.key, item.title, item.cover, item.type, item.year, item.availableChapters, item.chapterAvailability]);

function state(glyph, title, detail, controls = '') {
  return `<div class="empty">${icon(glyph, 32)}<h2>${esc(title)}</h2><p>${esc(detail)}</p>${controls}</div>`;
}

const discoverRows = [
  ['manga', 'kitsu', 'Popular manga'], ['manhwa', 'kitsu', 'Popular manhwa'],
  ['manhua', 'kitsu', 'Popular manhua'], ['comics', 'archive', 'Comics to read'],
];

function catalogEmpty(result, glyph = 'book', shelf = false) {
  if (result.hasNext) return state(glyph, 'No matching titles on this page', shelf ? 'Open View all for more results.' : 'Continue to the next page for more results.');
  if (result.failedSources?.length) return state(glyph, 'Some titles could not load', 'Check your connection and try again.', action('refresh', 'Try again', '', 'secondary'));
  return state(glyph, 'No matching titles', 'Try a different search or filter.');
}

function discover(ticket, signal) {
  const last = Object.values(library.progress).sort((a, b) => b.time - a.time).slice(0, 6).map(row => row.item);
  const { sort, genre } = view;
  const shelfHeading = (type, heading) => sort === 'title' ? formats[type] + ' A–Z' : sort === 'recent' ? 'Recent ' + formats[type].toLowerCase() : heading;
  main.innerHTML = `<section class="hero">
    <div class="hero-content"><p class="hero-kicker"><span></span> MANGA &amp; COMICS</p>
    <h1>Find your<br>next chapter.</h1>
    <p>Explore manga, manhwa, manhua, and classic comics in one reader.</p>
    <div class="hero-actions">${link(categoryUrl('manga'), 'Browse manga', 'arrow', 'button primary')}${link(categoryUrl('comics'), 'Read comics', 'book', 'button hero-secondary')}</div></div>
    </section>
    <div class="discover-tabs">${categoryTabs()}</div>
    ${controls()}
    ${last.length ? `<section class="shelf"><div class="shelf-head"><h2>Continue reading</h2>${link('#/library', 'My library', 'arrow', 'text-link')}</div>${cards(last, { resume: true })}</section>` : ''}
    ${discoverRows.map(([type, , heading]) => `<section class="shelf" aria-labelledby="shelf-${type}">
      <div class="shelf-head"><h2 id="shelf-${type}">${shelfHeading(type, heading)}</h2>${link(categoryUrl(type), 'View all', 'arrow', 'text-link')}</div>
      <div data-shelf="${type}">${skeleton()}</div></section>`).join('')}
    <footer class="footer">${action('about', 'About ZukiManga', 'info', 'quiet')}</footer>`;
  const deferred = new Map();
  const observer = extraSourcesEnabled && typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting || signal.aborted) continue;
      observer.unobserve(entry.target);
      deferred.get(entry.target)?.();
      deferred.delete(entry.target);
    }
  }, { rootMargin: '240px 0px' }) : null;
  signal.addEventListener('abort', () => observer?.disconnect(), { once: true });
  for (const [type, provider] of discoverRows) {
    const online = extraSourcesEnabled && provider === 'kitsu';
    const options = { type, provider, size: 6, sort, genre: type === 'comics' ? '' : genre, signal };
    const shelf = main.querySelector('[data-shelf="' + type + '"]');
    let lastPaint;
    const renderShelf = result => {
      if (ticket !== renderNumber || result.loading && !result.items.length) return;
      const sample = type === 'comics' ? [pepperSeries, ...result.items.slice(0, 5)] : result.items.slice(0, 6);
      const signature = JSON.stringify([cardsSignature(sample), result.failedSources?.length, result.hasNext]);
      if (signature === lastPaint) return;
      lastPaint = signature;
      shelf.innerHTML = sample.length ? cards(sample) : catalogEmpty(result, type, true);
    };
    const previous = cachedReadingCatalog(options) ?? cachedReadingCatalog({ ...options, size: 15 });
    if (previous) renderShelf(previous);
    const load = async () => {
      try {
        const bundled = !online && await bundledCatalog(options).catch(() => null);
        if (signal.aborted) return;
        renderShelf(bundled || await catalog({ ...options, onUpdate: renderShelf }));
      } catch { renderShelf(previous ?? { items: [], failedSources: [provider] }); }
    };
    if (observer && online && type !== 'manga') {
      deferred.set(shelf, load);
      observer.observe(shelf);
    } else void load();
  }
}

function controls(showGenres = true) {
  return `<div class="catalog-controls">
    ${extraSourcesEnabled && showGenres ? `<label>Genre <select data-filter="genre" aria-label="Genre">
      <option value="">All genres</option>${Object.entries(genres).map(([id, name]) => `<option value="${id}" ${view.genre === id ? 'selected' : ''}>${name}</option>`).join('')}
    </select></label>` : ''}
    <label>Sort <select data-filter="sort">
      <option value="popular">${view.query ? 'Relevance' : 'Popular'}</option>
      <option value="recent" ${view.sort === 'recent' ? 'selected' : ''}>${extraSourcesEnabled && showGenres ? 'Recent' : 'Newest'}</option>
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
  let lastPaint, live = false;
  const paint = result => {
    if (ticket !== renderNumber) return;
    const signature = JSON.stringify([cardsSignature(result.items), result.hasNext, result.loading, result.failedSources?.length]);
    if (signature === lastPaint) return;
    lastPaint = signature;
    element.innerHTML = `<div class="results-meta"><span>ZukiManga catalog</span><span>${result.items.length.toLocaleString()} titles</span></div>
      ${result.items.length ? cards(result.items) : catalogEmpty(result)}
      ${result.loading ? '' : pager(options.page, result, pageKey)}`;
  };
  const preview = options.query ? cachedReadingCatalog(options) : options.page === 1 && options.type && cachedReadingCatalog({ ...options, size: 6 });
  if (preview) paint({ ...preview, loading: true });
  if (options.provider === 'archive' || !extraSourcesEnabled && options.provider === 'kitsu') {
    bundledCatalog(options).then(result => {
      if (!live && result.items.length) paint({ ...result, loading: true });
    }).catch(() => {});
  }
  const update = result => { live = true; paint(result); };
  try { update(await catalog({ ...options, onUpdate: update })); }
  catch { update({ items: [], failedSources: [options.provider] }); }
}

async function browse(ticket, signal) {
  const { type, page, sort, source, genre } = view;
  const provider = type === 'comics' ? 'archive' : source;
  main.innerHTML = `<div class="page-head"><h1>${formats[type]}</h1>
    <p>${type === 'comics' ? 'Browse and read digitized public-domain comics.' : 'Browse series and read available chapters in ZukiManga.'}</p></div>
    ${categoryTabs(type)}${controls(provider !== 'archive')}
    ${type === 'comics' && page === 1 ? `<a class="featured-series" href="${esc(titleUrl(pepperSeries.key, undefined, listRoute(location.hash)))}"><img src="${pepperSeries.cover}" alt="" loading="lazy"><div><span>Open webcomic</span><strong>Pepper &amp; Carrot</strong><small>Read episodes in ZukiManga</small></div>${icon('arrow')}</a>` : ''}
    <div id="results">${skeleton(12)}</div>`;
  await resultSection(main.querySelector('#results'), { type, page, provider, sort, signal, ...(type !== 'comics' ? { genre } : {}) }, ticket);
}

async function search(ticket, signal) {
  const { query, page, comicPage, sort, source, genre } = view;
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
    resultSection(main.querySelector('#series-results'), { provider: source, query, page, sort, genre, signal }, ticket),
    resultSection(main.querySelector('#comic-results'), { provider: 'archive', query, page: comicPage, sort, signal }, ticket, 'comicPage'),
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
  if (isRetiredKey(key)) return retiredTitle(key, library);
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
    ${feed ? `<p>${feed.total} English chapter entries. Chapters are listed in reading order.</p>` : ''}
    <div class="episodes">${rows.map(row =>
      link(readerUrl(row.key, row.feedPage), row.title, 'book', 'episode')).join('')}</div>${paging}</section>`;
}

function titleBackLink(item) {
  let href = '#/', label = 'Discover';
  if (view.from) {
    href = view.from;
    const kind = href.slice(2).split(/[/?]/)[0] || 'discover';
    label = kind === 'search' ? 'Search results' : nav.find(([route]) => route === kind)[1];
  } else if (item?.provider === 'local') {
    href = '#/library';
    label = 'My library';
  } else if (item) {
    href = '#/browse/' + (item.type || 'manga');
    label = formats[item.type] ?? 'Series';
  }
  return `<a class="text-link detail-back" href="${esc(href)}"${view.from ? ' data-action="back-to-list"' : ''}>${icon('back', 16)} ${label}</a>`;
}

async function detail(ticket) {
  main.innerHTML = `<div role="status" class="loading">Loading title…</div>`;
  let page = view.feedPage;
  let item = await routeItem(view.key);
  if (ticket !== renderNumber) return;
  if (!item) {
    main.innerHTML = state('book', 'Find your next chapter', 'Choose another title from the catalog.', titleBackLink());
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
  let chapterIndex = [];
  let choices = [];
  const imported = await associated;
  if (ticket !== renderNumber) return;
  remember(imported);
  let loadingChapters = !canRead && !web && extraSourcesEnabled;
  let lastPaint;
  function paintDetail() {
    if (ticket !== renderNumber) return;
    const signature = JSON.stringify([item.key, item.title, item.type, item.cover, item.description, item.creator, item.status, feed?.total,
      chapters.map(row => row.key), imported.map(row => row.key), loadingChapters, entrySaved(item.key)]);
    if (signature === lastPaint) return;
    const scroll = lastPaint ? window.scrollY : 0;
    lastPaint = signature;
    const seriesProgress = Object.values(library.progress).filter(row => {
      const entry = row.item;
      if (entry.provider === 'local') return imported.some(book => book.key === entry.key);
      return [series?.key, item.key, ...(series?.editionKeys ?? [])].includes(entry.seriesKey) && Boolean(series) &&
        entry.chapterLanguage === 'en';
    }).sort((a, b) => b.time - a.time)[0];
    const startingChapter = seriesProgress?.item ?? chapterIndex[0] ?? chapters[0] ?? imported[0];
    const publisherLinks = (series?.links ?? item.links ?? []).filter(row => row.name === 'Official English edition' && httpsUrl(row.url));
    const synopsis = seriesSummary(item.description);
    main.innerHTML = `${titleBackLink(item)}
      <section class="detail">
        ${cover(item, 'detail-cover')}
        <div class="detail-info"><p class="eyebrow">${formats[item.type] ?? 'Series'}</p>
        <h1>${esc(item.title)}</h1>
        ${item.provider === 'retired' ? '<p class="source-status">This saved edition is no longer available. Choose another reading option. Your saved title, previous progress and imported chapters are kept.</p>' + link('#/search?q=' + encode(item.title), 'Find reading options', 'search', 'text-link') : ''}
        <p class="detail-meta">${esc([item.creator, item.year, item.status, feed ? feed.total + ' English chapters' : item.count ? item.count + (local ? ' pages' : ' chapters') : ''].filter(Boolean).join(' · '))}</p>
        ${synopsis ? `<p class="description">${esc(synopsis)}</p>` : ''}
        <div class="detail-actions">
        ${canRead ? link(readerUrl(item.key), progress ? 'Continue reading' : 'Start reading', 'book', 'button primary') :
          startingChapter ? link(readerUrl(startingChapter.key, startingChapter.feedPage), seriesProgress ? 'Continue reading' : 'Start reading', 'book', 'button primary') : ''}
          ${local ? action('remove-local', 'Remove file', 'close', 'secondary')
            : action('save', entrySaved(item.key) ? 'Saved' : 'Save to library', entrySaved(item.key) ? 'checked' : 'bookmark', 'secondary')}
          ${!local ? action('import-title', 'Import chapters', 'plus', 'secondary') : ''}
        </div>
        ${feed ? `<p class="source-status">English chapters stay in this edition’s order.</p>` : ''}
        ${item.chapterAvailability === 'indexed' ? '<p class="source-status">Page availability is checked when you open a chapter.</p>' : ''}
        ${chapterList(web ? 'Episodes' : 'English chapters', chapters, feed, item.key, web ? 1 : page)}
        ${publisherLinks.map(row => `<div class="source-actions"><a class="button secondary" href="${esc(httpsUrl(row.url))}" target="_blank" rel="noopener noreferrer">${esc(row.name)}</a></div>`).join('')}
        ${chapterList('On this device', imported, null, item.key, 1)}
        ${!canRead && !web && !chapters.length ? loadingChapters ? '<p role="status">Loading English chapters…</p>' : '<p>No chapters are available right now. Your saved title stays here.</p>' : ''}
        ${web ? `<div class="source-actions">${pepperCredit}</div>` : ''}</div>
      </section>`;
    if (scroll) window.scrollTo(0, scroll);
  }
  function applyIndex(resolved) {
    if (ticket !== renderNumber) return;
    series = resolved.series; choices = resolved.choices; chapterIndex = resolved.chapters;
    item = { ...item, type: series.type || item.type, title: series.title || item.title, description: series.description || item.description,
      cover: series.cover || item.cover, creator: series.creator || item.creator, readingOptions: series.readingOptions,
      editionKeys: series.editionKeys, chapterCoverage: series.chapterCoverage, availableChapters: chapterIndex.length };
    page = Math.min(page, Math.max(1, Math.ceil(chapterIndex.length / 100)));
    feed = { total: chapterIndex.length, hasNext: page * 100 < chapterIndex.length };
    chapters = chapterIndex.slice((page - 1) * 100, page * 100);
    loadingChapters = false;
    remember([...choices.map(choice => choice.series), item]);
    paintDetail();
  }
  paintDetail();
  if (!canRead && !web && extraSourcesEnabled) {
    titleRecovery = null;
    try { applyIndex(await sourceReader.resolve(item, { onUpdate: applyIndex })); }
    catch {
      if (ticket !== renderNumber) return;
      loadingChapters = false;
      titleRecovery = { key: item.key, at: Date.now() };
      paintDetail();
    }
  }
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
    <img src="${esc(url)}" alt="Page ${index + 1}" ${lazy ? 'loading="lazy"' : ''} decoding="async" referrerpolicy="no-referrer">
    <figcaption hidden>Loading chapter…</figcaption>
  </figure>`;
}

const pepperCredit = '<p>© David Revoy and contributors · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>. Full credits are included with each episode.</p>';

function chapterCredit(item) {
  if (item.provider === 'web' && item.seriesKey) return pepperCredit;
  return '';
}

function paintReader() {
  const current = reader;
  current.observer?.disconnect();
  const { item, urls, index } = current;
  const credit = chapterCredit(item);
  const gap = current.chapter && nextChapterGap(current.chapter, current.nextEpisode);
  main.innerHTML = `<div class="reader">
    <header class="reader-toolbar">
      <a href="${esc(titleUrl(item.seriesKey ?? item.key, item.feedPage))}" class="icon-button" aria-label="Back to title">${icon('back')}</a>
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
    ${credit ? `<aside class="reader-credit">${credit}</aside>` : ''}

    ${current.nextEpisode ? `<footer class="reader-controls">${action('next', gap ? 'Next available chapter' : item.provider === 'web' ? 'Next episode' : 'Next chapter', 'next', 'primary advance')}</footer>` : ''}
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
  if (isRetiredKey(key)) {
    const title = retiredTitle(key, library);
    if (title) {
      remember([title]);
      location.hash = titleUrl(title.key);
    } else {
      main.innerHTML = state('book', 'Edition unavailable', 'Search for another English edition of this title.',
        link('#/search', 'Search titles', 'search', 'button secondary'));
    }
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
    main.innerHTML = state('book', 'No pages available', 'Pages are currently unavailable for this title.', link(titleUrl(key), 'Back to title', 'back', 'button secondary'));
    return;
  }
  const index = Math.min(urls.length - 1, library.progress[key]?.index ?? 0);
  reader = { item, urls, index, nextEpisode };
  document.title = 'Reading ' + item.title + ' · ZukiManga';
  paintReader();
}

function showChapter(result, failedProviders = new Set(), refreshedProviders = new Set()) {
  const { series, current, next, pages } = result;
  const item = { ...series, id: current.id, key: current.key, seriesKey: series.key, feedPage: current.feedPage, chapterLanguage: 'en',
    editionKeys: series.editionKeys, title: series.title + ' · ' + current.title };
  remember([series]);
  const index = Math.min(pages.length - 1, library.progress[item.key]?.index ?? 0);
  reader = { item, urls: pages, index, nextEpisode: next, series, chapter: current, chapterIndex: result.index ?? [], failedProviders, refreshedProviders };
  document.title = 'Reading ' + item.title + ' · ZukiManga';
  paintReader();
}

async function openSourceReader(key, ticket) {
  try {
    const result = await sourceReader.chapter(key, { hint: library.progress[key]?.item });
    if (ticket === renderNumber) showChapter(result);
  } catch {
    if (ticket === renderNumber) {
      const [, provider, id] = key.split(':');
      main.innerHTML = state('book', 'Chapter currently unavailable', 'Your title and reading progress are kept.',
        link(titleUrl(provider + ':' + id), 'Back to title', 'back', 'button secondary'));
    }
  }
}

async function recoverChapter(current) {
  if (reader !== current || current.recovering || current.recoveryExhausted || !current.chapter) return;
  current.recovering = true;
  if (!current.refreshedProviders.has(current.series.provider)) {
    current.refreshedProviders.add(current.series.provider);
    try {
      const refreshed = await sourceReader.chapter(current.item.key, { refresh: true });
      if (reader !== current) return;
      if (refreshed.series.provider !== current.series.provider) current.failedProviders.add(current.series.provider);
      current.observer?.disconnect(); current.restoreObserver?.disconnect(); current.resumeController?.abort();
      showChapter(refreshed, current.failedProviders, current.refreshedProviders);
      return;
    } catch { /* Continue with another exact edition. */ }
  }
  current.failedProviders.add(current.series.provider);
  try {
    const replacement = await sourceReader.fallbackChapter(current.series, current.chapter,
      { exclude: [...current.failedProviders], index: current.chapterIndex });
    if (reader !== current) return;
    current.observer?.disconnect(); current.restoreObserver?.disconnect(); current.resumeController?.abort();
    showChapter(replacement, current.failedProviders, current.refreshedProviders);
  } catch {
    if (reader === current) {
      current.recovering = false;
      current.recoveryExhausted = true;
      // Preserve loaded pages, the selected chapter and the reader's position.
      for (const img of main.querySelectorAll('.reading-page img')) if (img.complete && !img.naturalWidth) {
        const caption = img.closest('figure')?.querySelector('figcaption');
        if (caption) { caption.hidden = false; caption.textContent = 'This page is currently unavailable.'; }
      }
    }
  }
}

async function anotherChapterSource(current) {
  const alternatives = await sourceReader.alternatives(current.series);
  const choices = alternatives.choices.map(choice => ({ ...choice, match: matchingEnglishChapter(choice.chapters, current.chapter) })).filter(choice => choice.match);
  const best = bestReadingSource(choices, current.series.lastChapter);
  if (best) return best.match;
  return null;
}

function openDialog(heading, body) {
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${heading}</h2><form method="dialog"><button class="icon-button" aria-label="Close">${icon('close')}</button></form></div>${body}`;
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  dialog.showModal();
}

function about() {
  openDialog('About ZukiManga', `<p>Browse series, save titles, and read public-domain comics or your own files. Your library and progress stay on this device.</p>
    <p>Read English manga, manhwa, manhua and comics, or import files for offline reading. Online chapters require an internet connection.</p>
    <p><a href="licenses/NOTICE.txt">Software notices</a> · <a href="licenses/Apache-2.0.txt">Apache 2.0 license</a></p>
    <p>Use your browser’s Install app menu to add ZukiManga to your home screen.</p>
    ${installPrompt ? action('install', 'Install ZukiManga', 'down', 'primary') : ''}`);
}

async function render() {
  const ticket = ++renderNumber;
  catalogNavigation?.abort();
  catalogNavigation = new AbortController();
  closeReader();
  view = parsePath();
  document.body.classList.toggle('reading', view.kind === 'reader');
  document.title = 'ZukiManga';
  window.scrollTo(0, 0);
  chrome();
  try {
    await ({ discover, browse, search, library: libraryScreen, title: detail, reader: openReader })[view.kind](ticket, catalogNavigation.signal);
  } catch (error) {
    if (ticket === renderNumber) main.innerHTML = state('book', 'Find your next chapter', 'Explore your library or choose another title.', link('#/library', 'My library', 'bookmark', 'button secondary'));
  }
}

function resumeReadingRequests() {
  if (view.kind === 'title' && titleRecovery?.key === view.key && Date.now() - titleRecovery.at > 1000) {
    titleRecovery = null; render();
  } else if (reader?.recoveryExhausted) {
    reader.recoveryExhausted = false; reader.refreshedProviders.clear(); recoverChapter(reader);
  }
}
window.addEventListener('online', resumeReadingRequests);
window.addEventListener('focus', resumeReadingRequests);

document.addEventListener('submit', event => {
  if (!event.target.matches('[data-search]')) return;
  event.preventDefault();
  const query = String(new FormData(event.target).get('q') ?? '').trim().slice(0, 150);
  location.hash = listUrl({ kind: 'search', query, page: 1, comicPage: 1, source: defaultSource });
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
  const sameTab = event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
  const card = sameTab && event.target.closest('.catalog-card, .featured-series');
  const from = card && listRoute(location.hash || '#/');
  if (from) {
    event.preventDefault();
    history.pushState({ listBack: from }, '', card.getAttribute('href'));
    void render();
    return;
  }
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const name = button.dataset.action;
  if (name === 'back-to-list' && sameTab) {
    event.preventDefault();
    if (history.state?.listBack === button.getAttribute('href')) history.back();
    else location.replace(button.href);
    return;
  }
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
    button.textContent = 'Checking other editions…';
    try {
      const gap = name === 'find-next-chapter' && nextChapterGap(current.chapter, current.nextEpisode);
      const match = await anotherChapterSource(gap ? { ...current, chapter: { ...current.chapter, number: String(gap.from) } } : current);
      if (reader !== current) return;
      if (match) location.hash = readerUrl(match.key, match.feedPage);
      else message('No other matching English chapter was found.');
    } catch { if (reader === current) message('Other editions could not be checked. Try again.'); }
    finally { button.disabled = false; button.textContent = 'Try another edition'; }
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
    if (reader?.chapter) recoverChapter(reader);
    else img.closest('.reading-page').hidden = true;
  }
}, true);

window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; });
window.addEventListener('hashchange', render);
if (!globalThis.ZukiMangaAndroid && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* Browsing still works without offline support. */ });
}
render();
