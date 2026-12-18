import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Workflow} from '../workflow.mjs';
import {projectGroups,memoryScope,recallNote,projectGuide,eventRequest} from '../project-memory.mjs';
import {presets} from '../briefing-presets.mjs';
import {Desk} from '../core.mjs';

function source(id){
 return {id,kind:'web',title:'Transit report '+id,sourceName:'Agency '+id,version:'1',
  publishedAt:'2026-12-14T15:30:00Z',collectedAt:'2026-12-14T16:00:00Z',
  smartMatches:{news:{subscriptionName:'Transit'}},
  paragraphs:Array.from({length:4},(_,i)=>({
   id:id+'-'+i,text:'Alice Jones disputed a claim about project '+id+' and issue '+i+' on December 13 '+('evidence '.repeat(110))+'.'
  }))};
}
function fixture(){
 const desk=new Desk('unused');
 desk.persist=async()=>{};
 const db=desk.db;
 Object.assign(db,{documents:Array.from({length:11},(_,i)=>source('s'+i)),reports:[],research:[],
  preferences:{reportLanguage:'English'},smartSubscriptions:[{id:'news',name:'Transit'}],
  briefingTasks:[{id:'task',projectId:'news',timeZone:'UTC',days:7}],templates:presets.map(p=>({...p,builtIn:true}))});
 const workflow=new Workflow(desk);
 workflow.profiles=[{id:'model',model:'test',baseURL:'http://localhost',isDefault:true}];
 let calls=[];
 workflow.withModelActivity=async()=>{
  const phase=[...workflow.jobs.values()].find(j=>j.status==='running').phase;
  calls.push(phase);
  if(phase==='verify')return '{"edits":[]}';
  return phase==='read'?'Transit report [1]':'## Facts\nThe report was disputed [1]';
 };
 async function run(template='summary'){
  db.briefingTasks[0].templateId=template;
  calls.length=0;
  const j=await workflow.generateReport({taskId:'task',date:'2026-12-16',snapshotAt:'2026-12-16T00:00:00Z'});
  const report=await j.promise;
  return {report,job:j,calls:[...calls]};
 }
 return {desk,db,workflow,run};
}

test('all five full formats share notes, exact editions skip all calls, additions only index new stories',async()=>{
 const {desk,db,run}=fixture();
 const first=await run();
 assert.equal(first.job.status,'completed',first.job.error);
 assert.equal(first.report.language,'English');
 assert.doesNotMatch(first.report.instructions,/\p{Script=Han}/u);
 const n=first.report.materialStats.eventGroups;
 assert.ok(n>1);
 assert.equal(first.report.generationTiming.reads,n);
 assert.equal(first.report.generationTiming.merges,1);
 db.documents[0].shortSummary={text:'Background summary arrived after publication.'};
 db.documents[0].smartMatches.news.summary='Revised reading hint';
 const repeated=await run();
 assert.equal(repeated.report.reusedEditionId,first.report.id);
 assert.deepEqual(repeated.calls,[]);
 assert.equal(desk.state().reportEventMemory,undefined);
 assert.equal(desk.state().reportNoteCache,undefined);
 const formats=presets.filter(p=>p.kind==='full').map(p=>p.id);
 assert.deepEqual(new Set(formats),new Set(['summary','timeline','perspectives','factcheck','default']));
 for(const template of formats.filter(id=>id!=='summary')){
  const {report,job}=await run(template);
  assert.equal(job.status,'completed',job.error);
  assert.doesNotMatch(report.instructions,/\p{Script=Han}/u);
  assert.equal(report.generationTiming.reads,0);
  assert.equal(report.materialStats.reusedStories,11);
  assert.equal(report.materialStats.reusedGroups,n);
  assert.equal(report.templateId,template);
 }
 db.documents.unshift(source('breaking'));
 const added=(await run('perspectives')).report;
 assert.equal(added.generationTiming.reads,1);
 assert.equal(added.materialStats.reusedStories,11);
 assert.equal(added.citations[0].docId,'breaking');
 const changed=db.documents[1];
 changed.paragraphs[0].text='Correction on December 13 for a disputed transit plan by Alice Jones.';
 const updated=(await run('timeline')).report;
 assert.equal(updated.generationTiming.reads,1);
 assert.ok(updated.materialStats.reusedStories<12);
 const forgotten=db.reportEventMemory.filter(g=>g.ids.includes(db.documents[2].id));
 assert.ok(forgotten.length>0);
 await desk.deleteDocuments([db.documents[2].id]);
 assert.ok(forgotten.every(g=>!Object.hasOwn(db.reportNoteCache,g.key)));
 const reduced=(await run('summary')).report;
 assert.equal(reduced.documentCount,11);
 assert.ok(!reduced.documentIds.includes(db.documents[2].id));
 assert.ok(reduced.generationTiming.reads>=1);
 db.preferences.reportLanguage='中文';
 const reused=await run();
 assert.equal(reused.report.language,'English');
 assert.equal(reused.report.reusedEditionId,reduced.id);
 assert.deepEqual(reused.calls,[]);
});

test('event note instructions stay in English and preserve multilingual focus and source text',()=>{
 const passage={docId:'a',number:1,text:'Source text'};
 const request=(focus,p)=>eventRequest({local:[p]},'Use only archived evidence.',focus,'English')[1].content;
 const prompt=request('',passage);
 assert.doesNotMatch(prompt,/\p{Script=Han}/u);
 assert.match(prompt,/Output language: English/);
 const multilingual=request('贸易',{...passage,text:'关税调整。'});
 assert.match(multilingual,/Focus: 贸易/);
 assert.match(multilingual,/\[1\] 关税调整。/);
});

test('local notes remap every reference on reordering and cannot point outside the group',()=>{
 const rows=['a','b','c'].map((docId,i)=>({docId,paragraphId:'p1',text:'Source text '+i,number:i+1}));
 const [first]=projectGroups(rows,'A');
 const [again]=projectGroups(rows.toReversed().map((p,i)=>({...p,number:i+1})),'A',[{ids:first.ids,scope:'A'}]);
 assert.equal(first.key,again.key);
 assert.equal(recallNote(again,'A [ 1 ] B [1, 2] C [3]'),'A [3] B [3][2] C [1]');
 for(const bad of ['missing','[1] [4]','[1] [0]','[1] [2-4]'])assert.equal(recallNote(again,bad),null);
 assert.notEqual(first.key,projectGroups(rows,'B')[0].key);
 assert.notEqual(first.key,projectGroups(rows,'A',[],null,new Map([['a','updated']]))[0].key);
 assert.notEqual(first.key,projectGroups(rows.map(p=>({...p,sourceName:'New source'})),'A')[0].key);
 assert.notEqual(memoryScope('one','a'),memoryScope('one','b'));
 assert.notEqual(memoryScope('one','a'),memoryScope('two','a'));
});

test('oversized stories retain passage splitting, and changed group size never bypasses the budget',()=>{
 const rows=['a','b'].map((docId,i)=>({docId,paragraphId:'p',text:'x'.repeat(12000),number:i+1}));
 assert.equal(projectGroups(rows,'s',[{scope:'s',ids:['a','b']}]).length,2);
 assert.equal(projectGroups(rows.map(r=>({...r,docId:'one'})),'s'),null);
});

test('the cross-source comparison includes new contradictory originals, not just old note references',()=>{
 const input=[{docId:'a',number:1,text:'The 42-year-old chef was reported missing.'},
  {docId:'b',number:2,text:'The 26-year-old chef was reported missing.'}];
 const guide=projectGuide(input,['A 42-year-old chef was reported missing [1]']);
 assert.doesNotMatch(guide,/\p{Script=Han}/u);
 for(const passage of input)assert.ok(guide.includes(passage.text));
});

test('a failed source note is not published or reused and completed groups survive a retry',async()=>{
 const {db,run,workflow}=fixture();
 const normal=workflow.withModelActivity;
 let n=0;
 workflow.withModelActivity=async(...args)=>++n===2?'Out-of-group [9999]':normal(...args);
 const failed=await run();
 assert.equal(failed.job.status,'failed');
 assert.equal(db.reportDrafts[0].notes.length,1);
 assert.equal(db.reportEventMemory,undefined);
 workflow.withModelActivity=normal;
 const retried=await run();
 assert.equal(retried.job.status,'completed',retried.job.error);
 assert.equal(retried.calls.filter(x=>x==='read').length,retried.report.materialStats.eventGroups-1);
 assert.equal((await run('perspectives')).report.generationTiming.reads,0);
});
