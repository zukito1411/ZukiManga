import assert from 'node:assert/strict';
import test from 'node:test';
import {createWebSources} from '../reader/web-sources.mjs';
const item={provider:'pill',id:'42.example',key:'pill:42.example',type:'manga',title:'Example',language:'en'};
const chapter=n=>`<a href='/chapters/42-${n}/example-chapter-${n}'>Chapter ${n}</a>`;
const html=numbers=>'<h1>Example</h1><div>Type Manga</div><meta property="og:image" content="https://cdn.readdetectiveconan.com/cover.png">'+numbers.map(chapter).join('');
const pages='<picture><img data-src="https://cdn.readdetectiveconan.com/1.jpg"></picture><picture><img data-src="https://cdn.readdetectiveconan.com/2.jpg"></picture>';
const key=n=>`source-chapter:pill:42.example:42-${n}.example-chapter-${n}`;

test('opening a title makes one direct HTML request for its details and full ordered index, with no image checks',async()=>{
 const seen=[],reader=createWebSources({interval:0,fetcher:async url=>{seen.push(url);return new Response(html([3,1,2]));}});
 const result=await reader.resolve(item);assert.deepEqual(result.chapters.map(row=>row.number),['1','2','3']);
 assert.equal(seen.length,1);assert.equal(seen[0],'https://mangapill.com/manga/42/example');
 assert.equal(result.series.chapterAvailability,'indexed');
});
test('a transient title failure recovers internally and a subsequent open works without restart',async()=>{
 let calls=0;const reader=createWebSources({interval:0,fetcher:async()=>++calls===1?new Response('Unavailable',{status:503}):new Response(html([1,2]))});
 assert.equal((await reader.resolve(item)).chapters.length,2);assert.equal(calls,2);
 await reader.resolve(item);assert.equal(calls,2);
});
test('empty indexes are not cached as permanent unavailable titles',async()=>{
 let online=false,calls=0;
 const reader=createWebSources({interval:0,fetcher:async()=>{calls++;return new Response(html(online?[1,2]:[])+'<p>No chapters available</p>');}});
 assert.equal(await reader.available(item),null);assert.equal(calls,2);online=true;
 assert.equal((await reader.available(item)).chapters.length,2);assert.equal(calls,3);
});
test('gaps and latest-only indexes remain readable, with coverage accurately marked incomplete',async()=>{
 for(const numbers of [[1,3],[98,99,100]]){
  const reader=createWebSources({interval:0,fetcher:async url=>new Response(new URL(url).pathname.includes('/page/')?'<div id="book_list"></div>':html(numbers))});
  const result=await reader.resolve(item);assert.equal(result.series.chapterCoverage.complete,false);
  assert.deepEqual(result.chapters.map(row=>row.number),numbers.map(String));
 }
});
test('incomplete chapters display before background fallback finishes',async()=>{
 const updates=[],reader=createWebSources({interval:0,fetcher:async url=>new URL(url).hostname==='mangakatana.com'?new Promise(()=>{}):new Response(html([1,3]))});
 const start=Date.now(),result=await reader.resolve(item,{onUpdate:value=>updates.push(value),deadline:Date.now()+100});
 assert.equal(result.chapters.length,2);assert.equal(updates[0].chapters.length,2);assert.ok(Date.now()-start<90);
});
test('a chapter loads only its HTML manifest, keeps saved keys, and refresh replaces expired links',async()=>{
 let manifests=0;
 const reader=createWebSources({interval:0,resourceUrl:url=>'native:'+url,fetcher:async url=>{
  if(new URL(url).pathname.startsWith('/chapters/')){manifests++;return new Response(pages.replaceAll('/1.jpg','/'+manifests+'1.jpg'));}
  return new Response(html([1,2,3]));
 }});
 const first=await reader.chapter(key(1));assert.equal(first.current.key,key(1));assert.equal(first.next.key,key(2));
 assert.ok(first.pages.every(url=>url.startsWith('native:https://')));
 await reader.chapter(key(1));assert.equal(manifests,1);
 assert.notDeepEqual((await reader.chapter(key(1),{refresh:true})).pages,first.pages);assert.equal(manifests,2);
});
test('an invalid HTML manifest does not poison a later chapter open',async()=>{
 let valid=false;
 const reader=createWebSources({interval:0,fetcher:async url=>new Response(new URL(url).pathname.startsWith('/chapters/')?valid?pages:'<p>No material</p>':new URL(url).hostname==='mangakatana.com'?'<div id="book_list"></div>':html([1,2]))});
 await assert.rejects(reader.chapter(key(1)));valid=true;
 assert.equal((await reader.chapter(key(1))).pages.length,2);
});
test('remembered backup metadata stays flat after repeated title navigation',()=>{
 const reader=createWebSources();let value=reader.remember({...item,readingOptions:[item]});
 for(let n=0;n<40;n++)value=reader.remember({...value,readingOptions:[value]});
 assert.ok(JSON.stringify(value).length<2500);assert.equal(value.readingOptions[0].readingOptions,undefined);
});
