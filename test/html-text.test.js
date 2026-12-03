import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeHtml, descriptionText, plainText } from '../src/html-text.js';
import { archiveItem, kitsuItem, seriesSummary } from '../src/catalog.js';
import { parseSourceSearch, parseSourceSeries } from '../reader/web-sources.mjs';

const attribute = text => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

test('text decoding handles named, numeric and nested entities without exposing encoded tags', () => {
  assert.equal(plainText('&amp;lt;p&amp;gt;A &amp;amp; B&#39;s &quot;story&quot;&amp;lt;/p&amp;gt;'), 'A & B\'s "story"');
  assert.equal(plainText('Caf&eacute; &ndash; &Alpha; &alpha; &#x1F4D6;'), 'Café – Α α 📖');
  assert.equal(decodeHtml('&#0; &#xD800; &#x110000; &constructor; &unknown;'), '� � � &constructor; &unknown;');
});

test('descriptions retain paragraphs and inline words while removing markup and attribute text', () => {
  const input = '<p>He<b>ll</b>o &amp; goodbye.</p><p><a title="1 > 0" href="https://example.org">Second</a><br/>line.</p>';
  assert.equal(descriptionText(input), 'Hello & goodbye.\n\nSecond\nline.');
  assert.equal(plainText(input), 'Hello & goodbye. Second line.');
  assert.equal(plainText('A < B > C; 2 < 3; a heart <3'), 'A < B > C; 2 < 3; a heart <3');
});

test('hidden script, style and comment content never becomes synopsis text', () => {
  const input = '<!-- comment --><style>.ad{color:red}</style><script>globalThis.bad=true</script>' +
    '&lt;script&gt;alert(1)&lt;/script&gt;<p>Read &lt;img src=x onerror=bad()&gt;this.</p><iframe>ads</iframe>';
  assert.equal(descriptionText(input), 'Read this.');
  assert.equal(globalThis.bad, undefined);
});

test('MangaPill descriptions remove literal and doubly encoded line-break tags and numeric entities', () => {
  const description = 'A &amp;quot;hero&amp;quot; and a friend.&lt;br/&gt;&lt;br/&gt;They&amp;#39;re back.';
  const html = '<h1>Example</h1><div>Type manga</div><meta name="description" content="' + attribute(description) + '">';
  const item = parseSourceSeries('pill', '42.example', html);
  assert.equal(item.description, 'A "hero" and a friend.\n\nThey\'re back.');
  assert.equal(seriesSummary(item.description), item.description);
});

test('MangaKatana descriptions and title labels use the same decoding rules', () => {
  const html = '<div class="info"><h1 class="heading">Hero &amp;amp; Friend</h1><div class="genres"><a>Manhwa</a></div>' +
    '<div class="summary"><p>First &lt;b&gt;paragraph&lt;/b&gt;.</p><p>Second &amp;quot;chapter&amp;quot;.</p></div></div>';
  const item = parseSourceSeries('katana', 'example.42', html);
  assert.equal(item.title, 'Hero & Friend');
  assert.equal(item.type, 'manhwa');
  assert.equal(item.description, 'First paragraph.\n\nSecond "chapter".');
});

test('optional source metadata and image-only search labels cannot expose markup either', () => {
  const item = parseSourceSeries('weeb', '01J76XYFD97DRQQKK75FZB7PQH',
    '<h1>Example</h1><meta property="og:description" content="&lt;p&gt;Read&amp;nbsp;this.&lt;/p&gt;">');
  assert.equal(item.description, 'Read this.');
  const search = parseSourceSearch('pill', '<a href="/manga/42/example"><img alt="Example &amp;amp; Friend"></a>');
  assert.equal(search.items[0].title, 'Example & Friend');
});

test('Kitsu, Archive and already saved descriptions are cleaned at the shared display boundary', () => {
  const input = '&lt;p&gt;First &amp;quot;paragraph&amp;quot;.&lt;/p&gt;&lt;p&gt;Second.&lt;/p&gt;';
  const kitsu = kitsuItem({ id: '42', attributes: { subtype: 'manga', canonicalTitle: 'Example', synopsis: input } });
  const archive = archiveItem({ identifier: 'example', title: 'Example', date: '1941', language: 'eng', rights: 'Public domain', description: input });
  for (const description of [kitsu.description, archive.description, seriesSummary(input)])
    assert.equal(description, 'First "paragraph".\n\nSecond.');
  assert.equal(seriesSummary('<p>Read [this story](https://example.org).</p><p><b>Links:</b></p><p>External promotion</p>'), 'Read this story.');
});
