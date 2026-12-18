import test from 'node:test';
import assert from 'node:assert/strict';
import { Workflow } from '../workflow.mjs';
import { presets } from '../briefing-presets.mjs';

const now=new Date('2026-12-17T00:00:00Z'),timeZone='Asia/Shanghai';
const input={name:'测试',timeZone,templateId:'summary',projectIds:['a','b']};
function story(id,publishedAt,project='a'){
  return {id,title:id,kind:'web',sourceName:'Desk',collectedAt:publishedAt,publishedAt,version:'1',
    smartMatches:{[project]:{}},paragraphs:[{id:'p1',text:'The government announced a new policy today.'}]};
}
function fixture(documents){
  const db={preferences:{completed:true,reportLanguage:'中文'},smartSubscriptions:[{id:'a',name:'A'},{id:'b',name:'B'}],
    templates:presets.map(t=>({...t,builtIn:true})),documents,reports:[],briefingTasks:[]};
  const flow=new Workflow({db,persist:async()=>{}});
  flow.profiles=[{id:'test',model:'test',isDefault:true}];
  flow.withModelActivity=async(role,{stage})=>stage==='正在核对简报引用'?'{"edits":[]}':'The government announced a new policy. [1]';
  return {flow,db};
}
async function completed(job){
  const report=await job.promise;
  assert.equal(job.status,'completed',job.error);
  return report;
}

test('all history honors selected projects and the local date of a missed edition, including on retry',async()=>{
  const {flow,db}=fixture([
    story('past','2010-01-01T04:00:00Z'),
    {...story('undated','2019-06-01T00:00:00Z','b'),publishedAt:null},
    story('evening','2026-12-17T15:59:59Z','b'),
    story('midnight','2026-12-17T16:00:00Z'),story('other','2026-12-10T00:00:00Z','c'),
    {...story('deleted','2026-12-10T00:00:00Z'),deletedAt:now.toISOString()}
  ]);
  const late=new Date('2026-12-18T00:00:00Z'),model=flow.withModelActivity;
  flow.withModelActivity=async()=>{throw new Error('interrupted');};
  const {id}=await flow.createBriefing({...input,days:'all',schedule:{frequency:'daily',time:'00:30'}},
    new Date('2026-12-17T15:59:59.500Z'));
  assert.equal(db.briefingTasks[0].days,'all');
  const first=[...flow.jobs.values()][0];
  await first.promise;
  assert.equal(first.status,'failed');
  assert.equal(db.briefingTasks[0].lastCoverage.total,3);
  flow.withModelActivity=model;
  await flow.tick(late);
  const retry=[...flow.jobs.values()].at(-1);
  assert.equal(retry.taskId,id);
  assert.notEqual(retry.id,first.id);
  const report=await completed(retry);
  assert.equal(report.kind,'full');
  assert.equal(db.briefingTasks[0].baselineId,report.id);
  assert.equal(report.date,'2026-12-17');
  assert.equal(report.rangeStart,null);
  assert.match(report.coverage,/All stories through 2026-12-17/);
  assert.deepEqual(report.documentIds.sort(),['evening','past','undated']);
});

test('editing a rolling window to all history starts a distinct progress baseline',async()=>{
  const {flow,db}=fixture([story('recent','2026-12-17T00:00:00Z')]);
  const {id}=await flow.createBriefing({...input,templateId:'developments'},now);
  const previous=await completed([...flow.jobs.values()][0]);
  assert.equal(previous.rangeStart,'2026-12-11');
  await flow.updateBriefing({id,timeZone,days:'all'},now);
  await flow.updateBriefing({id,timeZone,name:'更名'},now);
  assert.equal(db.briefingTasks[0].days,'all');
  const all=await completed(await flow.runBriefing(id,{now}));
  assert.equal(all.previousEditionId,null);
  assert.equal(all.unchanged,false);
  const next=await completed(await flow.runBriefing(id,{now:new Date('2026-12-18T00:00:00Z')}));
  assert.equal(next.previousEditionId,all.id);
  assert.equal(next.unchanged,true);
});

test('removing the baseline leaves progress editions readable and rebuilds the baseline on the next run',async()=>{
  const {flow,db}=fixture([story('recent','2026-12-17T00:00:00Z')]);
  const {id}=await flow.createBriefing({...input,templateId:'developments'},now);
  const first=await completed([...flow.jobs.values()][0]);
  const followup=await completed(await flow.runBriefing(id,{now}));
  assert.equal(followup.unchanged,true);
  await flow.deleteEdition({id,editionId:first.id});
  assert.equal(db.reports[0].previousEditionId,null);
  assert.equal(db.reports[0].text,followup.text);
  const next=await completed(await flow.runBriefing(id,{now}));
  assert.equal(next.unchanged,false);
  assert.equal(next.editionNumber,3);
});

test('a matching story set only reuses a cached edition within the same window',async()=>{
  const {flow,db}=fixture([story('recent','2026-12-17T00:00:00Z')]);
  db.preferences.reportLanguage='English';
  const {id}=await flow.createBriefing({...input,days:'all'},now);
  const all=await completed([...flow.jobs.values()][0]);
  assert.match(all.coverage,/All stories through 2026-12-17/);
  const repeat=await completed(await flow.runBriefing(id,{now}));
  assert.equal(repeat.reusedEditionId,all.id);
  await flow.updateBriefing({id,timeZone,days:'14'},now);
  const fortnight=await completed(await flow.runBriefing(id,{now}));
  assert.equal(fortnight.rangeStart,'2026-12-04');
  assert.equal(fortnight.reusedEditionId,undefined);
});

test('a manual update writes a new single-chunk report despite both published caches',async()=>{
  const {flow,db}=fixture([story('recent','2026-12-17T00:00:00Z')]);
  const {id}=await flow.createBriefing({...input,days:'all'},now);
  const first=await completed([...flow.jobs.values()][0]);
  assert.ok(Object.values(db.reportNoteCache).some(note=>note===first.text));
  const original=structuredClone(first);
  let writes=0;
  flow.withModelActivity=async(role,{stage})=>{
    if(stage==='正在核对简报引用')return '{"edits":[]}';
    writes++;
    return 'Officials announced a new policy. [1]';
  };
  const run=flow.runBriefing.bind(flow);
  flow.runBriefing=(id,options)=>run(id,{...options,now});
  const result=await flow.handle('/api/briefings/run',{id});
  const second=await completed(flow.jobs.get(result.id));
  assert.equal(writes,1);
  assert.equal(second.generationKey,first.generationKey);
  assert.equal(second.reusedEditionId,undefined);
  assert.notEqual(second.text,first.text);
  assert.equal(second.citations[0].docId,'recent');
  assert.deepEqual(db.reports.map(r=>r.id),[second.id,first.id]);
  assert.deepEqual(first,original);
});

test('all history does not relax validation for pinned stories or unsupported ranges',()=>{
  const {flow}=fixture([]);
  const pinned={...input,days:7,documentIds:['pinned']};
  assert.throws(()=>flow.briefingSettings({timeZone,days:'all'},now,pinned),/不能修改已选报道/);
  for(const days of [0,'0',null,'ALL',365])assert.throws(()=>flow.briefingSettings({...input,days},now),/请选择材料范围/);
});
