import assert from 'node:assert/strict';
import test from 'node:test';
import { createGateway } from '../reader/gateway.mjs';

test('on-device reading resolves source images without a hosted reader URL', async () => {
  const title = '11111111-1111-1111-1111-111111111111';
  const chapter = '22222222-2222-2222-2222-222222222222';
  const seen = [];
  const native = url => 'https://appassets.androidplatform.net/native?url=' + encodeURIComponent(url);
  const gateway = createGateway({ resourceUrl: native, fetcher: async input => {
    seen.push(input);
    const url = new URL(input);
    let data;
    if (url.pathname.startsWith('/manga/')) data = { id: title, attributes: {
      title: { en: 'Native reading' }, originalLanguage: 'ja', contentRating: 'safe',
    }, relationships: [{ type: 'cover_art', attributes: { fileName: 'cover.jpg' } }] };
    else if (url.pathname.startsWith('/chapter/')) data = { id: chapter,
      attributes: { translatedLanguage: 'en', pages: 2, chapter: '1' }, relationships: [{ type: 'manga', id: title }] };
    else return Response.json({ result: 'ok', baseUrl: 'https://uploads.mangadex.org',
      chapter: { hash: 'abcdef0123456789abcdef0123456789', data: ['first.jpg', 'second.jpg'] } });
    return Response.json({ result: 'ok', data });
  } });
  const response = await gateway(new Request('https://appassets.androidplatform.net/api/chapter/' + chapter));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.pages, 2);
  assert.deepEqual(result.images.map(image => new URL(image).searchParams.get('url').split('/').at(-1)), ['first.jpg', 'second.jpg']);
  assert.ok(result.series.cover.startsWith('https://appassets.androidplatform.net/native?url='));
  assert.ok(seen.every(url => new URL(url).hostname === 'api.mangadex.org'));
});
