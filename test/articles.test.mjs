import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createApp } from '../server.mjs';
import { CATALOG } from '../catalog.mjs';
import { resolveArticle } from '../articles.mjs';
import { retrieve } from '../core.mjs';

test('verified source catalogue offers RSS subscriptions idempotently, with only verified English feeds',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'news-catalog-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const {server,desk}=await createApp({dir,autoSync:false});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());const base=`http://127.0.0.1:${server.address().port}`;
 const post=(path,body)=>fetch(base+'/api/'+path,{method:'POST',body:JSON.stringify(body)});
 assert.ok(CATALOG.filter(c=>c.type==='rss').length>=33);assert.ok(CATALOG.every(c=>c.type==='rss'&&c.language==='English'));assert.ok(!CATALOG.some(c=>['nyt','bbc-zh','ap','ft','sky','wapo'].includes(c.id)));assert.ok(!CATALOG.some(c=>['reuters','eu'].includes(c.id)));assert.equal(new Set(CATALOG.map(c=>c.id)).size,CATALOG.length);
 const first=await(await post('catalog/subscribe',{id:'bbc'})).json();const second=await(await post('catalog/subscribe',{id:'bbc'})).json();assert.equal(second.duplicate,true);assert.equal(first.source.id,second.source.id);assert.equal(desk.db.sources.length,1);
 assert.equal((await post('catalog/subscribe',{id:'reuters'})).status,400);assert.equal((await post('catalog/subscribe',{id:'untrusted'})).status,400);
});
test('RSS full article is stored separately, cached, and keeps old paragraph citations and ownership',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'news-article-'));t.after(()=>rm(dir,{recursive:true,force:true}));let requests=0;
 const text='这是真正的网页正文段落，包含完整事实和背景，不能以 RSS 简介替代。'.repeat(8);
 const html=`<html><head><title>原始网页标题</title></head><body><article><h1>原始网页标题</h1><p>${text}</p><p>第二段包含独特证据：完整正文定位测试。${text}</p></article></body></html>`;
 const {server,desk}=await createApp({dir,autoSync:false,fetcher:async()=>{requests++;return {type:'text/html',url:'https://example.com/article',text:html,bytes:Buffer.from(html)};}});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());const base=`http://127.0.0.1:${server.address().port}`;
 const source=await desk.addSource({type:'rss',name:'测试来源',url:'https://example.com/rss'});
 const parent=await desk.addDocument({sourceId:source.id,title:'RSS 标题',text:'这是订阅简介，不是全文。',raw:'{"original":"RSS"}',url:'https://example.com/article',kind:'rss'});parent.saved=true;
 const [a,b]=await Promise.all([resolveArticle(desk,parent.id),resolveArticle(desk,parent.id)]);assert.equal(a.status,'full');assert.equal(a.document.id,b.document.id);assert.equal(requests,1);
 const full=a.document;assert.equal(full.parentId,parent.id);assert.equal(full.readerOnly,true);assert.equal(full.saved,true);assert.equal(full.parentCollectedAt,parent.collectedAt);assert.equal(parent.supersededBy,undefined);assert.equal(parent.paragraphs[0].text,'这是订阅简介，不是全文。');
 assert.equal(await readFile(join(dir,'originals',full.originalFile),'utf8'),html);await resolveArticle(desk,parent.id);assert.equal(requests,1);
 assert.ok(retrieve(desk.db.documents,'独特证据').every(r=>r.docId===full.id));
 await fetch(base+'/api/documents/update',{method:'POST',body:JSON.stringify({id:full.id,saved:false,read:true})});assert.equal(parent.saved,false);assert.equal(parent.read,true);assert.equal(full.saved,false);
 const search=await(await fetch(base+'/api/search',{method:'POST',body:JSON.stringify({query:'独特证据',filters:{documentIds:[parent.id]}})})).json();assert.ok(search.results.length);assert.equal(search.results[0].docId,full.id);
 const updated=await desk.addDocument({sourceId:source.id,title:'RSS 新版本',text:'简介发生变化',raw:'{"original":"RSS v2"}',url:parent.url,kind:'rss'});assert.equal(full.supersededBy,updated.id);assert.equal(retrieve(desk.db.documents,'独特证据').length,0);
 assert.ok(retrieve(desk.db.documents,'独特证据',{documentIds:[full.id]}).length,'Historical citation remains readable');
});
test('inbox retry reopens exhausted and failed RSS downloads once, leaving ordinary feed entries alone',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'news-article-retry-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 let release;
 const gate=new Promise(resolve=>{release=resolve;}),requests=[];
 const text='The city council published its detailed proposal after a long public meeting. '.repeat(6);
 const {server,desk,workflow}=await createApp({dir,autoSync:false,fetcher:async url=>{
  requests.push(url);await gate;
  return {url,type:'text/html',text:`<html><body><article><h1>News update</h1><p>${text}</p></article></body></html>`};
 }});
 t.after(()=>server.close());
 const source=await desk.addSource({type:'rss',name:'News',url:'https://example.com/rss'});
 const story=(title,pendingFullText=false)=>desk.addDocument({sourceId:source.id,kind:'rss',url:'https://example.com/'+title,title,pendingFullText,text:pendingFullText?'':'RSS excerpt'});
 const pending=await story('pending',true),legacy=await story('legacy'),feed=await story('feed');
 pending.fullTextFailures=3;
 for(const doc of [pending,legacy])Object.assign(doc,{fullTextError:'HTTP 503',fullTextCheckedAt:new Date().toISOString()});
 const retry=()=>workflow.handle('/api/documents/retry-incomplete',{ids:[pending.id,legacy.id,feed.id,pending.id]});
 const states=()=>desk.state(null,workflow.downloadingIds()).documents.filter(d=>!d.readerOnly).map(d=>d.fullTextState).sort();
 assert.deepEqual(states(),['failed','failed','feed']);
 try{
  assert.equal((await retry()).queued,2);
  assert.deepEqual(states(),['feed','pending','pending']);
  assert.equal((await retry()).queued,0);
 }finally{release();}
 await t.waitFor(()=>assert.equal(workflow.downloadingIds().size,0));
 assert.deepEqual(states(),['feed','ready','ready']);
 assert.equal(pending.fullTextFailures,undefined);
 assert.equal((await retry()).queued,0);
 for(const doc of [pending,legacy]){
  const {document}=await resolveArticle(desk,doc.id);
  assert.equal(document.id,doc.fullTextId);
  assert.equal(document.parentId,doc.id);
 }
 assert.deepEqual(requests.sort(),[legacy.url,pending.url].sort());
});
test('unavailable full article returns original feed content and a specific failure without fake text',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'news-fallback-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const {server,desk}=await createApp({dir,autoSync:false,fetcher:async()=>{throw new Error('来源返回 HTTP 403');}});t.after(()=>server.close());
 const s=await desk.addSource({type:'rss',name:'无法读取的来源',url:'https://example.com/rss'});const d=await desk.addDocument({sourceId:s.id,text:'订阅中确实存在的原始内容',kind:'rss',url:'https://example.com/blocked'});
 const result=await resolveArticle(desk,d.id);assert.equal(result.status,'feed');assert.match(result.error,/403/);assert.equal(result.document.id,d.id);assert.equal(desk.db.documents.length,1);assert.equal(result.document.paragraphs[0].text,'订阅中确实存在的原始内容');
});
