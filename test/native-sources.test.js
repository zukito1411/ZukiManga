import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeSources } from '../src/native-sources.js';

const base = 'https://appassets.androidplatform.net/extensions/';
const title = { id:'42.example', key:'pill:42.example', provider:'pill', type:'manga', title:'Example', language:'en' };
const chapter = number => ({ id:`42-${number}.example-chapter-${number}`, key:`source-chapter:pill:42.example:42-${number}.example-chapter-${number}`, seriesKey:title.key, title:`Chapter ${number}`, number:String(number), language:'en', readable:true, pages:null });
function fixture(extra = {}) {
  const calls = []; let revision = 0;
  const reader = createNativeSources({ base, fetcher:async value=>{
    const url=new URL(value);calls.push(url);
    if(extra.reply)return extra.reply(url);
    if(url.pathname.endsWith('/search'))return Response.json({items:[{...title,description:'&lt;p&gt;Read &amp;quot;this&amp;quot;.&lt;/p&gt;'}],total:1,hasNext:false});
    if(url.pathname.endsWith('/item'))return Response.json(title);
    if(url.pathname.endsWith('/chapters'))return Response.json([chapter(10),chapter(2),chapter(1)]);
    return Response.json([base+'image?provider=pill&url='+encodeURIComponent('https://cdn.readdetectiveconan.com/'+(++revision)+'.jpeg')]);
  }});
  return {reader,calls};
}

test('native source search calls the app extension engine and normalizes returned metadata',async()=>{
 const {reader,calls}=fixture();const result=await reader.search('pill',{query:'Example',type:'manga'});
 assert.equal(result.items[0].description,'Read "this".');
 assert.ok(calls.every(url=>url.origin===new URL(base).origin&&url.pathname.startsWith('/extensions/')));
 assert.equal(calls[0].searchParams.get('q'),'Example');
});

test('native indexes preserve numeric ordering and existing saved chapter keys',async()=>{
 const {reader}=fixture();const rows=await reader.chapters(title);
 assert.deepEqual(rows.map(row=>row.number),['1','2','10']);
 const result=await reader.chapter(chapter(1).key);
 assert.equal(result.current.key,chapter(1).key);assert.equal(result.next.key,chapter(2).key);assert.equal(result.current.feedPage,1);
});

test('expiring page links refresh the regular cache rather than reopening stale pages',async()=>{
 const {reader,calls}=fixture();const key=chapter(1).key;
 const first=await reader.chapter(key);assert.deepEqual((await reader.chapter(key)).pages,first.pages);
 const fresh=await reader.chapter(key,{refresh:true});assert.notDeepEqual(fresh.pages,first.pages);
 assert.deepEqual((await reader.chapter(key)).pages,fresh.pages);
 assert.equal(calls.filter(url=>url.pathname.endsWith('/pages')).length,2);
});

test('native page requests reject cross-title chapters and arbitrary image URLs',async()=>{
 const {reader,calls}=fixture();await assert.rejects(reader.chapter('source-chapter:pill:42.example:42-999.example-chapter-999'),/no longer lists/);
 assert.equal(calls.some(url=>url.pathname.endsWith('/pages')),false);
 const other=fixture({reply:url=>url.pathname.endsWith('/item')?Response.json(title):url.pathname.endsWith('/chapters')?Response.json([chapter(1)]):Response.json(['https://untrusted.example/image.jpg'])});
 await assert.rejects(other.reader.chapter(chapter(1).key),/complete page list/);
});

test('extension failures remain failures and unsupported formats do not create requests',async()=>{
 const {reader,calls}=fixture({reply:()=>Response.json({error:'Source verification required.'},{status:502})});
 assert.deepEqual(await reader.search('pill',{type:'manhwa'}),{items:[],total:0,hasNext:false});assert.equal(calls.length,0);
 await assert.rejects(reader.search('pill'),/Reading request unavailable/);
});

test('a failed chapter automatically opens the same English chapter from a verified backup', async () => {
 const main = { ...title, id:'example.42', key:'katana:example.42', provider:'katana' };
 const row = (item, n) => ({ id:item.provider === 'pill' ? `42-${n}.example-chapter-${n}` : `example.42.c${n}`, key:`source-chapter:${item.provider}:${item.id}:`+(item.provider === 'pill' ? `42-${n}.example-chapter-${n}` : `example.42.c${n}`), seriesKey:item.key, title:'Chapter '+n, number:String(n), language:'en', readable:true, pages:null });
 const reader = createNativeSources({ base, retryDelay:0, fetcher: async value => {
  const url = new URL(value), provider = url.searchParams.get('provider');
  if (url.pathname.endsWith('/search')) return Response.json({ items:provider === 'pill' ? [{ ...title, type:'' }] : [], total:1, hasNext:false });
  if (url.pathname.endsWith('/availability')) return provider === 'pill' ? Response.json({ readable:true, verifiedAt:Date.now(), series:title, chapters:[row(title,1),row(title,2)] }) : Response.json({ readable:false });
  if (url.pathname.endsWith('/item')) return Response.json(provider === 'katana' ? main : title);
  if (url.pathname.endsWith('/chapters')) return Response.json([row(main,1),row(main,2)]);
  return provider === 'katana' ? Response.json({error:'Offline'},{status:502}) : Response.json([base+'image?provider=pill&url='+encodeURIComponent('https://cdn.readdetectiveconan.com/1.jpg')]);
 }});
 const result = await reader.chapter(row(main,1).key);
 assert.equal(result.series.provider,'pill'); assert.equal(result.current.number,'1'); assert.equal(result.next.number,'2');
 assert.ok(result.pages.every(url=>new URL(url).searchParams.get('provider')==='pill'));
});

test('saved chapter metadata can recover an old bookmark when its original provider is entirely offline', async () => {
 const backup = title;
 const reader = createNativeSources({ base, retryDelay:0, fetcher: async value => {
  const url = new URL(value), provider = url.searchParams.get('provider');
  if (provider === 'katana') return Response.json({ error:'Offline' }, { status:502 });
  if (url.pathname.endsWith('/search')) return Response.json({items:provider === 'pill' ? [backup] : [],total:1,hasNext:false});
  if (url.pathname.endsWith('/availability')) return Response.json({readable:true,verifiedAt:Date.now(),series:backup,chapters:[chapter(1),chapter(2)]});
  return Response.json([base+'image?provider=pill&url='+encodeURIComponent('https://cdn.readdetectiveconan.com/1.jpg')]);
 }});
 const result = await reader.chapter('source-chapter:katana:example.42:example.42.c1',{hint:{type:'manga',title:'Example · Chapter 1'}});
 assert.equal(result.series.provider,'pill');assert.equal(result.current.number,'1');
});

test('title resolution refuses latest-only indexes and cannot silently lose a previously known ending', async () => {
 for (const numbers of [[98, 99, 100], [1, 3], [1, 2]]) {
  const reader = createNativeSources({ base, retryDelay:0, fetcher: async value => {
   const url = new URL(value);
   if (url.pathname.endsWith('/search')) return Response.json({items:[],total:0,hasNext:false});
   return Response.json({readable:true,verifiedAt:Date.now(),series:title,chapters:numbers.map(chapter)});
  }});
  const original = { ...title, chapterCoverage: { lastAvailable: 3 } };
  await assert.rejects(reader.resolve(original), /continuous English chapter/);
 }
});

test('two failed titles cannot trip the catalog provider circuit or duplicate expensive qualification requests', async () => {
 let checks = 0;
 const reader = createNativeSources({ base, retryDelay: 0, fetcher: async value => {
  const url = new URL(value);
  if (url.pathname.endsWith('/availability')) { checks++; return Response.json({ error: 'Image unavailable' }, { status: 502 }); }
  return Response.json({ items: [title], hasNext: false });
 }});
 await reader.available(title); await reader.available({ ...title, id: '43.other', key: 'pill:43.other' });
 assert.equal(checks, 2); assert.equal(reader.healthy('pill'), true);
 assert.equal((await reader.search('pill')).items.length, 1);
});

test('expired catalog jobs are removed from the shared verification queue before doing network work', async () => {
 let clock = 1, checks = 0; const releases = [];
 const reader = createNativeSources({ base, now: () => clock, fetcher: () => { checks++; return new Promise(resolve => releases.push(() => resolve(Response.json({ readable: false })))); } });
 const jobs = [42, 43, 44].map(n => reader.available({ ...title, id: n + '.example', key: 'pill:' + n + '.example' }, { deadline: 5 }));
 await new Promise(resolve => setTimeout(resolve, 0));
 assert.equal(checks, 2); clock = 10; releases.forEach(release => release());
 await Promise.all(jobs); assert.equal(checks, 2);
});

test('expired backup discovery cannot begin new provider or material requests', async () => {
 let requests = 0;
 const reader = createNativeSources({ base, now: () => 10, fetcher: async () => { requests++; return Response.json({ readable:false, items:[], hasNext:false }); } });
 await assert.rejects(reader.resolve(title, { discover:true, deadline:5 }), /No readable English edition/);
 assert.equal(requests, 0);
});

test('a complete primary edition opens without checking known duplicates or searching other providers', async () => {
 const calls = [];
 const reader = createNativeSources({ base, fetcher: async value => {
  const url = new URL(value); calls.push(url);
  assert.equal(url.pathname, '/extensions/availability'); assert.equal(url.searchParams.get('provider'), 'pill');
  return Response.json({ readable:true, verifiedAt:Date.now(), series:title, chapters:[chapter(1), chapter(2)] });
 }});
 const original = { ...title, readingOptions:[title, { ...title, provider:'read', key:'read:other', id:'other' }] };
 const result = await reader.resolve(original);
 assert.deepEqual(result.chapters.map(row => row.number), ['1', '2']); assert.equal(calls.length, 1);
});

test('an incomplete primary finds a complementary backup without waiting for an unresponsive provider', async () => {
 const primary = { ...title, provider:'katana', key:'katana:example.42', id:'example.42' }, calls = [];
 const row = n => ({ ...chapter(n), id:'example.42.c'+n, key:`source-chapter:katana:example.42:example.42.c${n}`, seriesKey:primary.key });
 const reader = createNativeSources({ base, retryDelay:0, timeout:1000, fetcher: async value => {
  const url = new URL(value), provider = url.searchParams.get('provider'); calls.push(url);
  if (url.pathname.endsWith('/search')) {
   if (provider === 'read') return new Promise(() => {});
   return Response.json({ items:provider === 'pill' ? [title] : [], hasNext:false });
  }
  return Response.json({ readable:true, verifiedAt:Date.now(), series:provider === 'katana' ? primary : title,
   chapters:provider === 'katana' ? [row(1), row(3)] : [chapter(1), chapter(2), chapter(3)] });
 }});
 const start = Date.now(), result = await reader.resolve(primary);
 assert.deepEqual(result.chapters.map(row => row.number), ['1', '2', '3']); assert.ok(Date.now() - start < 500);
 assert.ok(calls.some(url => url.pathname.endsWith('/search')));
});

test('general searches retain unknown formats without labeling them Manga or claiming readable chapters', async () => {
 const {reader}=fixture({reply:()=>Response.json({items:[{...title,type:''}],hasNext:false})});
 const result=await reader.search('pill',{query:'Example'});
 assert.equal(result.items[0].type,''); assert.equal(result.items[0].chapterCoverage,undefined);
});
