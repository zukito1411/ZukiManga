// Keep old library keys so imports and progress remain associated with their titles.
export const isRetiredKey = key => /^(?:dex(?:-chapter)?:|(?:source-chapter:)?(?:hub|read):)/.test(String(key));

function retiredResource(value) {
  try {
    const url = new URL(value);
    if (url.pathname === '/extensions/image' && url.searchParams.has('url')) return retiredResource(url.searchParams.get('url'));
    if (url.pathname === '/native' && url.searchParams.has('url')) return retiredResource(url.searchParams.get('url'));
    return /(?:^|\.)mangadex\.(?:org|network)$/i.test(url.hostname);
  } catch { return false; }
}

export function displayItem(item) {
  if (!item) return item;
  const retired = isRetiredKey(item.key) || ['dex', 'hub', 'read'].includes(item.provider);
  let cover = item.cover;
  try {
    const old = new URL(cover);
    if (old.hostname === 'appassets.androidplatform.net' && old.pathname === '/extensions/image') {
      const target = old.searchParams.get('url');
      cover = target ? new URL('/native?url=' + encodeURIComponent(target), old).href : '';
    }
  } catch { /* Preserve local covers. */ }
  return { ...item, cover: retired || retiredResource(cover) ? '' : cover,
    ...(retired ? { provider: 'retired', url: '', links: [], alternativeSources: [] } : {}) };
}

export function retiredTitle(key, library) {
  if (!isRetiredKey(key)) return null;
  const progress = library.progress[key]?.item;
  const seriesKey = key.startsWith('dex-chapter:') || key.startsWith('source-chapter:') ? progress?.seriesKey : key;
  if (!seriesKey || !/^(?:dex|hub|read):/.test(seriesKey)) return null;
  const saved = library.saved[seriesKey];
  const chapter = progress ?? Object.values(library.progress).find(row => row.item.seriesKey === seriesKey)?.item;
  const source = saved ?? chapter;
  if (!source?.title) return null;
  const separator = source.title.lastIndexOf(' · ');
  const title = saved || separator < 0 ? source.title : source.title.slice(0, separator);
  return displayItem({ ...source, key: seriesKey, id: seriesKey.slice(seriesKey.indexOf(':') + 1), title });
}
