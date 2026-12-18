import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {extractPresentation,ensurePresentation,articleImage,readingDocument} from '../presentation.mjs';
import {createApp} from '../server.mjs';

test('source layout preserves paragraph IDs and places safe images after their matching text',()=>{
 const doc={url:'https://example.com/story',paragraphs:[{id:'p1',text:'新闻标题'},{id:'p2',text:'正文第一段'},{id:'p3',text:'引用文字'}]};const before=JSON.stringify(doc.paragraphs);
 const result=extractPresentation('<h2>新闻标题</h2><p>正文第一段</p><figure><img data-src="/photo.jpg" alt="现场照片"><figcaption>摄影说明</figcaption></figure><blockquote>引用文字</blockquote><img src="javascript:alert(1)"><img src="/tracking.gif" width="1" height="1">',doc);
 assert.equal(JSON.stringify(doc.paragraphs),before);assert.equal(result.kinds.p1,'heading');assert.equal(result.kinds.p3,'quote');assert.deepEqual(result.images,[{src:'https://example.com/photo.jpg',alt:'现场照片',caption:'摄影说明',afterParagraph:'p2'}]);
});
test('legacy stored HTML gains presentation and image bytes cache locally across server restarts',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'news-images-'));t.after(()=>rm(dir,{recursive:true,force:true}));let calls=0;
 const fetcher=async()=>{calls++;return {type:'image/png',bytes:Buffer.from([137,80,78,71]),url:'https://example.com/photo.png'};};
 const app=await createApp({dir,autoSync:false,fetcher});app.server.listen(0,'127.0.0.1');await once(app.server,'listening');t.after(()=>app.server.close());let base=`http://127.0.0.1:${app.server.address().port}`;
 const source=await app.desk.addSource({type:'file',name:'来源'});const body='正文事实与背景。'.repeat(40);
 const doc=await app.desk.addDocument({sourceId:source.id,title:'新闻',blocks:['小标题',body],kind:'web',url:'https://example.com/story',extension:'html',raw:Buffer.from(`<article><h2>小标题</h2><p>${body}</p><img src="/photo.png" alt="图片说明"></article>`)});const original=JSON.stringify(doc.paragraphs);
 const response=await(await fetch(base+'/api/document?id='+doc.id)).json();assert.equal(response.presentation.images.length,1);assert.equal(JSON.stringify(response.paragraphs),original);
 const image=base+'/api/article-image?id='+doc.id+'&index=0';assert.equal((await fetch(image)).headers.get('content-type'),'image/png');assert.equal((await fetch(image)).status,200);assert.equal(calls,1);assert.equal((await fetch(base+'/api/article-image?id='+doc.id+'&index=999')).status,400);
 const restarted=await createApp({dir,autoSync:false,fetcher});t.after(()=>restarted.server.close());await ensurePresentation(restarted.desk,restarted.desk.db.documents[0]);assert.equal(restarted.desk.db.documents[0].presentation.images.length,1);assert.equal(JSON.stringify(restarted.desk.db.documents[0].paragraphs),original);await articleImage(restarted.desk,restarted.desk.db.documents[0],0);assert.equal(calls,1);
});

test('article hero is retained outside Readability content and RSS analyses remain available after full text resolves',async t=>{
 const doc={url:'https://example.com/story',title:'新闻标题',paragraphs:[{id:'p1',text:'正文'}]};
 const p=extractPresentation('<p>正文</p>',doc,'<head><meta property="og:image" content="/hero.jpg"></head>');assert.equal(p.images[0].src,'https://example.com/hero.jpg');assert.equal(extractPresentation('<p>正文</p>',doc).images.length,0);
 const dir=await mkdtemp(join(tmpdir(),'news-saved-reading-'));t.after(()=>rm(dir,{recursive:true,force:true}));const {desk,server}=await createApp({dir,autoSync:false});t.after(()=>server.close());
 const source=await desk.addSource({type:'file',name:'测试来源'});const parent=await desk.addDocument({sourceId:source.id,title:'RSS',text:'简介',kind:'rss',url:doc.url,raw:Buffer.from('{}')});const full=await desk.addDocument({sourceId:source.id,title:'完整原文',text:'正文',kind:'web',identity:'article:'+parent.id,parentId:parent.id,readerOnly:true,url:doc.url});parent.fullTextId=full.id;
 parent.analyses={summary:{mode:'summary',text:'已保存的简介摘要',citations:[{docId:parent.id,paragraphId:'p1'}]}};
 const reading=await readingDocument(desk,full);assert.equal(reading.savedAnalyses.summary.text,'已保存的简介摘要');assert.equal(reading.savedAnalyses.summary.citations[0].docId,parent.id);assert.equal(full.analyses,undefined);
});

test('live coverage separates publisher index, timestamps and authors without altering paragraph anchors',()=>{
 const doc={url:'https://example.com/live',title:'Live updates',paragraphs:[{id:'p1',text:'From'},{id:'p2',text:'2h ago'},{id:'p3',text:'Opening report'},{id:'p4',text:'Reporter Name'},{id:'p5',text:'Opening paragraph.'},{id:'p6',text:'Key events'},{id:'p7',text:'5m ago'},{id:'p8',text:'Another key event without a loaded block'},{id:'p9',text:'A new development.'}]};
 const before=JSON.stringify(doc.paragraphs);const raw='<article class="block"><header><a>09.36 GMT</a><h2>Opening report</h2><img src="/avatar.jpg" alt="Reporter Name"></header><p>Opening paragraph.</p></article><article id="block-123"><header><time datetime="2026-11-09T11:39:00Z">5m ago</time><span>11.39 GMT</span></header><p>A new development.</p></article>';
 const layout=extractPresentation(raw,doc);assert.equal(JSON.stringify(doc.paragraphs),before);assert.equal(layout.images.length,0);assert.deepEqual(layout.liveblog.indexIds,['p6','p7','p8']);assert.equal(layout.liveblog.entries[1].paragraphId,'p9');assert.equal(layout.liveblog.entries[1].time,'11.39 GMT');assert.equal(layout.kinds.p3,'heading');assert.ok(layout.liveblog.bylineIds.includes('p4'));
});
