const base = 'https://www.peppercarrot.com';
const index = new URL('../data/peppercarrot.json', import.meta.url);
let promise;

export const pepperSeries = {
  id: 'pepper-and-carrot',
  key: 'web:pepper-and-carrot',
  type: 'comics',
  provider: 'web',
  title: 'Pepper & Carrot',
  creator: 'David Revoy',
  description: 'A young witch and her cat get into trouble in the world of Hereva. An open fantasy webcomic by David Revoy and contributors.',
  cover: base + '/0_sources/ep01_Potion-of-Flight/low-res/en_Pepper-and-Carrot_by-David-Revoy_E01P00.jpg',
  url: base + '/en/webcomics/index.html',
};

export function episodeItem({ name, total_pages }) {
  const [, number, slug] = /^ep(\d{2,})_([A-Za-z0-9-]+)$/.exec(name) ?? [];
  if (!slug || !Number.isInteger(total_pages) || total_pages < 1 || total_pages > 100) return null;
  const folder = base + '/0_sources/' + name + '/low-res/en_Pepper-and-Carrot_by-David-Revoy_E' + number;
  return {
    ...pepperSeries,
    id: name,
    key: 'web:' + name,
    seriesKey: pepperSeries.key,
    title: 'Episode ' + Number(number) + ' · ' + slug.replaceAll('-', ' '),
    url: base + '/en/webcomic/' + name + '.html',
    pages: Array.from({ length: total_pages + 1 }, (_, i) => folder + 'P' + String(i).padStart(2, '0') + '.jpg'),
  };
}

export function episodes() {
  promise ??= fetch(index).then(response => {
    if (!response.ok) throw new Error('Could not load the episode index.');
    return response.json();
  }).then(rows => [...new Map(rows.map(episodeItem).filter(Boolean).map(row => [row.key, row])).values()]
    .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true })))
    .catch(error => { promise = null; throw error; });
  return promise;
}
