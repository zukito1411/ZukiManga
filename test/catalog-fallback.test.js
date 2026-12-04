import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.ZukiMangaAndroid = true;
const { catalog } = await import('../src/catalog.js');

test('Android categories fetch provider HTML directly without chapter preflights or extension endpoints', async t => {
 const requests=[];
 t.mock.method(globalThis,'fetch',async value=>{
  const bridge=new URL(value);requests.push(bridge);
  assert.equal(bridge.pathname,'/native');
  const url=new URL(bridge.searchParams.get('url'));
  if(url.hostname==='mangapill.com')return new Response('<div>No results</div>');
  assert.equal(url.hostname,'mangakatana.com');assert.ok(url.pathname.includes('/page/'));
  const type=url.searchParams.get('include')||'manga';
  return new Response(`<div id="book_list"><div class="item"><h3><a href="/manga/${type}.42">Live ${type}</a></h3><div class="genres"><a>${type}</a></div></div></div>`);
 });
 for(const type of ['manga','manhwa','manhua']){
  const result=await catalog({provider:'all',type,size:1});
  assert.equal(result.items[0].type,type);assert.equal(result.items[0].language,'en');
  assert.equal(result.items[0].chapterCoverage,undefined);
 }
 const legacy=await catalog({provider:'kitsu',type:'manhwa',size:1});
 assert.equal(legacy.items[0].provider,'katana');
 assert.ok(requests.every(url=>url.pathname==='/native'));
});
