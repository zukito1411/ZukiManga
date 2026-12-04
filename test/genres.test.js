import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesGenre, normalizeGenres, selectedGenre } from '../src/genres.js';

test('genre aliases normalize without mistaking title text for genre metadata', () => {
  assert.deepEqual(normalizeGenres(['Action', 'School', 'Science Fiction', 'Slice of Life', 'action']), ['action', 'school-life', 'sci-fi', 'slice-of-life']);
  assert.equal(matchesGenre({ genres: ['Sci-Fi'] }, 'sci-fi'), true);
  assert.equal(matchesGenre({ title: 'Action Hero', genres: ['Romance'] }, 'action'), false);
  assert.equal(selectedGenre('<script>'), '');
});
