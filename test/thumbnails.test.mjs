import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createApp} from '../server.mjs';
import {newsThumbnail} from '../thumbnails.mjs';

test('inbox thumbnail discovers publisher hero, caches image bytes and leaves stored paragraphs unchanged',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'news-thumbnails-'));t.after(()=>rm(dir,{recursive:true,force:true}));const calls=[];
 const app=await createApp({dir,autoSync:false,fetcher:async url=>{calls.push(url);return url.endsWith('/photo.jpg')?{type:'image/jpeg',bytes:Buffer.from([255,216,255])}:{type:'text/html',text:'<html><head><meta property="og:image" content="/photo.jpg"></head><body><p>正文</p></body></html>'};}});app.server.listen(0,'127.0.0.1');await once(app.server,'listening');t.after(()=>app.server.close());const base=`http://127.0.0.1:${app.server.address().port}`;
 const s=await app.desk.addSource({type:'rss',name:'来源',url:'https://example.com/feed'});const d=await app.desk.addDocument({sourceId:s.id,title:'新闻',text:'RSS 简介',kind:'rss',url:'https://example.com/story',raw:Buffer.from('{"entry":{"content":"<p>RSS 简介</p>"}}')});const paragraphs=JSON.stringify(d.paragraphs);
 const [a,b]=await Promise.all([fetch(base+'/api/thumbnail?id='+d.id),fetch(base+'/api/thumbnail?id='+d.id)]);assert.equal(a.status,200);assert.equal(b.status,200);assert.equal(a.headers.get('content-type'),'image/jpeg');assert.equal(calls.length,2);assert.equal(JSON.stringify(d.paragraphs),paragraphs);assert.equal(d.fullTextId,undefined);
 await fetch(base+'/api/thumbnail?id='+d.id);assert.equal(calls.length,2);const state=app.desk.state().documents.find(x=>x.id===d.id);assert.equal(state.thumbnail.available,true);assert.equal(state.thumbnail.src,undefined);
});
test('missing images return an empty response and failed discovery is negatively cached',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'news-no-thumbnail-'));t.after(()=>rm(dir,{recursive:true,force:true}));let requests=0;
 const {desk,server}=await createApp({dir,autoSync:false,fetcher:async()=>{requests++;return {type:'text/html',text:'<html><body><p>只有文字</p></body></html>'};}});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());const base=`http://127.0.0.1:${server.address().port}`;
 const s=await desk.addSource({type:'rss',name:'来源',url:'https://example.com/feed'});const d=await desk.addDocument({sourceId:s.id,title:'无图',text:'正文',kind:'rss',url:'https://example.com/story',raw:Buffer.from('{"entry":{}}')});assert.equal((await fetch(base+'/api/thumbnail?id='+d.id)).status,204);assert.equal((await fetch(base+'/api/thumbnail?id='+d.id)).status,204);assert.equal(requests,1);assert.equal(desk.state().documents[0].thumbnail.available,false);
});
test('thumbnail fetches are limited to three concurrent sources',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'news-thumbnail-limit-'));t.after(()=>rm(dir,{recursive:true,force:true}));let active=0,max=0,release,started;const gate=new Promise(r=>release=r),ready=new Promise(r=>started=r);
 const {desk}=await createApp({dir,autoSync:false,fetcher:async()=>{active++;max=Math.max(max,active);if(active===3)started();await gate;active--;return {type:'image/png',bytes:Buffer.from('png')};}});
 const s=await desk.addSource({type:'file',name:'来源'});const docs=[];for(let i=0;i<6;i++)docs.push(await desk.addDocument({sourceId:s.id,title:'新闻'+i,text:'正文',kind:'web',url:'https://example.com/story'+i,extension:'html',raw:Buffer.from('<meta property="og:image" content="/image'+i+'.png">')}));const work=Promise.all(docs.map(d=>newsThumbnail(desk,d)));await ready;assert.equal(max,3);release();await work;assert.equal(max,3);
});
