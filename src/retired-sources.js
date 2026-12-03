// Keep old library keys so imports and progress remain associated with their titles.
export const isRetiredKey = key => /^dex(?:-chapter)?:/.test(String(key));

function retiredResource(value) {
  try {
    const url = new URL(value);
    if (url.pathname === '/native' && url.searchParams.has('url')) return retiredResource(url.searchParams.get('url'));
    return /(?:^|\.)mangadex\.(?:org|network)$/i.test(url.hostname);
  } catch { return false; }
}

export function displayItem(item) {
  if (!item) return item;
  const retired = isRetiredKey(item.key) || item.provider === 'dex';
  return { ...item, cover: retiredResource(item.cover) ? '' : item.cover,
    ...(retired ? { provider: 'retired', url: '', links: [], alternativeSources: [] } : {}) };
}

export function retiredTitle(key, library) {
  if (!isRetiredKey(key)) return null;
  const progress = library.progress[key]?.item;
  const seriesKey = key.startsWith('dex-chapter:') ? progress?.seriesKey : key;
  if (!seriesKey || !seriesKey.startsWith('dex:')) return null;
  const saved = library.saved[seriesKey];
  const chapter = progress ?? Object.values(library.progress).find(row => row.item.seriesKey === seriesKey)?.item;
  const source = saved ?? chapter;
  if (!source?.title) return null;
  const separator = source.title.lastIndexOf(' · ');
  const title = saved || separator < 0 ? source.title : source.title.slice(0, separator);
  return displayItem({ ...source, key: seriesKey, id: seriesKey.slice(4), title });
}
