import assert from 'node:assert/strict';
import test from 'node:test';
import { automaticSources, createWebSources, parseSourceChapters, parseSourcePages, parseSourceSearch, parseSourceSeries } from '../reader/web-sources.mjs';
import { mergeReadingResults } from '../src/catalog.js';
import { chapterCoverage } from '../src/chapters.js';
import { normalizeZoom } from '../src/reader-layout.js';
const series = {id:'example.42',key:'katana:example.42',provider:'katana',type:'manhwa',title:'Example',language:'en'};
const link=(n,label='Chapter '+n)=>`<a href="https://mangakatana.com/manga/example.42/c${n}">${label}</a>`;
const title=(chapters,format='Manhwa')=>`<nav class="genres"><a>Adult</a><a>Manhua</a></nav><div class="media"><div class="cover"><img src="/imgs/42.jpg"></div><div class="info"><h1 class="heading">Example</h1><div class="genres"><a>${format}</a><a>Action</a></div><div class="alt_name">Other Name; Another Name</div><div class="summary"><p>English reading example.</p></div><div class="value status">Completed</div></div></div><div class="chapters">${chapters}</div><aside><a href="https://mangakatana.com/manga/unrelated.9/c999">Chapter 999</a></aside>`;
const page=(n,host='i1.mangakatana.com')=>`https://${host}/token/fixture/${n}.jpg`;
const manifest=(count=2,urls=[page(1),page(2)])=>`<div data-pages="${count}"></div><script>var ads=['https://unrelated.example/ad.jpg'];var imgs=[${urls.map(url=>"'"+url+"'").join(',')}];obj.attr('data-src', imgs[i]);</script>`;

test('automatic English providers cover all three formats without depending on blocked optional sources',()=>{
 for(const type of ['manga','manhwa','manhua']){
  assert.ok(automaticSources(type).includes('katana'));
  assert.ok(!automaticSources(type).includes('weeb'));
 }
 assert.ok(!automaticSources('manhwa').includes('pill'));
});

test('Katana details use the title genres rather than the global navigation genres',()=>{
 for(const [format,type] of [['Manga','manga'],['Manhwa','manhwa'],['Manhua','manhua']]){
  const s=parseSourceSeries('katana','example.42',title(link(2,'Chapter 2 [END]'),format));
  assert.equal(s.type,type);
  assert.equal(s.language,'en');
  assert.equal(s.lastChapter,'2');
  assert.equal(s.cover,'https://mangakatana.com/imgs/42.jpg');
  assert.deepEqual(s.aliases,['Other Name','Another Name']);
 }
});

test('Katana search handles both directory cards and direct title redirects, enforcing format',()=>{
 const card=(id,format)=>`<div class="item"><img src="/imgs/${id}.jpg"><h3 class="title"><a href="/manga/${id}">${id}</a></h3><div class="genres"><a>${format}</a></div></div>`;
 const html='<div id="book_list">'+card('example.42','Manhwa')+card('other.43','Manhua')+card('excluded.44','Adult')+'</div><a class="next page-numbers">Next</a>';
 const result=parseSourceSearch('katana',html,{page:1,type:'manhwa'});
 assert.deepEqual(result.items.map(row=>row.id),['example.42']);assert.equal(result.hasNext,true);
 const redirect='<meta property="og:url" content="https://mangakatana.com/manga/example.42">'+title(link(1));
 assert.equal(parseSourceSearch('katana',redirect,{page:1,type:'manhwa'}).items.length,1);
 assert.equal(parseSourceSearch('katana',redirect,{page:1,type:'manga'}).items.length,0);
});

test('the full source index retains thousands of chapters, decimals and typoed labels without unrelated recommendations',()=>{
 const rows=Array.from({length:3846},(_,i)=>link(i+1,i===440?'Chaprer 441':'Chapter '+(i+1))).reverse().join('');
 const chapters=parseSourceChapters('katana',series,title(rows+link(2.5)));
 assert.equal(chapters.length,3847);
 assert.deepEqual(chapters.slice(0,4).map(row=>row.number),['1','2','2.5','3']);
 assert.equal(chapters.at(-1).number,'3846');
 assert.equal(chapters.find(row=>row.number==='441').title,'Chapter 441');
 assert.deepEqual(chapterCoverage(chapters,3846).gaps,[]);
 assert.throws(()=>parseSourceChapters('katana',series,'<h1>Temporary error</h1>'),/could not be read/);
});

test('Katana image manifests select the reading array without executing scripts and reject missing pages',()=>{
 assert.deepEqual(parseSourcePages('katana',manifest()),[page(1),page(2)]);
 assert.throws(()=>parseSourcePages('katana',manifest(3)),/valid complete/);
 assert.throws(()=>parseSourcePages('katana',manifest(2,[page(1),page(1)])),/valid complete/);
 assert.throws(()=>parseSourcePages('katana',manifest(2,[page(1),page(2,'evil.example')])),/valid complete/);
 assert.throws(()=>parseSourcePages('katana','<title>Attention Required! | Cloudflare</title>'),/verification/);
});

test('manhwa and manhua automatically resolve a matching English source and open the next ordered chapter',async()=>{
 for(const [format,type] of [['Manhwa','manhwa'],['Manhua','manhua']]){
  const requests=[];
  const reader=createWebSources({interval:0,fetcher:async url=>{
   requests.push(new URL(url));
   if(new URL(url).pathname.startsWith('/page/'))return new Response('<meta property="og:url" content="https://mangakatana.com/manga/example.42">'+title(link(2)+link(1),format));
   if(new URL(url).pathname==='/manga/example.42')return new Response(title(link(2)+link(1),format));
   if(new URL(url).pathname==='/manga/example.42/c1')return new Response(manifest());
   throw Error('Unexpected source '+url);
  }});
  const result=await reader.alternatives({...series,provider:'kitsu',type});
  assert.equal(result.failed,0);assert.equal(result.choices.length,1);
  const current=await reader.chapter(result.choices[0].chapters[0].key);
  assert.equal(current.current.number,'1');assert.equal(current.next.number,'2');assert.equal(current.pages.length,2);
  assert.ok(requests.every(url=>url.host==='mangakatana.com'));
 }
});

test('combined reading catalogs merge exact editions and preserve alternative provider links',()=>{
 const original={...series,year:'2020'};
 const rows=mergeReadingResults([original,{...original,key:'pill:123.example',provider:'pill'}, {...original,key:'pill:42.example',provider:'pill',year:'1990'}, {...original,key:'katana:sequel.43',title:'Example 2'}]);
 assert.equal(rows.length,3);assert.equal(rows[0].alternativeSources[0].provider,'pill');
 assert.equal(original.alternativeSources,undefined);
});

test('reading size never shrinks below fit width or accepts unbounded stored values',()=>{
 for(const value of [-100,0,50,100,NaN,'invalid'])assert.equal(normalizeZoom(value),100);
 assert.equal(normalizeZoom(150),150);assert.equal(normalizeZoom(9999),200);
});

test('chapter failover requires an English number match and disambiguates volume resets',async()=>{
 const {matchingEnglishChapter}=await import('../src/chapters.js');
 const rows=[{id:'a',number:'1',volume:'1',language:'en'},{id:'b',number:'1',volume:'2',language:'en'},{id:'c',number:'2',language:'es'}];
 assert.equal(matchingEnglishChapter(rows,{number:'1'}),undefined);
 assert.equal(matchingEnglishChapter(rows,{number:'1.0',volume:'2'}).id,'b');
 assert.equal(matchingEnglishChapter(rows,{number:'2'}),undefined);
 assert.equal(matchingEnglishChapter(rows,{number:null}),undefined);
});

test('chapter refresh replaces expiring image links and rejects a wrong-chapter response',async()=>{
 let manifests=0;let wrong=false;
 const reader=createWebSources({interval:0,fetcher:async url=>{
  if(new URL(url).pathname==='/manga/example.42')return new Response(title(link(1)));
  manifests++;
  return new Response(`<meta property="og:url" content="https://mangakatana.com/manga/example.42/c${wrong?99:1}">`+manifest(2,[page(manifests*10),page(manifests*10+1)]));
 }});
 const key='source-chapter:katana:example.42:example.42.c1';
 const first=await reader.chapter(key);await reader.chapter(key);assert.equal(manifests,1);
 const refreshed=await reader.chapter(key,{refresh:true});assert.equal(manifests,2);assert.notEqual(first.pages[0],refreshed.pages[0]);
 wrong=true;await assert.rejects(reader.chapter(key,{refresh:true}),/different chapter/);
});

test('nonconsecutive reader navigation is explicit and source switching cannot select another season',async()=>{
 const {matchingEnglishChapter,nextChapterGap}=await import('../src/chapters.js');
 assert.deepEqual(nextChapterGap({number:'0'},{number:'200'}),{from:1,to:199});
 assert.equal(nextChapterGap({number:'1'},{number:'1.5'}),null);
 assert.equal(nextChapterGap({number:'1',volume:'1'},{number:'3',volume:'2'}),null);
 assert.equal(matchingEnglishChapter([{number:'1',volume:'1',language:'en'}],{number:'1',volume:'2'}),undefined);
});
