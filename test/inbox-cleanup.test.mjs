import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server.mjs';

async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'news-inbox-cleanup-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const {desk,smart,workflow}=await createApp({dir,autoSync:false});
 t.after(()=>smart.close());
 const {db}=desk;
 const project=name=>smart.save({name,spec:{keywords:name,feeds:['https://news.example.org/feed'],interval:60},enabled:false});
 const a=await project('Market news'),b=await project('Trade news');
 // Use the same source for all three rows. Only project matches determine membership.
 const story=(title,ids,extra={})=>desk.addDocument({
  sourceId:a.sourceId,title,text:title,url:'https://news.example.org/'+title,
  smartMatches:Object.fromEntries(ids.map(id=>[id,{labels:[]}])),...extra
 });
 const one=await story('one',[a.id],{kind:'rss'});
 const full=await story('full',[a.id],{readerOnly:true,parentId:one.id});
 one.fullTextId=full.id;
 one.saved=full.saved=true;
 const both=await story('both',[a.id,b.id]);
 const other=await story('other',[b.id]);
 db.briefingTasks.push({id:'single',projectId:a.id},{id:'multi',projectIds:[a.id,b.id]},{id:'all',projectIds:[]});
 db.reports.push({id:'history',taskId:'single',documentIds:[full.id]},{id:'recent',taskId:'multi',documentIds:[other.id]});
 await desk.persist();
 return {db,a,b,one,full,both,other,smart,story,
  deleteProject:inboxCleanup=>smart.handle('/api/projects/delete',{id:a.id,inboxCleanup}),
  deleteBriefing:(id,inboxCleanup)=>workflow.handle('/api/briefings/delete',{id,inboxCleanup}),
  saved:async()=>JSON.parse(await readFile(join(dir,'desk.json'),'utf8'))
 };
}

test('deleting a briefing or project without opting into cleanup keeps every inbox article',async t=>{
 const {deleteBriefing,deleteProject,saved}=await fixture(t);
 await deleteBriefing('multi');
 await deleteProject();
 const db=await saved();
 assert.equal(db.documents.length,4);
 assert.ok(db.documents.every(d=>!d.deletedAt));
});

test('project cleanup removes saved articles and their full texts but preserves shared stories and historical editions',async t=>{
 const {deleteProject,saved,a,b,one,full,both,other}=await fixture(t);
 const {removed}=await deleteProject({projectIds:[a.id],includeShared:false,storyIds:[one.id]});
 assert.equal(removed,1);
 const db=await saved();
 assert.deepEqual(db.smartSubscriptions.map(p=>p.id),[b.id]);
 assert.deepEqual(db.documents.filter(d=>d.deletedAt).map(d=>d.id).sort(),[one.id,full.id].sort());
 assert.deepEqual(db.documents.filter(d=>!d.deletedAt).map(d=>d.id).sort(),[both.id,other.id].sort());
 assert.deepEqual(Object.keys(db.documents.find(d=>d.id===both.id).smartMatches),[b.id]);
 assert.deepEqual(db.reports.find(r=>r.id==='history').documentIds,[full.id]);
});

test('a multi-project briefing permits cleanup of one linked project including explicitly confirmed shared stories',async t=>{
 const {deleteBriefing,saved,a,one,full,both,other}=await fixture(t);
 await deleteBriefing('multi',{projectIds:[a.id],includeShared:true,storyIds:[one.id,both.id]});
 const db=await saved();
 assert.equal(db.smartSubscriptions.length,2);
 assert.ok(!db.briefingTasks.some(task=>task.id==='multi'));
 assert.deepEqual(db.reports.map(r=>r.id),['history']);
 assert.deepEqual(db.documents.filter(d=>d.deletedAt).map(d=>d.id).sort(),[one.id,full.id,both.id].sort());
 assert.deepEqual(db.documents.filter(d=>!d.deletedAt).map(d=>d.id),[other.id]);
});

test('a story shared only between selected projects belongs to their combined inbox scope',async t=>{
 const {deleteBriefing,saved,a,b,one,both,other}=await fixture(t);
 const {removed}=await deleteBriefing('multi',{projectIds:[a.id,b.id],includeShared:false,storyIds:[one.id,both.id,other.id]});
 assert.equal(removed,3);
 assert.ok((await saved()).documents.every(d=>d.deletedAt));
});

test('invalid cleanup scopes and hidden or unconfirmed stories fail before deleting the target',async t=>{
 const {db,deleteProject,deleteBriefing,saved,a,b,one,full,both,other}=await fixture(t);
 const before=await saved();
 const plan={projectIds:[a.id],includeShared:false,storyIds:[one.id]};
 for(const story of [full,both,other]){
  await assert.rejects(deleteProject({...plan,storyIds:[one.id,story.id]}));
 }
 const unrelated={...plan,projectIds:[b.id],storyIds:[other.id]};
 await assert.rejects(deleteProject({...plan,includeShared:'false',storyIds:[both.id]}));
 await assert.rejects(deleteProject(unrelated));
 await assert.rejects(deleteBriefing('single',unrelated));
 await assert.rejects(deleteBriefing('all',plan));
 await assert.rejects(deleteBriefing('all',{...plan,projectIds:[]}));
 assert.ok(db.documents.every(d=>!d.deletedAt));
 assert.equal(db.smartSubscriptions.length,2);
 assert.equal(db.briefingTasks.length,3);
 assert.deepEqual(await saved(),before);
});

test('cleanup rechecks ownership and never includes arrivals while a collector stops',async t=>{
 const {smart,story,a,b,one,deleteProject,saved}=await fixture(t);
 const controller=new AbortController();
 const promise=new Promise(resolve=>controller.signal.addEventListener('abort',resolve)).then(async()=>{
  one.smartMatches[b.id]={labels:[]};
  await story('late',[a.id]);
  smart.active.delete(a.id);
 });
 smart.active.set(a.id,{controller,job:{promise}});
 const {removed}=await deleteProject({projectIds:[a.id],includeShared:false,storyIds:[one.id]});
 assert.equal(removed,0);
 const db=await saved();
 assert.equal(db.documents.length,5);
 assert.ok(db.documents.every(d=>!d.deletedAt));
 assert.deepEqual(Object.keys(db.documents.find(d=>d.id===one.id).smartMatches),[b.id]);
});
