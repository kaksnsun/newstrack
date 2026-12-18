import test from 'node:test';
import assert from 'node:assert/strict';
import {CATALOG} from '../catalog.mjs';
import {officialSearch,officialSources,articleKey,newsRows,siteQueries} from '../official-discovery.mjs';
import {officialSites} from '../publisher-sites.mjs';
import {archiveSearch} from '../publisher-search.mjs';
import {smartHistoryBody} from '../public/smart-ui.js';
import {parseHTML} from 'linkedom';

const spec={keywords:'Jane Alice May Miller',feeds:CATALOG.map(c=>c.url)};
const bbc=officialSources(spec).find(c=>c.id==='bbc');
const opts={sources:[bbc],now:new Date('2026-12-16T00:00Z'),days:30,queries:['Jane Miller'],signal:new AbortController().signal};
const card=(id,base='')=>'<a href="'+base+'/news/articles/'+id+'"><h2>Jane Miller calls for changes in the energy industry</h2><p data-testid="card-description">The report was released in London.</p></a>';
const xml=(id,title,date='2026-12-10')=>'<url><loc>https://www.bbc.com/news/articles/'+id+'</loc><news:news><news:title>'+title+'</news:title><news:publication_date>'+date+'</news:publication_date></news:news></url>';

test('discovery respects the opt-out and shares one search across publisher editions',()=>{
 assert.deepEqual(officialSources({...spec,publisherSearch:false}),[]);
 assert.deepEqual(officialSources({...spec,keywords:'  '}),[]);
 assert.deepEqual(officialSources({...spec,feeds:['https://example.com/rss']}),[]);
 assert.equal(officialSources(spec).filter(c=>c.id==='bbc').length,1);
 assert.equal(officialSources(spec).filter(c=>c.id==='guardian').length,1);
 assert.deepEqual(siteQueries(['"Jane Alice May Miller"','"Jane Alice May Miller" clean energy','third']),['"Jane Alice May Miller"','Jane Miller','third']);
 assert.deepEqual(siteQueries(['"climate impacts"','climate costs']),['"climate impacts"','climate costs']);
 assert.equal(articleKey('https://bbc.co.uk/news/articles/abc?utm_source=test'),articleKey('https://www.bbc.com/news/articles/abc'));
 assert.notEqual(articleKey('https://bbc.com.evil.com/news/articles/abc'),articleKey('https://bbc.com/news/articles/abc'));
});

test('BBC searches multiple pages and merges news XML while enforcing scope and actual publication dates',async()=>{
 const calls=[],entry={};
 const read=async url=>{
  if(url===bbc.index)return {text:'<urlset>'+xml('one','Jane Miller reports on climate change')+xml('four','Jane Miller calls for a global energy review')+xml('five','Miller wins the race for the national title')+xml('six','Jane Miller reports on climate change','2020-01-01')+'</urlset>'};
  const page=new URL(url).searchParams.get('page');calls.push(page);
  return {text:'<main>'+(page==='1'?card('one')+card('fake','https://bbc.com.example.org')+card('old')+card('redirect'):card('two'))+'</main>'};
 };
 const metadata=async url=>({url:url.endsWith('redirect')?'https://another.example.org/':url,published_date:url.endsWith('old')?'2020-01-01':'2026-12-12',content:'English article summary'});
 const rows=await officialSearch({...opts,read,metadata,entry});
 assert.deepEqual(calls,['1','2','3','4']);
 assert.deepEqual(rows.map(r=>r.url.split('/').at(-1)).sort(),['four','one','two']);
 assert.deepEqual(rows.map(r=>r.via).sort(),['index','site','site']);
 assert.equal(entry.publishers[0].site,2);
 assert.equal(entry.publishers[0].index,1);
 assert.equal(rows.find(r=>r.via==='index').content,'English article summary');
 calls.length=0;
 await officialSearch({...opts,read,metadata,entry:{},repeat:true});
 assert.deepEqual(calls,['1']);
});

test('first search continues past one quiet page, resets on new stories and ignores duplicate or invalid results',async()=>{
 const pages=[[],[card('one')],[card('one','https://bbc.co.uk')],[card('two')],[card('foreign','https://not-bbc.example')],[card('two')],[card('late')]];
 const calls=[],entry={};
 const read=async url=>{
  const page=Number(new URL(url).searchParams.get('page'));
  calls.push(page);
  return {text:'<main>'+pages[page-1].join('')+'</main>'};
 };
 const metadata=async url=>({url,published_date:'2026-12-12'});
 const rows=await officialSearch({...opts,sources:[{...bbc,index:null}],read,metadata,entry});
 assert.deepEqual(calls,[1,2,3,4,5,6]);
 assert.deepEqual(rows.map(r=>r.url.split('/').at(-1)),['one','two']);
 assert.equal(entry.reason,undefined);
});

test('first search limits pages per query, counts duplicates across phrases and stops on entirely expired pages',async()=>{
 const calls={};
 const site={url:(q,p)=>q+'-'+p,parse:text=>JSON.parse(text)};
 const source={...bbc,site,index:null};
 const queries=['Jane Miller','Jane talks','Jane votes','Jane policy','Jane energy','Jane sixth'];
 const read=async key=>{
  const [q,p]=key.split('-');
  (calls[q]??=[]).push(Number(p));
  const id=q==='Jane talks'?'1':q.replace(' ','')+p;
  const row={title:'Jane Miller raises concerns about energy policy',url:'https://www.bbc.com/news/articles/'+(q===queries[0]?p:id),
   published_date:q==='Jane votes'?'2020-01-01':'2026-12-12'};
  return {text:JSON.stringify([row])};
 };
 const entry={};
 const rows=await officialSearch({...opts,sources:[source],queries,read,entry});
 assert.deepEqual(Object.keys(calls),queries.slice(0,5));
 assert.deepEqual(Object.values(calls).map(xs=>xs.length),[10,2,1,10,10]);
 assert.equal(rows.length,30);
 assert.equal(entry.publishers[0].pages,33);
 assert.equal(entry.reason,undefined);
});

test('a blocked search can still use the news index and missing snippets do not discard valid results',async()=>{
 const entry={};
 const read=async url=>{
  if(url!==bbc.index)throw Error('HTTP 403');
  return {text:'<urlset>'+xml('article','Jane Miller &amp; her team publish environmental research')+'</urlset>'};
 };
 const rows=await officialSearch({...opts,entry,read,metadata:async()=>{throw Error('timeout')}});
 assert.match(entry.reason,/bbc.com HTTP 403/);
 assert.equal(rows[0].title,'Jane Miller & her team publish environmental research');
 assert.equal(newsRows(xml('article','<![CDATA[Jane Miller & her team]]>'))[0].title,'Jane Miller & her team');
 assert.deepEqual(newsRows('<url><loc>https://example.org</loc><lastmod>2026-12-10</lastmod></url>'),[]);
 const blocked={};
 assert.deepEqual(await officialSearch({...opts,entry:blocked,read:async()=>({text:'<html></html>'})}),[]);
 assert.ok(blocked.publishers[0].indexError);
});

test('site-specific paging, archive dates and off-topic links stay bounded',async()=>{
 assert.equal(officialSites.africanews.url('query',2),null);
 assert.equal(new URL(officialSites.pbs.url('a & b',2)).searchParams.get('q'),'a & b');
 assert.deepEqual(officialSites.ars.parse('<rss><channel><title>Archives</title></channel></rss>'),[]);
 const loc=(date,slug)=>'<loc>https://www.abc.net.au/news/'+date+'/'+slug+'/123</loc>';
 const seen=[];
 const rows=await archiveSearch({...opts,domains:['abc.net.au'],entry:{},
  read:async()=>({text:loc('2026-12-12','jane-miller')+loc('2021-12-10','jane-miller')+loc('2026-12-13','miller')}),
  metadata:async url=>{seen.push(url);return {url,text:'<html><head><title>Jane Miller reports</title><meta property="article:published_time" content="2026-12-12"></head></html>'}}});
 assert.equal(seen.length,1);
 assert.equal(rows.length,1);
});
test('channel details distinguish zero hits from unsupported methods and escape publisher names',()=>{
 const channels=[{channel:'官网搜索与新闻索引',count:3,status:'ok',publishers:[{domain:'<script>test</script>',site:3,index:0},{domain:'npr.org',site:null,index:0}]}];
 const html=smartHistoryBody({documents:[]},{history:[{id:'id',channels,status:'completed',accepted:0,updated:0,failed:0,filtered:0}]});
 const {document}=parseHTML(html);
 const rows=document.querySelectorAll('.publisher-counts>div');
 assert.equal(rows.length,2);
 assert.equal(rows[0].querySelector('script'),null);
 assert.match(rows[0].textContent,/Site search 3/);
 assert.match(rows[0].textContent,/News index 0/);
 assert.doesNotMatch(rows[1].textContent,/Site search/);
});
