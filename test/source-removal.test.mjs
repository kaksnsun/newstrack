import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Desk} from '../core.mjs';
test('removing a subscription stops collection but preserves stories, archives and source identity after restart and resubscription',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'news-removal-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 let desk=await new Desk(dir).init();const source=await desk.addSource({type:'rss',name:'Fixture',url:'https://example.com/feed'});
 const doc=await desk.addDocument({sourceId:source.id,title:'Retained story',text:'Original evidence',originalName:'story.txt'});doc.saved=true;
 desk.syncing.add(source.id);await assert.rejects(desk.removeSource(source.id),/正在采集/);desk.syncing.delete(source.id);
 await desk.removeSource(source.id);assert.equal(desk.state().sources.length,0);assert.equal(desk.state().documents[0].saved,true);assert.equal(await readFile(join(dir,'originals',doc.originalFile),'utf8'),'Original evidence');await assert.rejects(desk.sync(source.id),/来源不存在/);
 desk=await new Desk(dir).init();assert.equal(desk.state().sources.length,0);assert.equal(desk.db.documents[0].id,doc.id);
 const restored=await desk.addSource({type:'rss',name:'Fixture',url:source.url});assert.equal(restored.id,source.id);assert.equal(restored.enabled,true);assert.equal(desk.state().sources.length,1);
});
