import test from 'node:test';
import assert from 'node:assert/strict';
import {Workflow} from '../workflow.mjs';
import {presets} from '../briefing-presets.mjs';
import {arrivalTime} from '../briefing-runs.mjs';

const at=(d,h=8)=>new Date(Date.UTC(2026,11,d,h));
const schedule={frequency:'daily',time:'08:00'};
const first='Brazil refused to sign the declaration because it omitted climate change.';
const second='Officials adopted several safeguards for international maritime trade.';
const third='A scientific panel published a fresh estimate for coral reef losses.';
function news(id,text,when,project='a',publishedAt=when){
  return {id,title:id,kind:'web',sourceName:'Desk',collectedAt:when.toISOString(),
    publishedAt:publishedAt.toISOString(),version:'1',smartMatches:{[project]:{}},paragraphs:[{id:'p1',text}]};
}
function fixture(){
  const db={preferences:{completed:true,reportLanguage:'中文',timeZone:'UTC'},
    smartSubscriptions:[{id:'a',name:'A'},{id:'b',name:'B'}],templates:presets.map(t=>({...t,builtIn:true})),
    documents:[news('r1',first,at(1))],reports:[],briefingTasks:[]};
  const w=new Workflow({db,persist:async()=>{}});
  w.profiles=[{id:'test',model:'test',isDefault:true}];
  const model={stages:[],matches:[1]};
  w.withModelActivity=async(role,{stage})=>{
    model.stages.push(stage);
    if(model.failure)throw Error(model.failure);
    if(stage==='正在核对简报引用')return '{"edits":[]}';
    if(stage.startsWith('正在筛选关注方向'))return JSON.stringify({matches:model.matches});
    if(stage.startsWith('正在比对历史事实'))return '{"changes":[{"id":1,"type":"new"}]}';
    return '## Progress\n\nVerified story. [1]';
  };
  async function create(extra={}){
    const {id}=await w.createBriefing({name:'峰会',templateId:'summary',days:'all',timeZone:'UTC',projectIds:['a'],...extra},at(10,10));
    const task=db.briefingTasks.find(t=>t.id===id);
    await finish(task);
    return task;
  }
  async function finish(task,status='completed'){
    const j=[...w.jobs.values()].filter(j=>j.taskId===task.id).at(-1);
    const r=await j.promise;
    assert.equal(j.status,status,j.error);
    return r;
  }
  const run=async(t,now,opts={})=>{
    await w.runBriefing(t.id,{now,freshWrite:true,...opts});
    return finish(t);
  };
  const daily=async(t,now,status)=>{await w.tick(now);return finish(t,status);};
  return {w,db,create,run,finish,daily,model};
}

test('one-off editions keep original evidence and support new templates, projects and date windows',async()=>{
  const {db,w,create,run}=fixture();
  const t=await create({projectIds:['a','b']});
  assert.equal(t.trackingStatus,'off');
  const original=structuredClone(db.reports[0]);
  assert.equal(original.kind,'full');
  assert.equal(original.templateId,'summary');
  assert.equal(original.citations[0].text,first);
  db.documents.push(news('r2',second,at(10,12),'b'));
  const edited=await run(t,at(10,13),{templateId:'perspectives'});
  assert.equal(edited.templateId,'perspectives');
  assert.deepEqual(edited.documentIds,['r1','r2']);
  assert.deepEqual((await run(t,at(10,14),{days:7})).documentIds,['r2']);
  const custom={days:'custom',rangeStart:'2026-12-01',rangeEnd:'2026-12-01'};
  assert.deepEqual((await run(t,at(10,15),custom)).documentIds,['r1']);
  await assert.rejects(run(t,at(10,16),{...custom,rangeEnd:'2026-02-29'}),/起止/);
  await w.tick(at(12));
  assert.equal(db.reports.length,4);
  assert.deepEqual(db.reports.at(-1),original);
});

test('the manual full edition enriches memory without consuming the daily window, including a late arrival',async()=>{
  const {db,w,create,run,daily}=fixture();
  const t=await create({schedule,deltaTemplateId:'positions'});
  assert.equal(db.reports[0].kind,'full');
  const next=t.nextRunAt,from=t.lastDeltaAt;
  assert.equal(next,at(11).toISOString());
  db.documents.push(news('r2',second,at(10,12)));
  const manual=await run(t,at(10,15),{templateId:'timeline',days:7});
  assert.equal(t.nextRunAt,next);
  assert.equal(t.lastDeltaAt,from);
  assert.equal(t.days,'all');
  assert.equal(t.deltaTemplateId,'positions');
  db.documents.push(news('r3',third,at(11),'a',at(1)),news('later',first,at(11,9)));
  const delta=await daily(t,at(11,10));
  assert.deepEqual(delta.documentIds,['r2','r3']);
  assert.equal(delta.kind,'delta');
  assert.equal(delta.templateId,'positions');
  assert.equal(delta.comparisons.find(c=>c.docId==='r2').previousReportId,manual.id);
  assert.equal(delta.comparisons.find(c=>c.docId==='r2').type,'known');
  assert.equal(delta.comparisons.find(c=>c.docId==='r3').type,'new');
  assert.equal(t.lastDeltaAt,next);
  await w.tick(at(11,11));
  assert.equal(db.reports.length,3);
  await w.updateBriefing({id:t.id,deltaTemplateId:'digest'},at(11,12));
  const repeated=await daily(t,at(12));
  assert.equal(repeated.templateId,'digest');
  assert.equal(delta.templateId,'positions');
  assert.deepEqual(repeated.documentIds,['later']);
  assert.ok(repeated.citations.length);
  assert.equal(repeated.comparisons[0].type,'known');
  assert.equal(repeated.comparisons[0].firstSeen,'2026-12-10');
});

test('replay is frozen to past evidence and facts, produces V2 and cannot advance tracking or update live memory',async()=>{
  const {db,create,run,daily}=fixture();
  const t=await create({schedule});
  const story=news('r2',second,at(10,17));
  db.documents.push(story);
  const original=await daily(t,at(11));
  const before=structuredClone(original);
  story.paragraphs[0].text='Future correction';
  db.documents.push(news('r3',second,at(11,9)));
  await daily(t,at(12));
  const memory=structuredClone(db.briefingFacts);
  const replay=await run(t,at(12,10),{kind:'delta',editionId:original.id,templateId:'verification'});
  assert.equal(replay.date,original.date);
  assert.equal(replay.templateId,'verification');
  assert.equal(replay.dayVersion,2);
  assert.equal(replay.snapshotId,original.snapshotId);
  assert.deepEqual(replay.documentIds,['r2']);
  assert.equal(replay.citations[0].text,second);
  assert.equal(replay.comparisons[0].type,'new');
  assert.deepEqual(original,before);
  assert.deepEqual(db.briefingFacts,memory);
  assert.equal(t.lastDeltaAt,at(12).toISOString());
  assert.equal(t.nextRunAt,at(13).toISOString());
  const full=await run(t,at(12,11));
  assert.equal(full.editionNumber,2,'daily editions have a separate version counter');
});

test('an old built-in delta replays in English on the same evidence without modifying its archived prompt',async()=>{
  const {db,create,run,daily}=fixture();
  const task=await create({schedule});
  db.documents.push(news('r2',second,at(10,17)));
  const original=await daily(task,at(11));
  original.prompt='按原文生成每日动态。';
  original.templateSnapshot.prompt=original.prompt;
  original.language='中文';
  const before=structuredClone(original);
  const replay=await run(task,at(12),{kind:'delta',editionId:original.id,templateId:original.templateId});
  assert.equal(replay.snapshotId,original.snapshotId);
  assert.deepEqual(replay.documentIds,original.documentIds);
  assert.equal(replay.language,'English');
  assert.doesNotMatch(replay.prompt+replay.instructions+replay.text,/\p{Script=Han}/u);
  assert.deepEqual(original,before);
});

test('converting, pausing, resuming and ending tracking preserve history and a fresh baseline skips the paused days',async()=>{
  const {db,create,w,finish,daily}=fixture();
  const t=await create();
  db.documents.push(news('r2',second,at(11)));
  const id=t.id;
  await w.updateBriefing({id,schedule},at(11,10));
  assert.equal((await finish(t)).documentCount,2);
  assert.equal(t.lastDeltaAt,at(11,10).toISOString());
  await w.trackBriefing({id,action:'pause'},at(11,12));
  await w.tick(at(13));
  assert.equal(db.reports.length,2);
  await w.trackBriefing({id,action:'resume'},at(14,13));
  assert.equal((await finish(t)).kind,'full');
  assert.equal(t.nextRunAt,at(15).toISOString());
  const empty=await daily(t,at(15));
  assert.equal(empty.emptyReason,'no_news');
  assert.equal(empty.text,'No relevant news was collected today.');
  assert.deepEqual(empty.citations,[]);
  assert.equal(empty.fromAt,at(14,13).toISOString());
  await w.trackBriefing({id,action:'end'},at(15,12));
  await w.tick(at(17));
  assert.equal(t.trackingStatus,'ended');
  assert.equal(db.reports.length,4);
});

test('focus changes rebuild only the selected task and no-match is distinct from no news',async()=>{
  const {db,w,create,model,finish,daily}=fixture();
  db.documents.push(news('r2',second,at(10,9)));
  const a=await create({focus:'气候',schedule});
  model.matches=[2];
  const b=await create({focus:'贸易'});
  const other=structuredClone(db.briefingFacts.tasks[b.id]);
  assert.deepEqual(db.reports.map(r=>r.documentIds),[['r2'],['r1']]);
  await w.updateBriefing({id:a.id,focus:'贸易政策'},at(10,12));
  const rebuilt=await finish(a);
  assert.equal(rebuilt.focus,'贸易政策');
  assert.equal(db.reports.at(-1).focus,'气候');
  assert.equal(db.briefingFacts.tasks[a.id].editions.length,1);
  assert.equal(db.briefingFacts.projects.a.length,2);
  assert.deepEqual(db.briefingFacts.tasks[b.id],other);
  model.matches=[];
  db.documents.push(news('r3',third,at(10,18)));
  const empty=await daily(a,at(11));
  assert.equal(empty.emptyReason,'no_match');
  assert.equal(empty.storyCoverage.total,1);
  assert.equal(empty.documentCount,0);
});

test('collection and model failures never advance the cursor and retry is bounded by the original cutoff',async()=>{
  const {w,db,create,model,daily,finish}=fixture();
  const t=await create({schedule});
  const from=t.lastDeltaAt;
  const project=db.smartSubscriptions[0];
  project.status='failed';
  project.lastRunAt=at(10,18).toISOString();
  await daily(t,at(11),'failed');
  assert.match(t.error,/采集失败/);
  assert.equal(t.lastDeltaAt,from);
  project.status='completed';
  db.documents.push(news('r2',second,at(10,17)));
  model.failure='model unavailable';
  await daily(t,at(11,9),'failed');
  assert.match(t.error,/model unavailable/);
  assert.equal(t.lastDeltaAt,from);
  assert.equal(db.reports.length,1);
  delete model.failure;
  db.documents.push(news('r3',third,at(11,9)));
  await w.runBriefing(t.id,{now:at(11,10),retry:true});
  assert.deepEqual((await finish(t)).documentIds,['r2']);
  assert.deepEqual((await daily(t,at(12))).documentIds,['r3']);
});

test('a downloaded child and overlapping projects only count an arrival once',()=>{
  const doc={collectedAt:at(12).toISOString(),parentCollectedAt:at(2).toISOString(),
    smartMatches:{a:{createdAt:at(10).toISOString(),firstCollectedAt:at(2).toISOString()},b:{createdAt:at(9).toISOString()}}};
  assert.equal(arrivalTime(doc,[]),+at(2));
  assert.equal(arrivalTime(doc,['a','b']),+at(2));
  assert.equal(arrivalTime(doc,['b']),+at(9));
});

test('failed baseline retries after 15 minutes, no-news needs no model and changing the clock cannot duplicate a day',async()=>{
  const {db,w,model,finish,daily}=fixture();
  model.failure='service unavailable';
  const {id}=await w.createBriefing({name:'Clock',schedule,templateId:'summary',days:'all',timeZone:'UTC'},at(10,10));
  const t=db.briefingTasks[0];
  await finish(t,'failed');
  assert.ok(!t.lastDeltaAt);
  delete model.failure;
  await w.tick(new Date(+at(10,10)+14*60000));
  assert.equal(db.reports.length,0);
  await w.tick(new Date(+at(10,10)+15*60000));
  assert.equal((await finish(t)).kind,'full');
  w.profiles=[];
  assert.equal((await daily(t,at(11))).emptyReason,'no_news');
  await w.updateBriefing({id,schedule:{...schedule,time:'18:00'}},at(11,9));
  assert.equal(t.nextRunAt,at(12,18).toISOString());
  db.documents.push(news('r2',second,at(11,10)));
  await daily(t,at(12,18),'failed');
  assert.match(t.error,/模型连接/);
  assert.equal(t.lastDeltaAt,at(11).toISOString());
});

test('simultaneous scheduler calls select a single job and a failed model draft never pins a fresh full edition',async()=>{
  const {db,create,w,model,finish,run}=fixture();
  const t=await create({schedule});
  db.documents.push(news('r2',second,at(10,12)));
  model.failure='unavailable';
  await w.runBriefing(t.id,{now:at(10,14),freshWrite:true});
  await finish(t,'failed');
  delete model.failure;
  db.documents.push(news('r3',third,at(10,15)));
  const fresh=await run(t,at(10,16));
  assert.deepEqual(fresh.documentIds,['r1','r2','r3']);
  await Promise.all([w.tick(at(11)),w.tick(at(11))]);
  const r=await finish(t);
  assert.deepEqual(r.documentIds,['r2','r3']);
  assert.equal(db.reports.filter(x=>x.kind==='delta').length,1);
});

test('a pending download is a failure, not a successful empty edition',async()=>{
  const {db,create,daily}=fixture();
  const t=await create({schedule});
  db.documents.push({...news('r2',second,at(10,12)),pendingFullText:true,fullTextError:'blocked',fullTextRetryAt:'2099-01-01T00:00:00Z'});
  await daily(t,at(11),'failed');
  assert.match(t.error,/正文/);
  assert.equal(t.lastDeltaAt,at(10,10).toISOString());
  assert.equal(db.reports.length,1);
});
