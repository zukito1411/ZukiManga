import assert from 'node:assert/strict';
import test from 'node:test';
import { createGateway, imageNode } from '../reader/gateway.mjs';
import { exactDexMatch } from '../src/direct.js';
import { seriesSummary } from '../src/catalog.js';

const titleId = '11111111-1111-1111-1111-111111111111';
const chapterId = '22222222-2222-2222-2222-222222222222';
const externalId = '33333333-3333-3333-3333-333333333333';
const groupId = '44444444-4444-4444-4444-444444444444';
const spanishId = '55555555-5555-5555-5555-555555555555';
const frenchId = '66666666-6666-6666-6666-666666666666';
const imageHash = 'abcdef0123456789abcdef0123456789';
const origin = 'https://zukito1411.github.io';
const series = {
  id: titleId, attributes: { title: { en: 'Example title' }, originalLanguage: 'zh', contentRating: 'safe' },
};
const chapter = {
  id: chapterId,
  attributes: { pages: 2, translatedLanguage: 'en', chapter: '1' },
  relationships: [{ type: 'manga', id: titleId }, { type: 'scanlation_group', id: groupId, attributes: { name: 'Example translator' } }],
};
const external = { ...chapter, id: externalId,
  attributes: { ...chapter.attributes, chapter: '2', externalUrl: 'https://publisher.example/chapter' } };
const translated = (id, translatedLanguage) => ({ ...chapter, id, attributes: { ...chapter.attributes, translatedLanguage } });
const get = (route, from = origin) => new Request('https://reader.example/api/' + route, { headers: { Origin: from } });

function fakeUpstream(requests, imageBase = 'https://uploads.mangadex.org', chapters = [chapter, external]) {
  return async input => {
    const url = new URL(input);
    requests.push(url);
    const data = { result: 'ok' };
    if (url.pathname === '/manga') Object.assign(data, { data: [series], total: 1 });
    else if (url.pathname === '/manga/' + titleId) data.data = series;
    else if (url.pathname === '/manga/' + titleId + '/feed') {
      const language = url.searchParams.get('translatedLanguage[]');
      const matches = chapters.filter(row => !language || row.attributes.translatedLanguage === language);
      Object.assign(data, { data: matches, total: matches.length });
    }
    else if (url.pathname.startsWith('/chapter/')) data.data = chapters.find(row => url.pathname.endsWith('/' + row.id));
    else if (url.pathname.startsWith('/at-home/server/')) {
      Object.assign(data, { baseUrl: imageBase, chapter: { hash: imageHash, dataSaver: ['one.jpg', 'two.jpg'] } });
    } else if (url.hostname === 'uploads.mangadex.org') {
      return new Response('image', { headers: { 'Content-Type': 'image/jpeg' } });
    } else throw new Error('Unexpected upstream resource ' + url);
    return Response.json(data);
  };
}

test('the chapter service finds titles, filters external releases and serves credited pages', async () => {
  const requests = [];
  const gateway = createGateway({ fetcher: fakeUpstream(requests) });
  const lookup = await gateway(get('catalog?type=manhua&q=Example'));
  assert.equal(lookup.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal((await lookup.json()).items[0].key, 'dex:' + titleId);
  const search = requests[0].searchParams;
  assert.deepEqual(search.getAll('originalLanguage[]'), ['zh', 'zh-hk']);
  assert.equal(search.get('hasAvailableChapters'), 'true');
  assert.equal(search.get('title'), 'Example');

  const feed = await (await gateway(get('series/' + titleId + '/chapters'))).json();
  assert.deepEqual(feed.items.map(row => row.id), [chapterId]);
  const result = await (await gateway(get('chapter/' + chapterId))).json();
  assert.equal(result.pages, 2);
  assert.deepEqual(result.groups, [{ id: groupId, name: 'Example translator' }]);

  const served = await gateway(get('chapter/' + chapterId + '/page/1'));
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('Content-Type'), 'image/jpeg');
  await served.arrayBuffer();
  assert.equal((await gateway(get('chapter/' + chapterId + '/page/2'))).status, 404);
  assert.equal((await gateway(get('chapter/' + externalId))).status, 404);
  assert.equal(requests.filter(url => url.pathname.startsWith('/at-home/')).length, 1);
});

test('English-only feeds never fall back to another language or accept a language override', async () => {
  const requests = [];
  const chapters = [external, translated(spanishId, 'es-la'), translated(frenchId, 'fr')];
  const gateway = createGateway({ fetcher: fakeUpstream(requests, undefined, chapters) });
  const route = 'series/' + titleId + '/chapters';
  for (const lang of ['', '?lang=auto', '?lang=all', '?lang=es-la', '?lang=en']) {
    const feed = await (await gateway(get(route + lang))).json();
    assert.equal(feed.language, 'en');
    assert.deepEqual(feed.items, []);
  }
  assert.ok(requests.filter(url => url.pathname.endsWith('/feed')).every(url => url.searchParams.get('translatedLanguage[]') === 'en'));
  assert.equal((await gateway(get('chapter/' + spanishId))).status, 404);
  assert.equal((await gateway(get('chapter/' + spanishId + '/page/0'))).status, 404);
  await gateway(get('catalog?languages=all'));
  assert.equal(requests.find(url => url.pathname === '/manga').searchParams.get('availableTranslatedLanguage[]'), 'en');
});

test('the feed preserves releases across volumes and reports upstream pagination without discarding later pages', async () => {
  const secondVolume = { ...chapter, id: externalId, attributes: { ...chapter.attributes, volume: '2' } };
  const firstVolume = { ...chapter, attributes: { ...chapter.attributes, volume: '1' } };
  const gateway = createGateway({ fetcher: fakeUpstream([], undefined, [firstVolume, secondVolume]) });
  const feed = await (await gateway(get('series/' + titleId + '/chapters'))).json();
  assert.deepEqual(feed.items.map(row => [row.id, row.volume]), [[chapterId, '1'], [externalId, '2']]);
});

test('title synopses omit external-link appendices from catalog data', () => {
  assert.equal(seriesSummary('The synopsis.\n\n---\n**Links:**\n- [Publisher](https://example.com)'), 'The synopsis.');
  assert.equal(seriesSummary('The [main character](https://example.com) finds a friend.'), 'The main character finds a friend.');
});

test('the chapter service honors exclusions and only accepts its configured origins and image nodes', async () => {
  const requests = [];
  const gateway = createGateway({ fetcher: fakeUpstream(requests), excludedGroups: [groupId] });
  assert.equal((await gateway(get('chapter/' + chapterId, 'https://other.example'))).status, 403);
  assert.equal(requests.length, 0);
  assert.equal((await gateway(get('chapter/' + chapterId))).status, 404);
  const unsafe = createGateway({ fetcher: fakeUpstream(requests, 'https://other.example') });
  assert.equal((await unsafe(get('chapter/' + chapterId + '/page/0'))).status, 404);
  assert.equal(imageNode('https://uploads.mangadex.org.other.example'), '');
  assert.equal(imageNode('https://node.mangadex.network:5443/token'), '');
  assert.equal(imageNode('https://node.mangadex.network/token'), 'https://node.mangadex.network/token');
});

test('metadata is matched by exact title or alias, format and edition', () => {
  const source = { title: 'Original title!', type: 'manhwa', year: '2023', aliases: ['Alternate title'] };
  const wrong = { title: 'Original title side story', type: 'manhwa', year: '2023' };
  const differentType = { title: 'Original title', type: 'manga', year: '2023' };
  const old = { title: 'Alternate title', type: 'manhwa', year: '2016' };
  const right = { title: 'Original Title', type: 'manhwa', year: '2023' };
  assert.equal(exactDexMatch(source, [wrong, differentType]), undefined);
  assert.equal(exactDexMatch(source, [old, wrong, differentType, right]), right);
  assert.equal(exactDexMatch({ ...source, year: '' }, [old, right]), undefined);
});

test('chapter manifests use the complete image edition and reject missing page files', async () => {
  const fetcher = fakeUpstream([]);
  const gateway = createGateway({ fetcher: async input => {
    if (new URL(input).pathname.startsWith('/at-home/')) {
      return Response.json({ result: 'ok', baseUrl: 'https://uploads.mangadex.org',
        chapter: { hash: imageHash, dataSaver: ['one.jpg'], data: ['one.jpg', 'two.jpg'] } });
    }
    return fetcher(input);
  } });
  assert.equal((await (await gateway(get('chapter/' + chapterId))).json()).pages, 2);
  const incomplete = createGateway({ fetcher: async input => {
    if (new URL(input).pathname.startsWith('/at-home/')) {
      return Response.json({ result: 'ok', baseUrl: 'https://uploads.mangadex.org', chapter: { hash: imageHash, data: ['one.jpg'] } });
    }
    return fetcher(input);
  } });
  assert.equal((await incomplete(get('chapter/' + chapterId))).status, 404);
});

test('chapter lists exceeding the upstream limit report truncation rather than completeness', async () => {
  const fetcher = fakeUpstream([]);
  const gateway = createGateway({ fetcher: async input => new URL(input).pathname.endsWith('/feed')
    ? Response.json({ result: 'ok', data: [], total: 10001 }) : fetcher(input) });
  assert.equal((await gateway(get('series/' + titleId + '/chapters?page=100'))).status, 502);
});
