import { plainText } from './html-text.js';

export const genres = Object.freeze({
  action: 'Action', adventure: 'Adventure', comedy: 'Comedy', drama: 'Drama', fantasy: 'Fantasy',
  historical: 'Historical', horror: 'Horror', isekai: 'Isekai', 'martial-arts': 'Martial Arts', mecha: 'Mecha',
  mystery: 'Mystery', psychological: 'Psychological', romance: 'Romance', 'school-life': 'School Life',
  'sci-fi': 'Sci-Fi', 'slice-of-life': 'Slice of Life', sports: 'Sports', supernatural: 'Supernatural', thriller: 'Thriller',
});
const aliases = { school: 'school-life', scifi: 'sci-fi', 'science-fiction': 'sci-fi', 'sci-fi': 'sci-fi',
  'sliceoflife': 'slice-of-life', 'martialarts': 'martial-arts' };
export function genreKey(value) {
  const key = plainText(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return aliases[key] ?? key;
}
export const selectedGenre = value => Object.hasOwn(genres, value) ? value : '';
export function normalizeGenres(value) {
  const rows = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,;|]/) : [];
  return [...new Set(rows.map(genreKey).filter(key => Object.hasOwn(genres, key)))];
}
export const matchesGenre = (item, genre) => !genre || normalizeGenres(item.genres).includes(genre);
