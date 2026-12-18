import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createApp } from '../server.mjs';
import { clockAt, Workflow } from '../workflow.mjs';
import { prepareKnowledge } from '../knowledge.mjs';
import { inlineWithCitations } from '../public/citations.js';

async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'news-desk-v2-'));t.after(()=>rm(dir,{recursive:true,force:true}));const requests=[];
 const model=http.createServer(async(req,res)=>{let raw='';for await(const b of req)raw+=b;const body=raw?JSON.parse(raw):{};requests.push(body);res.setHeader('Content-Type','application/json');if(req.url.endsWith('/models'))return res.end(JSON.stringify({data:[{id:'fixture-model'}]}));const last=body.messages.at(-1)?.content||'';const number=last.match(/\[(\d+)\]/)?.[1]||'1';const plan=body.messages[0].content.includes('检索计划');res.end(JSON.stringify({choices:[{message:{content:body.messages[0].content.includes('news citation verifier')?'{"edits":[]}':plan?'{"keywords":"","from":"","to":""}':body.messages[0].content.includes('You are a news editor')?`## Findings\n\nThe policy changed. [${number}]`:`## 验证结果\n\n材料记录了政策变化。[${number}]`}}]}));});
 model.listen(0,'127.0.0.1');await once(model,'listening');t.after(()=>model.close());
 const app=await createApp({dir,autoSync:false});app.server.listen(0,'127.0.0.1');await once(app.server,'listening');t.after(()=>app.server.close());
 // Existing scheduler API callers opt in to the daily clock.
 await app.workflow.handle('/api/templates/schedule',{id:'default',enabled:true,time:'08:00',timeZone:'Asia/Shanghai',language:'English'});
 const base=`http://127.0.0.1:${app.server.address().port}`,modelURL=`http://127.0.0.1:${model.address().port}/v1`;
 async function post(path,body){const r=await fetch(base+'/api/'+path,{method:'POST',body:JSON.stringify(body)});const data=await r.json();assert.equal(r.status,200,JSON.stringify(data));return data;}
 const source=await app.desk.addSource({type:'file',name:'验证材料'});
 const a=await app.desk.addDocument({sourceId:source.id,title:'政策变化',text:'政策于本日发布。\n\n政策的实施日期尚未明确。\n\n采访对象要求继续核实。\n\n最后一段保留完整翻译依据。',originalName:'policy.txt',publishedAt:'2026-11-05T02:00:00Z'});
 const b=await app.desk.addDocument({sourceId:source.id,title:'另一篇材料',text:'另一篇新闻的事实不能混入指定新闻的回答。',originalName:'other.txt',publishedAt:'2026-11-05T02:00:00Z'});
 await post('profiles/save',{name:'阅读模型',baseURL:modelURL,model:'fixture-model',apiKey:'fixture-secret',isDefault:true});
 return {...app,dir,base,requests,post,modelURL,a,b};
}

async function latestEdition(workflow,id,kind='full'){
 const job=[...workflow.jobs.values()].findLast(j=>j.kind==='report'&&j.taskId===id);
 assert.ok(job,'Expected an automatic briefing job');
 const report=await job.promise;
 assert.equal(job.status,'completed',job.error);
 assert.equal(report.kind,kind);
 assert.equal(report.taskId,id);
 return report;
}

test('live summary follows the downloaded article without persisting an in-progress state',async t=>{
 const {workflow,desk,base,a,b}=await fixture(t);
 a.fullTextId=b.id;b.readerOnly=true;b.parentId=a.id;
 a.summaryState='ready';a.shortSummary={text:'Feed excerpt'};
 a.publishedAt='';
 const state=async(token='')=>(await fetch(base+'/api/state?since='+encodeURIComponent(token))).json();
 const before=await state();
 assert.equal(before.documents.find(d=>d.id===a.id).summaryState,'queued');
 assert.equal(before.documents.find(d=>d.id===a.id).publishedAt,b.publishedAt);
 assert.equal(before.documents.find(d=>d.id===a.id).summaryPreview,undefined);
 let release;
 const gate=new Promise(resolve=>{release=resolve;});
 const withActivity=workflow.withModelActivity.bind(workflow);
 workflow.withModelActivity=(role,details,run)=>withActivity(role,details,async()=>{await gate;return run();});
 const generating=workflow.summarizeNext();
 try{
  const working=await state(before.stateToken);
  assert.equal(working.modelActivities[0].documentId,b.id);
  assert.equal(working.documents.find(d=>d.id===a.id).summaryState,'running');
  assert.equal(b.summaryState,'queued');
 }finally{release();await generating;}
 const ready=await state();
 assert.ok(b.shortSummary.text);
 assert.equal(ready.documents.find(d=>d.id===a.id).summaryState,'ready');
 assert.equal(ready.documents.find(d=>d.id===a.id).summaryPreview,'验证结果 材料记录了政策变化。');
 assert.equal(ready.documents.find(d=>d.id===b.id).summaryPreview,undefined);
 assert.match(b.shortSummary.text,/\[1\]/);
 assert.equal(ready.modelActivities.length,0);
 assert.ok(ready.documents.every(d=>!d.shortSummary));
 delete b.shortSummary;
 const status=()=>desk.state().documents.find(d=>d.id===a.id).summaryState;
 const preview=()=>desk.state().documents.find(d=>d.id===a.id).summaryPreview;
 assert.equal(status(),'missing');
 assert.equal(preview(),undefined);
 b.smartMatches={project:{summary:'Existing review',llmModel:'test',documentId:b.id}};
 assert.equal(status(),'ready');
 assert.equal(preview(),'Existing review');
 b.smartMatches.project.documentId=a.id;
 assert.equal(status(),'snippet');
 b.analyses={saved:{mode:'summary',docId:b.id,version:b.version,text:'Stored summary'}};
 assert.equal(status(),'ready');
 assert.equal(preview(),'Stored summary');
 b.analyses.saved.version='old';delete b.smartMatches;b.summaryState='failed';
 assert.equal(status(),'failed');
 assert.equal(preview(),undefined);
});
test('summary batch progress survives polling gaps, excludes existing reviews and resets on drain',async t=>{
 const {workflow,base,a,b,desk}=await fixture(t);
 const state=async()=>(await fetch(base+'/api/state')).json();
 const reviewed=await desk.addDocument({sourceId:a.sourceId,title:'Already reviewed',text:'Review',originalName:'review.txt'});
 reviewed.smartMatches={A:{llmModel:'fixture-model',summary:'Saved review'}};
 await workflow.summarizeNext();
 assert.equal(reviewed.summaryState,'ready');
 assert.deepEqual((await state()).summaryProcessed,[]);
 await workflow.summarizeNext();
 const [finished,pending]=a.summaryState==='ready'?[a,b]:[b,a];
 assert.equal(finished.summaryState,'ready');
 assert.equal(pending.summaryState,'queued');
 assert.deepEqual((await state()).summaryProcessed,[finished.id]);
 assert.deepEqual((await state()).summaryProcessed,[finished.id]);
 await workflow.summarizeNext();
 assert.equal(pending.summaryState,'ready');
 assert.deepEqual((await state()).summaryProcessed,[]);
});
test('inbox retry repairs missing summaries once per visible story and respects project membership',async t=>{
 const {post,workflow,desk,a,b}=await fixture(t);
 desk.db.smartSubscriptions=[{id:'A',name:'A'},{id:'B',name:'B'}];
 a.smartMatches={A:{}};a.summaryState='ready'; // A previous review disappeared.
 b.smartMatches={A:{}};b.kind='rss';b.shortSummary={text:'Feed excerpt'};
 const add=(title,extra={})=>desk.addDocument({sourceId:a.sourceId,title,text:title,identity:title,smartMatches:{A:{}},...extra});
 const child=await add('Full article',{kind:'web',readerOnly:true,parentId:b.id});
 child.summaryState='failed';b.fullTextId=child.id;
 const ready=await add('Done');ready.summaryState='ready';ready.shortSummary={text:'Keep me'};
 const outside=await add('Different project',{smartMatches:{B:{}}});outside.summaryState='failed';
 const old=await add('Obsolete');old.supersededBy=a.id;
 await prepareKnowledge(desk);
 const retry=()=>post('documents/retry-incomplete',{projectId:'A',ids:[a.id,a.id,b.id,ready.id,outside.id,old.id]});
 const calls=[],activity=workflow.withModelActivity.bind(workflow);
 let release;
 const gate=new Promise(resolve=>{release=resolve;});
 workflow.withModelActivity=(role,details,run)=>activity(role,details,async()=>{
  calls.push(details.documentId);await gate;return run();
 });
 try{
  assert.equal((await retry()).queued,2);
  await t.waitFor(()=>assert.equal(calls.length,1));
  assert.equal((await retry()).queued,0);
  assert.equal(calls.length,1);
 }finally{release();}
 await t.waitFor(()=>assert.ok(a.shortSummary&&child.shortSummary&&!workflow.summaryActive));
 assert.deepEqual(calls.sort(),[a.id,child.id].sort());
 assert.equal(b.shortSummary.text,'Feed excerpt');
 assert.equal(ready.shortSummary.text,'Keep me');
 assert.equal(outside.summaryState,'failed');
 assert.ok(!old.shortSummary);
 assert.equal((await retry()).queued,0);
});
test('inbox retry can be requested again after a model failure and clears the previous error',async t=>{
 const {post,workflow,desk,a,b}=await fixture(t);
 a.summaryState='failed';b.summaryState='ready';b.shortSummary={text:'Done'};
 await prepareKnowledge(desk);
 const retry=()=>post('documents/retry-incomplete',{ids:[a.id,b.id]});
 const activity=workflow.withModelActivity;
 workflow.withModelActivity=async()=>{throw new Error('Model unavailable');};
 assert.equal((await retry()).queued,1);
 await t.waitFor(()=>assert.ok(a.summaryState==='failed'&&a.summaryError==='Model unavailable'&&!workflow.summaryActive));
 workflow.withModelActivity=activity;
 assert.equal((await retry()).queued,1);
 await t.waitFor(()=>assert.ok(a.shortSummary&&!workflow.summaryActive));
 assert.equal(a.summaryState,'ready');
 assert.ok(!a.summaryError);
 assert.equal(b.shortSummary.text,'Done');
});
test('inbox retry needs a model for missing summaries but can rebuild a selected index locally',async t=>{
 const {base,post,workflow,desk,a,b}=await fixture(t);
 workflow.profiles=[];
 a.summaryState='failed';b.summaryState='ready';b.shortSummary={text:'Done'};
 await prepareKnowledge(desk);
 const response=await fetch(base+'/api/documents/retry-incomplete',{method:'POST',body:JSON.stringify({ids:[a.id]})});
 assert.equal(response.status,400);
 assert.equal(a.summaryState,'failed');
 delete a.knowledge;delete b.knowledge;
 const {queued}=await post('documents/retry-incomplete',{ids:[b.id]});
 assert.equal(queued,1);
 await t.waitFor(()=>assert.ok(b.knowledge?.key));
 await desk.queue;
 assert.equal(b.shortSummary.text,'Done');
 assert.ok(!a.knowledge);
});
test('one LLM slot survives restart and legacy model references use the active connection',async t=>{
 const f=await fixture(t);await f.post('preferences',{completed:true,interests:['人工智能','人工智能'],interestText:'关注芯片政策',summaryTime:'09:30',timeZone:'Asia/Shanghai'});
 await assert.rejects(f.workflow.saveProfile({name:'翻译模型',baseURL:f.modelURL,model:'translation-fixture'}),/编辑现有连接/);
 const state=await(await fetch(f.base+'/api/state')).json();assert.equal(state.profiles.length,1);assert.equal(state.profiles.filter(p=>p.isDefault).length,1);assert.equal(JSON.stringify(state).includes('fixture-secret'),false);assert.deepEqual(state.preferences.interests,['人工智能']);
 await f.post('profiles/save',{...state.profiles[0],name:'已重命名',apiKey:''});assert.equal(f.workflow.resolve(state.profiles[0].id).apiKey,'fixture-secret');
 f.workflow.profiles.unshift({...f.workflow.resolve(),id:'old-llm',model:'retired',isDefault:false});await f.workflow.persistProfiles();
 const reopened=await new Workflow(f.desk).init();assert.equal(reopened.publicProfiles().length,1);assert.equal(reopened.resolve('old-llm').id,state.profiles[0].id);assert.equal(reopened.resolve(state.profiles[0].id).apiKey,'fixture-secret');
 assert.equal((await readFile(join(f.dir,'desk.json'),'utf8')).includes('fixture-secret'),false);
});
test('daily report templates preserve citations and scheduled checks do not duplicate reports',async t=>{
 const f=await fixture(t);await f.post('preferences',{completed:true,summaryTime:'08:00'});
 const first=await f.post('reports/generate',{date:'2026-11-05',templateId:'default'});await f.workflow.jobs.get(first.id).promise;const report=f.desk.db.reports[0];assert.equal(report.documentCount,2);assert.ok([f.a.id,f.b.id].includes(report.citations[0].docId));assert.ok(report.citations[0].paragraphId);assert.ok(report.prompt);
 await f.workflow.tick(new Date('2026-11-05T09:00:00Z'));assert.equal(f.desk.db.reports.length,1);
 const custom=await f.post('templates/save',{name:'极简版',prompt:'按五条事实整理，保留来源。'});const second=await f.post('reports/generate',{date:'2026-11-05',templateId:custom.id});await f.workflow.jobs.get(second.id).promise;assert.equal(f.desk.db.reports.length,2);assert.equal(f.desk.db.reports[0].prompt,custom.prompt);
 const once=f.desk.db.reports.length;await f.workflow.tick(new Date('2026-11-05T10:00:00Z'));assert.equal(f.desk.db.reports.length,once);
});
test('non-English drafts get a single rewrite with identical source references before verification',async t=>{
 const f=await fixture(t);
 const stages=[];
 const input={date:'2026-11-05',templateId:'summary',freshWrite:true};
 f.workflow.withModelActivity=async(_role,{stage})=>{
  stages.push(stage);
  return stages.length===1?'## 核心摘要\n\n政策已发布。[1]':'## Summary\n\nThe policy was announced. [1]';
 };
 const report=await (await f.workflow.generateReport(input)).promise;
 assert.equal(stages.length,2);
 assert.equal(report.language,'English');
 assert.doesNotMatch(report.prompt+report.instructions+report.text,/\p{Script=Han}/u);
 assert.equal(report.citations.length,1);
 assert.match(report.citations[0].text,/\p{Script=Han}/u);
 for(const invalid of ['仍为中文。[1]','The policy was announced. [2]']){
  let calls=0;
  f.workflow.withModelActivity=async()=>++calls===1?'政策已发布。[1]':invalid;
  const job=await f.workflow.generateReport(input);
  await job.promise;
  assert.equal(calls,2);
  assert.equal(job.status,'failed');
  assert.match(job.error,/English briefing/);
  assert.deepEqual(f.desk.db.reports,[report]);
 }
});
test('standard brief requests project updates using current project names and respects the project filter',async t=>{
 const f=await fixture(t);
 f.desk.db.smartSubscriptions=[{id:'energy',name:'Energy desk'},{id:'policy',name:'Policy desk'}];
 f.a.smartMatches={energy:{subscriptionName:'Old project name'},policy:{subscriptionName:'Policy desk'}};
 f.b.smartMatches={policy:{subscriptionName:'Policy desk'}};
 const all=await f.workflow.generateReport({date:'2026-11-05',templateId:'default'});await all.promise;
 const allPrompt=f.requests.at(-1).messages.at(-1).content;
 assert.match(allPrompt,/separate level-two heading for each project/);
 assert.match(allPrompt,/Projects: Energy desk \/ Policy desk/);
 const scoped=await f.workflow.generateReport({date:'2026-11-05',templateId:'default',projectId:'energy'});await scoped.promise;
 const scopedPrompt=f.requests.at(-1).messages.at(-1).content;
 assert.match(scopedPrompt,/Projects: Energy desk\n/);
 assert.doesNotMatch(scopedPrompt,/Policy desk|Old project name/);
});
test('full translation processes every paragraph, caches per mode/language/model and scope stays isolated',async t=>{
 const f=await fixture(t);const id=f.workflow.publicProfiles()[0].id;const generated=await f.post('analysis/generate',{documentId:f.a.id,mode:'translation',language:'English',profileId:id});await f.workflow.jobs.get(generated.id).promise;
 const calls=f.requests.filter(r=>r.messages?.at(-1).content.includes('逐段完整翻译'));assert.equal(calls.length,4);assert.ok(calls.some(r=>r.messages.at(-1).content.includes('最后一段')));
 const cached=await f.post('analysis/generate',{documentId:f.a.id,mode:'translation',language:'English',profileId:id});assert.equal(cached.cached,true);
 const research=await f.post('research',{query:'总结这篇材料',profileId:id,filters:{documentIds:[f.a.id]}});assert.ok(research.citations.every(c=>c.docId===f.a.id));const prompt=f.requests.at(-1).messages.at(-1).content;assert.equal(prompt.includes('另一篇新闻'),false);
 const search=await f.post('search',{query:'',filters:{documentIds:[f.b.id]}});assert.ok(search.results.every(c=>c.docId===f.b.id));
});
test('scheduling handles timezone and missing model without inventing a report',async t=>{
 const f=await fixture(t);assert.deepEqual(clockAt(new Date('2026-11-04T23:30:00Z'),'Asia/Shanghai'),{date:'2026-11-05',time:'07:30'});
 await f.post('preferences',{completed:true,summaryTime:'08:00'});await f.workflow.tick(new Date('2026-11-04T23:30:00Z'));assert.equal(f.desk.db.reports.length,0);
 f.workflow.profiles=[];await f.workflow.tick(new Date('2026-11-05T01:00:00Z'));assert.equal(f.desk.db.scheduler.status,'waiting');assert.equal(f.desk.db.reports.length,0);
});
test('scheduled report runs once at the configured time and is retained for that day',async t=>{
 const f=await fixture(t);await f.post('preferences',{completed:true,summaryTime:'08:00'});
 await f.workflow.tick(new Date('2026-11-05T01:00:00Z'));
 const job=[...f.workflow.jobs.values()].find(j=>j.kind==='report');assert.ok(job);await job.promise;
 assert.equal(f.desk.db.reports.length,1);assert.equal(f.desk.db.reports[0].scheduled,true);assert.equal(f.desk.db.scheduler.status,'completed');
 await f.workflow.tick(new Date('2026-11-05T02:00:00Z'));assert.equal(f.desk.db.reports.length,1);
});
test('citation display is optional while active references show the exact excerpt and escape untrusted markup',()=>{
 const citations=[{number:1,docId:'doc',paragraphId:'p2',title:'原文 <script>',sourceName:'来源',text:'这是实际选段 <img onerror=evil()>',page:2}];
 const shown=inlineWithCitations('这一句有依据。[1]',citations,true);assert.match(shown,/evidence-mark/);assert.match(shown,/data-paragraph="p2"/);assert.match(shown,/实际选段 &lt;img/);assert.equal(shown.includes('<script>'),false);
 const hidden=inlineWithCitations('这一句有依据。[1]',citations,false);assert.equal(hidden,'这一句有依据。');assert.equal(citations[0].paragraphId,'p2');
});
test('failed multi-batch reports resume completed batches and clear stale scheduler errors only after success',async t=>{
 const f=await fixture(t);let calls=0,fail=true;
 const stages=[];
 const controlled=http.createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;calls++;stages.push([...f.workflow.modelActivities.values()][0].stage);res.setHeader('Content-Type','application/json');if(calls===2&&fail){res.writeHead(503);return res.end(JSON.stringify({error:{message:'temporary fixture failure'}}));}const body=JSON.parse(raw),number=body.messages.at(-1).content.match(/\[(\d+)\]/)?.[1]||'1';res.end(JSON.stringify({choices:[{message:{content:`A fact. [${number}]`},finish_reason:'stop'}]}));});controlled.listen(0,'127.0.0.1');await once(controlled,'listening');t.after(()=>controlled.close());
 for(let i=0;i<15;i++)await f.desk.addDocument({sourceId:f.a.sourceId,title:'更多测试材料 '+i,text:'这条材料用于构造第二批证据。',originalName:'extra-'+i+'.txt',publishedAt:'2026-11-05T02:00:00Z'});
 await f.post('profiles/save',{id:f.workflow.resolve().id,name:'分批验证模型',baseURL:`http://127.0.0.1:${controlled.address().port}/v1`,model:'fixture',isDefault:true});
 const now=new Date('2026-11-05T01:00:00Z');const first=await f.workflow.generateReport({date:'2026-11-05'},{now});await first.promise;assert.equal(first.status,'failed');assert.equal(f.desk.db.reportDrafts[0].notes.length,1);assert.equal(f.desk.state().reportDrafts,undefined);assert.equal(f.desk.db.reports.length,0);
 await f.desk.addDocument({sourceId:f.a.sourceId,title:'失败后新到的新闻',text:'新到的资料不能改变之前快照的引用编号。',originalName:'arrived-later.txt',publishedAt:'2026-11-05T02:00:00Z'});
 f.desk.db.scheduler={date:'2026-11-05',status:'failed',error:'old HTTP 405'};fail=false;const second=await f.workflow.generateReport({date:'2026-11-05'},{now});await second.promise;assert.equal(second.status,'completed');assert.match(stages[1],/^已整理 [1-9]\d* \/ 17 篇报道$/);assert.equal(stages[2],stages[1]);assert.equal(stages[3],'已整理 17 篇报道，正在汇总简报');assert.equal(calls,4,'2 calls before failure, 1 remaining batch, 1 merge; first batch not repeated');assert.equal(f.desk.db.reportDrafts.length,0);assert.equal(f.desk.db.reports.length,1);assert.equal(f.desk.db.reports[0].documentCount,17);assert.equal(f.desk.db.scheduler.error,'');assert.equal(f.desk.db.scheduler.status,'completed');
});
test('a story spanning multiple prompts counts once and only after its final passage',async t=>{
 const f=await fixture(t);
 const story=await f.desk.addDocument({sourceId:f.a.sourceId,title:'Extended coverage',text:Array.from({length:25},(_,i)=>'Original passage '+i+'.').join('\n\n'),originalName:'long.txt',publishedAt:'2026-11-07T01:00:00Z'});
 assert.equal(story.paragraphs.length,25);
 const stages=[],clocks=[];
 const call=f.workflow.withModelActivity.bind(f.workflow);
 f.workflow.withModelActivity=(role,details,run)=>{stages.push(details.stage);clocks.push({...Array.from(f.workflow.jobs.values()).at(-1).reportTiming});return call(role,details,run);};
 const job=await f.workflow.generateReport({date:'2026-11-07'});await job.promise;
 assert.equal(job.status,'completed');
 assert.equal(clocks[0].estimatedEnd,null);
 assert.ok(clocks.slice(1).every(c=>c.estimatedEnd>c.startedAt&&c.startedAt===clocks[0].startedAt));
 assert.deepEqual(stages,['已整理 0 / 1 篇报道','已整理 0 / 1 篇报道','已整理 0 / 1 篇报道','已整理 1 篇报道，正在汇总简报']);
});
test('successful merge groups are checkpointed and reused after a later merge fails',async t=>{
 const f=await fixture(t);let calls=0,fail=true;
 const controlled=http.createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;calls++;res.setHeader('Content-Type','application/json');if(calls===7&&fail){res.writeHead(503);return res.end(JSON.stringify({error:{message:'merge fixture failure'}}));}const body=JSON.parse(raw),number=body.messages.at(-1).content.match(/\[(\d+)\]/)?.[1]||'1';res.end(JSON.stringify({choices:[{message:{content:`Merged fact. [${number}]`},finish_reason:'stop'}]}));});controlled.listen(0,'127.0.0.1');await once(controlled,'listening');t.after(()=>controlled.close());
 for(let i=0;i<45;i++)await f.desk.addDocument({sourceId:f.a.sourceId,title:'合并验证 '+i,text:'这一段用于产生足够多的批次。',originalName:'merge-'+i+'.txt',publishedAt:'2026-11-05T02:00:00Z'});
 await f.post('profiles/save',{id:f.workflow.resolve().id,name:'合并验证模型',baseURL:`http://127.0.0.1:${controlled.address().port}/v1`,model:'fixture',isDefault:true});
 const first=await f.workflow.generateReport({date:'2026-11-05'});await first.promise;assert.equal(first.status,'failed');assert.equal(f.desk.db.reportDrafts[0].notes.length,5);assert.equal(Object.keys(f.desk.db.reportDrafts[0].merges).length,1);
 fail=false;const second=await f.workflow.generateReport({date:'2026-11-05'});await second.promise;assert.equal(second.status,'completed');assert.equal(calls,9,'5 map + 1 saved merge + 1 failed merge; retry only 2 pending merges');
});

test('template clocks survive restart and run independently of the current selection',async t=>{
 const f=await fixture(t);
 await f.post('preferences',{completed:true,timeZone:'UTC',summaryTime:'07:30'});
 const later=await f.post('templates/save',{name:'Evening',prompt:'Sum up the day.'});
 assert.equal(later.schedule.enabled,false);
 await f.post('templates/schedule',{id:later.id,enabled:true,time:'09:15',timeZone:'UTC',language:'Deutsch'});
 const flow=await new Workflow(f.desk).init();
 const run=async hour=>{
  await flow.tick(new Date('2026-11-05T'+hour+':00Z'));
  await Promise.all([...flow.jobs.values()].map(j=>j.promise));
 };
 await run('07:29');assert.equal(f.desk.db.reports.length,0);
 await run('07:30');assert.deepEqual(f.desk.db.reports.map(r=>r.templateId),['default']);
 await f.post('preferences',{reportLanguage:'中文'});
 await run('09:15');await run('09:16');
 assert.deepEqual(f.desk.db.reports.map(r=>r.templateId),[later.id,'default']);
 assert.deepEqual(f.desk.db.reports.map(r=>r.language),['English','English']);
 assert.match(f.desk.db.reports[0].instructions,/Output language: English/);
});

test('a server-default briefing continues a truncated section and keeps its citation', async t => {
  const f = await fixture(t);
  const requests = [];
  const model = http.createServer(async (req,res) => {
    let raw='';
    for await (const chunk of req) raw+=chunk;
    requests.push(JSON.parse(raw));
    const first=requests.length===1;
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({choices:[{message:{content:first?'Policy update: ':'the new rule was published. [1]'},finish_reason:first?'length':'stop'}]}));
  });
  model.listen(0,'127.0.0.1');await once(model,'listening');t.after(()=>model.close());
  const baseURL='http://127.0.0.1:'+model.address().port+'/v1';
  await f.workflow.saveProfile({...f.workflow.activeProfile(),baseURL,apiKey:'',maxTokens:null});
  const job=await f.workflow.generateReport({date:'2026-11-05',templateId:'default'});
  await job.promise;
  assert.equal(job.status,'completed',job.error);
  assert.equal(requests.length,2);
  assert.equal(requests[1].messages.at(-2).role,'assistant');
  assert.ok(requests.every(p=>!Object.hasOwn(p,'max_tokens')));
  assert.equal(f.desk.db.reports[0].citations.length,1);
});

test('a briefing keeps the selected archived version when the inbox has a newer edition',async t=>{
 const f=await fixture(t);
 f.a.supersededBy=f.b.id;
 const saved=await f.workflow.createBriefing({name:'Pinned original',timeZone:'UTC',documentIds:[f.a.id]});
 await Promise.all([...f.workflow.jobs.values()].map(j=>j.promise));
 const edition=f.desk.db.reports.find(r=>r.taskId===saved.id);
 assert.deepEqual(edition?.documentIds,[f.a.id]);
 assert.ok(edition.citations.length&&edition.citations.every(c=>c.docId===f.a.id));
 f.a.deletedAt=new Date().toISOString();
 const retry=await f.workflow.runBriefing(saved.id);await retry.promise;
 assert.equal(retry.status,'failed');
 assert.match(retry.error,/确认选材/);
 assert.equal(f.desk.db.reports.filter(r=>r.taskId===saved.id).length,1);
});

test('one-time tasks retain versions and weekday tasks run independently for the same template',async t=>{
 const f=await fixture(t),db=f.desk.db;
 await f.post('preferences',{completed:true});
 db.templates[0].schedule.enabled=false;
 const friday=new Date('2026-11-06T10:00:00Z');
 f.a.collectedAt=f.b.collectedAt='2026-11-05T04:00:00Z';
 const settings={name:'Policy watch',days:7,timeZone:'Europe/London'};
 const once=await f.workflow.createBriefing({...settings,documentIds:[f.a.id]},friday);
 await Promise.all([...f.workflow.jobs.values()].map(j=>j.promise));
 assert.equal(once.id,db.reports[0].taskId);
 assert.equal(db.reports[0].templateId,'summary');assert.match(db.reports[0].prompt,/## Summary/);
 assert.deepEqual(db.reports[0].documentIds,[f.a.id]);
 const previous=db.reports[0].id;
 assert.equal(db.reports[0].language,'English');
 const repeat=await f.workflow.createBriefing({...settings,schedule:{frequency:'weekdays',time:'08:30'}},friday);
 const scheduled=db.briefingTasks.find(t=>t.id===repeat.id);
 const baseline=await latestEdition(f.workflow,repeat.id);
 assert.deepEqual(baseline.documentIds.toSorted(),[f.a.id,f.b.id].sort());
 assert.equal(scheduled.baselineId,baseline.id);
 assert.equal(scheduled.templateId,'default');
 assert.equal(scheduled.nextRunAt,'2026-11-09T08:30:00.000Z');
 const updates=[];
 for(const [title,publishedAt] of [['Weekend update','2026-11-07T09:30:00Z'],['Delayed arrival',f.a.publishedAt]]){
   const d=await f.desk.addDocument({sourceId:f.a.sourceId,title,text:title,originalName:title+'.txt',publishedAt});
   d.collectedAt='2026-11-07T10:00:00Z';
   updates.push(d.id);
 }
 await f.workflow.tick(new Date('2026-11-08T09:00:00Z'));
 assert.equal(db.reports.length,2);
 scheduled.language='English'; // An existing task with a saved per-task language.
 await f.post('preferences',{reportLanguage:'中文'});
 await f.workflow.tick(new Date(scheduled.nextRunAt));
 const delta=await latestEdition(f.workflow,repeat.id,'delta');
 assert.deepEqual(delta.documentIds.toSorted(),updates.sort());
 assert.equal(delta.templateId,'digest');
 assert.equal(delta.fromAt,friday.toISOString());
 assert.equal(delta.cutoffAt,'2026-11-09T08:30:00.000Z');
 assert.equal(scheduled.nextRunAt,'2026-11-10T08:30:00.000Z');
 assert.equal(db.reports.filter(r=>r.taskId===repeat.id).length,2);
 const updated=await f.workflow.runBriefing(once.id,{now:friday});await updated.promise;
 const edition=db.reports.find(r=>r.id===updated.resultId);
 assert.equal(edition.language,'English');
 assert.equal(db.reports.find(r=>r.taskId===repeat.id).language,'English');
 assert.equal(db.reports.find(r=>r.id===previous).language,'English');
 assert.equal(edition.startedAt,updated.createdAt);
 assert.ok(Date.parse(edition.createdAt)>=Date.parse(edition.startedAt));
 assert.equal(db.reports.filter(r=>r.taskId===once.id).length,2);
 assert.ok(db.reports.some(r=>r.id===previous));
 assert.equal(db.briefingTasks.find(t=>t.id===once.id).nextRunAt,null);
});

test('existing daily schedule and editions migrate once without changing historical report IDs',async t=>{
 const f=await fixture(t);
 const j=await f.workflow.generateReport({date:'2026-11-05'});await j.promise;
 const edition=f.desk.db.reports[0];delete f.desk.db.briefingTasks;
 await new Workflow(f.desk).init();
 const task=f.desk.db.briefingTasks[0];
 assert.equal(task.id,edition.taskId);
 assert.equal(task.schedule.frequency,'daily');
 assert.equal(f.desk.db.templates[0].schedule.enabled,false);
 await new Workflow(f.desk).init();assert.equal(f.desk.db.briefingTasks.length,1);
 assert.equal(f.desk.db.reports[0].id,edition.id);
});

test('a briefing pins its stories during evidence review and only publishes verified original passages',async t=>{
 const f=await fixture(t);
 f.a.smartMatches={project:{documentId:f.a.id,summary:'Editorial lead from collection',
   evidence:[{paragraphId:'p2',quote:f.a.paragraphs[1].text}]}};
 let fail=true,reviewed=[];
 const service=http.createServer(async(req,res)=>{
   let raw='';for await(const bytes of req)raw+=bytes;
   const {messages}=JSON.parse(raw);
   res.setHeader('Content-Type','application/json');
   let answer;
   if(messages[0].content.includes('evidence editor')){
     if(fail){res.writeHead(503);return res.end(JSON.stringify({error:{message:'temporarily unavailable'}}));}
     reviewed=JSON.parse(messages[1].content).stories;
     answer='{"reread":[]}';
   }else if(messages[0].content.includes('Select original sentences')){
     const {sentences}=JSON.parse(messages[1].content);
     assert.equal(sentences[0][1],f.a.paragraphs[1].text);
     answer='{"selected":[["1.1"]]}';
   }else if(messages[0].content.includes('Each item is independent')){
     const {items}=JSON.parse(messages[1].content);
     assert.deepEqual(items[0].sourceSentences,[f.a.paragraphs[1].text]);
     answer='{"facts":[{"item":1,"text":"The implementation date is uncertain."}]}';
   }else{
     assert.ok(messages[1].content.includes('Editorial lead from collection'));
     assert.ok(!messages[1].content.includes(f.a.paragraphs[3].text));
     const n=messages[1].content.match(/\[(\d+)\] 政策的实施日期/)?.[1];
     assert.ok(n);
     answer='## Progress\n\nThe implementation date is uncertain. ['+n+']';
   }
   res.end(JSON.stringify({choices:[{message:{content:answer}}]}));
 });
 service.listen(0,'127.0.0.1');await once(service,'listening');t.after(()=>service.close());
 await f.workflow.saveProfile({...f.workflow.activeProfile(),baseURL:'http://127.0.0.1:'+service.address().port+'/v1',apiKey:''});
 // Use one project to keep the archived paragraph's assigned reference stable.
 f.desk.db.smartSubscriptions=[{id:'project',name:'Policy'}];
 const input={date:'2026-11-05',projectId:'project'};
 const first=await f.workflow.generateReport(input);await first.promise;
 assert.equal(first.status,'failed');assert.ok(f.desk.db.reportDrafts[0].preparingMaterials);
 f.b.smartMatches={project:{}};fail=false;
 const second=await f.workflow.generateReport(input),report=await second.promise;
 assert.equal(second.status,'completed',second.error);
 assert.equal(reviewed[0].summary,'Editorial lead from collection');
 assert.deepEqual(report.documentIds,[f.a.id]);
 assert.equal(report.citations[0].paragraphId,'p2');
 assert.equal(report.citations[0].text,f.a.paragraphs[1].text);
 assert.equal(f.desk.db.reportDrafts.length,0);
});

test('existing one-time briefings adopt the summary template while custom templates and published editions retain their identities', async t=>{
 const f=await fixture(t),db=f.desk.db;
 const custom=await f.workflow.handle('/api/templates/save',{name:'Research',prompt:'Compare sources'});
 db.briefingTasks.push({id:'once',templateId:'default',schedule:null},{id:'bespoke',templateId:custom.id,schedule:null});
 db.reports.push({id:'previous',taskId:'once',templateId:'default',templateName:'每日重点简报'});
 const workflow=await new Workflow(f.desk).init();
 const task=id=>db.briefingTasks.find(t=>t.id===id);
 assert.equal(task('once').templateId,'summary');
 assert.equal(task('bespoke').templateId,custom.id);
 assert.equal(db.reports.at(-1).templateName,'每日重点简报');
 await workflow.updateBriefing({id:'once',timeZone:'UTC',schedule:{frequency:'daily',time:'08:00'}},new Date('2026-11-05T12:00:00Z'));
 const baseline=await latestEdition(workflow,'once');
 assert.equal(baseline.templateId,'default');
 assert.equal(task('once').templateId,'default');
 await workflow.handle('/api/briefings/schedule',{id:'once',timeZone:'UTC',schedule:null});
 assert.equal(task('once').templateId,'summary');
 assert.equal(db.templates.filter(t=>t.id==='summary').length,1);
});

test('all five explicit template pairs survive schedule changes and restart and produce their matching editions',async t=>{
 const f=await fixture(t),db=f.desk.db,now=new Date('2026-11-05T12:00:00Z');
 const schedule={frequency:'weekdays',time:'08:00'},templates=db.templates.filter(t=>t.builtIn);
 const full=templates.filter(t=>t.kind==='full'),deltas=templates.filter(t=>t.kind==='delta');
 assert.equal(templates.length,10);
 assert.deepEqual(new Set(full.map(t=>t.id)),new Set(['summary','default','timeline','factcheck','perspectives']));
 assert.deepEqual(new Set(deltas.map(t=>t.id)),new Set(['daily','digest','developments','verification','positions']));
 f.a.collectedAt=f.b.collectedAt='2026-11-05T04:00:00Z';
 for(const template of full){
  const {id}=await f.workflow.createBriefing({name:template.name,templateId:template.id,days:7,timeZone:'UTC',schedule},now);
  const first=await latestEdition(f.workflow,id);
  assert.equal(first.templateId,template.id);
  assert.equal(first.prompt,template.prompt);
  assert.equal(first.templateSnapshot.name,template.name);
  await f.workflow.updateBriefing({id,timeZone:'UTC',schedule:null},now);
  const task=db.briefingTasks.find(t=>t.id===id);
  assert.equal(task.templateId,template.id);
  assert.equal(task.deltaTemplateId,template.recommendedDeltaId);
  await f.workflow.updateBriefing({id,timeZone:'UTC',schedule},now);
  const resumed=await latestEdition(f.workflow,id);
  assert.notEqual(resumed.id,first.id);
  assert.equal(task.baselineId,resumed.id);
  assert.equal(task.templateId,template.id);
 }
 const extra=await f.desk.addDocument({sourceId:f.a.sourceId,title:'Transit',text:'A new subway line opened on Friday.',
   originalName:'transit.txt',publishedAt:'2026-11-06T06:00:00Z'});
 extra.collectedAt='2026-11-06T07:00:00Z';
 const restored=await new Workflow(f.desk).init();
 assert.equal(db.briefingTasks.length,5);
 for(const task of db.briefingTasks){
   const template=full.find(p=>p.name===task.name);
   assert.equal(task.templateAuto,false);
   assert.equal(task.templateId,template.id);
   assert.equal(task.deltaTemplateId,template.recommendedDeltaId);
   const delta=deltas.find(t=>t.id===task.deltaTemplateId);
   await restored.runBriefing(task.id,{scheduled:true,now:new Date(task.nextRunAt)});
   const report=await latestEdition(restored,task.id,'delta');
   assert.equal(report.templateId,delta.id);
   assert.equal(report.prompt,delta.prompt);
   assert.deepEqual(report.documentIds,[extra.id]);
 }
});

test('legacy developments requests reuse an unchanged baseline and compare changed evidence',async t=>{
 const f=await fixture(t),db=f.desk.db,now=new Date('2026-11-05T12:00:00Z');
 const {id}=await f.workflow.createBriefing({name:'Progress',templateId:'developments',days:7,timeZone:'UTC'},now);
 const first=await latestEdition(f.workflow,id);
 assert.equal(first.templateId,'timeline');
 assert.equal(db.briefingTasks[0].deltaTemplateId,'developments');
 assert.equal(db.briefingTasks[0].legacyProgress,true);
 const count=f.requests.length;
 const again=await f.workflow.runBriefing(id,{now});await again.promise;
 assert.equal(again.status,'completed',again.error);
 assert.equal(db.reports[0].previousEditionId,first.id);assert.equal(db.reports[0].unchanged,true);
 assert.equal(f.requests.length,count);
 f.a.paragraphs[0].text+=' Updated evidence.';
 const changed=await f.workflow.runBriefing(id,{now});await changed.promise;
 assert.equal(changed.status,'completed',changed.error);
 assert.equal(db.reports[0].unchanged,false);
 const comparison=f.requests.slice(count).find(r=>r.messages?.at(-1).content.includes('Compare against this prior edition'));
 assert.ok(comparison.messages.at(-1).content.includes(first.text.replace(/\[\d+\]/g,'')));
});

test('one-off scope edits keep prior editions intact and enabling tracking creates a fresh baseline',async t=>{
 const f=await fixture(t),db=f.desk.db,now=new Date('2026-11-05T12:00:00Z');
 db.smartSubscriptions=[{id:'one',name:'First'},{id:'two',name:'Second'}];
 // Identical coverage still needs a new baseline after a project change.
 f.a.smartMatches={one:{},two:{}};
 const {id}=await f.workflow.createBriefing({name:'First report',timeZone:'UTC',projectId:'one',templateId:'developments',days:1},now);
 await Promise.all([...f.workflow.jobs.values()].map(j=>j.promise));
 const prior=structuredClone(db.reports[0]),task=db.briefingTasks.find(t=>t.id===id);
 assert.deepEqual(prior.documentIds,[f.a.id]);
 const count=f.requests.length;
 await f.post('briefings/schedule',{id,name:'  Other report  ',timeZone:'UTC',projectId:'two',templateId:'developments',days:'1',documentIds:[],schedule:null});
 assert.equal(f.requests.length,count);
 assert.deepEqual(db.reports,[prior]);
 assert.equal(task.name,'Other report');
 assert.equal(task.projectId,'two');
 assert.equal(db.briefingTasks.length,1);
 const again=await f.workflow.runBriefing(id,{now});await again.promise;
 assert.equal(again.status,'completed',again.error);
 assert.equal(db.reports[0].projectId,'two');
 assert.equal(db.reports[0].previousEditionId,null);
 assert.equal(db.reports[0].unchanged,false);
 assert.deepEqual(db.reports[1],prior);
 const custom=await f.post('templates/save',{name:'Short',prompt:'Short summary'});
 const schedule={frequency:'weekdays',time:'09:45'};
 await f.workflow.updateBriefing({id,name:'All',timeZone:'Europe/London',projectId:'',templateId:custom.id,days:'30',schedule},now);
 const baseline=await latestEdition(f.workflow,id);
 assert.equal(baseline.templateId,custom.id);
 assert.equal(task.baselineId,baseline.id);
 const saved=JSON.parse(await readFile(join(f.dir,'desk.json'),'utf8')).briefingTasks.find(t=>t.id===id);
 assert.equal(saved.days,30);
 assert.equal(saved.projectId,'');
 assert.equal(saved.templateId,custom.id);
 assert.equal(saved.templateAuto,false);
 assert.deepEqual(saved.schedule,{...schedule,timeZone:'Europe/London'});
 assert.ok(saved.nextRunAt);
 await f.post('briefings/schedule',{id,timeZone:'Europe/London',schedule:null});
 assert.equal(task.templateId,custom.id);
 await f.workflow.updateBriefing({id,timeZone:'Europe/London',templateId:'',schedule},now);
 const next=await latestEdition(f.workflow,id);
 assert.equal(next.templateId,'default');
 assert.equal(task.baselineId,next.id);
 assert.equal(task.templateId,'default');assert.equal(task.templateAuto,true);
 await f.post('briefings/schedule',{id,timeZone:'Europe/London',schedule:null});
 assert.equal(task.templateId,'summary');assert.equal(task.nextRunAt,null);
 assert.equal(db.reports.length,4);
 assert.deepEqual(db.reports.at(-1),prior);
});

test('scheduled 14-day briefings combine selected projects once per story and keep template limits',async t=>{
 const f=await fixture(t),db=f.desk.db,now=new Date('2026-11-05T06:00:00Z');
 db.smartSubscriptions=[{id:'a',name:'First desk'},{id:'b',name:'Second desk'},{id:'c',name:'Third desk'}];
 f.a.smartMatches={a:{},b:{},c:{}};
 f.b.smartMatches={b:{}};
 const extra=async(title,publishedAt,id)=>{
   const doc=await f.desk.addDocument({sourceId:f.a.sourceId,title,publishedAt,text:title,originalName:title+'.txt'});
   doc.smartMatches={[id]:{}};
   return doc.id;
 };
 const first=await extra('Opening boundary','2026-10-23T00:00:00Z','a');
 await extra('Outside window','2026-10-22T23:59:59Z','a');
 await extra('Outside projects','2026-11-05T01:00:00Z','c');
 for(const d of db.documents)d.collectedAt='2026-11-05T05:00:00Z';
 db.templates.find(t=>t.id==='default').schedule.enabled=false;
 const schedule={frequency:'daily',time:'08:00'};
 const {id}=await f.workflow.createBriefing({name:'Combined',timeZone:'UTC',days:'14',projectIds:['a','b','a'],schedule},now);
 const task=db.briefingTasks.find(t=>t.id===id);
 assert.deepEqual(task.projectIds,['a','b']);
 assert.equal(task.projectId,'');
 assert.equal(task.days,14);
 const report=await latestEdition(f.workflow,id);
 assert.equal(report.scheduled,false);
 assert.equal(task.baselineId,report.id);
 assert.equal(report.rangeStart,'2026-10-23');
 assert.deepEqual(report.projectIds,['a','b']);
 assert.equal(report.projectId,'');
 assert.equal(report.projectName,'First desk、Second desk');
 assert.deepEqual(report.documentIds.slice().sort(),[first,f.a.id,f.b.id].sort());
 assert.equal(report.storyCoverage.total,3);
 assert.match(f.requests.at(-1).messages[0].content,/news citation verifier/);
 const prompt=f.requests.at(-2).messages.at(-1).content;
 assert.match(prompt,/Projects: First desk \/ Second desk/);
 assert.doesNotMatch(prompt,/Third desk|Outside window|Outside projects/);
 const next=await extra('Delayed transit report','2026-10-01T00:00:00Z','a');
 const late=db.documents.find(d=>d.id===next);
 late.smartMatches.b={};late.collectedAt='2026-11-05T07:00:00Z';
 db.preferences.completed=true;
 const due=new Date(task.nextRunAt);
 await f.workflow.tick(due);
 const delta=await latestEdition(f.workflow,id,'delta');
 assert.equal(delta.scheduled,true);
 assert.deepEqual(delta.projectIds,['a','b']);
 assert.deepEqual(delta.documentIds,[next]);
 assert.equal(delta.storyCoverage.total,1);
 assert.equal(delta.fromAt,now.toISOString());
 assert.equal(delta.cutoffAt,due.toISOString());
 await f.workflow.tick(due);
 assert.equal(db.reports.length,2);
 const custom=await f.post('templates/save',{name:'Narrow',prompt:'Only updates',projectIds:['a']});
 await f.post('briefings/schedule',{id,timeZone:'UTC',days:14,templateId:custom.id,schedule:null});
 const restricted=await (await f.workflow.runBriefing(id,{now})).promise;
 assert.deepEqual(restricted.projectIds,['a','b']);
 assert.deepEqual(restricted.templateProjectIds,['a']);
 assert.deepEqual(restricted.documentIds.slice().sort(),[first,f.a.id].sort());
});

test('multiple project scopes preserve caches on reordering but never reuse another scope or all projects',async t=>{
 const f=await fixture(t),db=f.desk.db,now=new Date('2026-11-05T12:00:00Z');
 db.smartSubscriptions=['a','b','c'].map(id=>({id,name:'Similar name'}));
 for(const d of [f.a,f.b])d.smartMatches={a:{},b:{},c:{}};
 const {id}=await f.workflow.createBriefing({name:'Test',timeZone:'UTC',projectId:'a',schedule:{frequency:'daily',time:'08:00'}},now);
 await latestEdition(f.workflow,id);
 const task=db.briefingTasks.find(t=>t.id===id);
 assert.deepEqual(task.projectIds,['a']);
 assert.equal(task.projectId,'a');
 const generate=async(projectIds,templateId='summary')=>{
   await f.post('briefings/schedule',{id,projectIds,days:'14',templateId,timeZone:'UTC',schedule:null});
   const job=await f.workflow.runBriefing(id,{now});
   const report=await job.promise;
   assert.equal(job.status,'completed',job.error);
   return report;
 };
 const first=await generate(['a','b']);
 assert.equal((await generate(['b','a'])).reusedEditionId,first.id);
 assert.ok(!(await generate(['a','c'])).reusedEditionId);
 assert.ok(!(await generate([])).reusedEditionId);
 const baseline=await generate(['a','b'],'developments');
 assert.equal((await generate(['b','a'],'developments')).previousEditionId,baseline.id);
 assert.equal((await generate(['a','c'],'developments')).previousEditionId,null);
 assert.equal((await generate([],'developments')).previousEditionId,null);
 assert.deepEqual(task.projectIds,[]);
 assert.equal(task.projectId,'');
 await generate(['b']);
 assert.equal(task.projectId,'b');
});

test('briefing setting edits are atomic, respect fixed materials and guard paused, running and deleted tasks',async t=>{
 const f=await fixture(t),db=f.desk.db,schedule={frequency:'daily',time:'08:30'};
 const {id}=await f.workflow.createBriefing({name:'Fixed',timeZone:'UTC',documentIds:[f.a.id],schedule});
 const first=structuredClone(await latestEdition(f.workflow,id));
 assert.deepEqual(first.documentIds,[f.a.id]);
 const task=db.briefingTasks.find(t=>t.id===id);
 db.smartSubscriptions=[{id:'other'}];
 const change={id,name:'Changed',templateId:'timeline',timeZone:'UTC',schedule:null};
 for(const patch of [{days:'7.5'},{projectId:'missing'},{templateId:'unknown'},{name:'  '},{timeZone:'bad-zone'},
   {projectIds:null},{projectIds:'other'},{projectIds:['other','missing']},{projectIds:['']},{projectIds:[4]},{projectIds:['other']},
   {schedule:{frequency:'daily',time:'26:00'}},{documentIds:[]},{documentIds:[f.b.id]},{projectId:'other'},{days:30}]){
   const before=structuredClone(task);
   await assert.rejects(f.workflow.updateBriefing({...change,...patch}));
   assert.deepEqual(task,before);
 }
 for(const status of ['running','paused']){
   task.status=status;
   await assert.rejects(f.workflow.updateBriefing(change),/正在生成|请先继续/);
 }
 task.status='waiting';task.projectDeleted=true;
 await assert.rejects(f.workflow.updateBriefing(change),/已删除/);
 delete task.projectDeleted;
 await f.post('briefings/schedule',{...change,documentIds:[f.a.id]});
 assert.deepEqual(task.documentIds,[f.a.id]);
 assert.equal(task.templateId,'timeline');
 assert.deepEqual(db.reports,[first]);
});

test('new briefing scope drops only that task’s stale retry, not a name-only edit',async t=>{
 const f=await fixture(t),db=f.desk.db,schedule={frequency:'daily',time:'08:30'};
 const {id}=await f.workflow.createBriefing({name:'Before',timeZone:'UTC',templateId:'summary',schedule},new Date('2026-11-05T12:00:00Z'));
 await latestEdition(f.workflow,id);
 const task=db.briefingTasks.find(t=>t.id===id);
 Object.assign(task,{status:'failed',lastAttemptDate:'2026-11-04',error:'error',lastCoverage:{total:1}});
 db.reportDrafts=[{briefingId:id},{briefingId:'another'}];
 await f.post('briefings/schedule',{id,timeZone:'UTC',schedule,name:'After'});
 assert.equal(task.error,'error');
 assert.equal(db.reportDrafts.length,2);
 await f.post('briefings/schedule',{id,timeZone:'UTC',schedule,days:'1'});
 assert.equal(task.status,'waiting');
 assert.equal(task.error,undefined);
 assert.equal(task.lastAttemptDate,undefined);
 assert.equal(task.lastCoverage,undefined);
 assert.deepEqual(db.reportDrafts,[{briefingId:'another'}]);
});

test('retry after midnight resumes the failed edition and its completed evidence review groups',async t=>{
 const f=await fixture(t),docs=f.desk.db.documents;
 for(let i=0;i<8;i++)await f.desk.addDocument({sourceId:f.a.sourceId,title:'extra '+i,text:'Another original passage '+i,originalName:i+'.txt',publishedAt:f.a.publishedAt});
 for(const d of docs)d.smartMatches={project:{documentId:d.id,summary:d.title,evidence:[{paragraphId:d.paragraphs[0].id,quote:d.paragraphs[0].text}]}};
 const wrapped=f.workflow.withModelActivity.bind(f.workflow);
 const reviewed=[];
 let fail=true;
 f.workflow.withModelActivity=(role,details,run)=>{
   if(details.stage!=='正在核对采集摘要与原文证据')return wrapped(role,details,run);
   reviewed.push(details.stage);
   if(fail&&reviewed.length===2)throw new Error('HTTP 503');
   return '{"reread":[]}';
 };
 const now=new Date('2026-11-05T20:00:00Z');
 const {id}=await f.workflow.createBriefing({name:'Retry check',timeZone:'UTC',templateId:'timeline',days:1},now);
 const first=[...f.workflow.jobs.values()].find(j=>j.taskId===id);await first.promise;
 assert.equal(first.status,'failed');assert.equal(reviewed.length,2);
 fail=false;
 const job=await f.workflow.runBriefing(id,{now:new Date('2026-11-06T01:00:00Z'),retry:true});
 await job.promise;
 assert.equal(job.status,'completed',job.error);
 assert.equal(reviewed.length,3);
 assert.equal(f.desk.db.reports[0].date,'2026-11-05');
 assert.equal(f.desk.db.reports[0].documentCount,10);
});

test('background location review caches verified original evidence and the map reuses it after restart',async t=>{
 const f=await fixture(t);
 const article=await f.desk.addDocument({sourceId:f.a.sourceId,title:'Commuters face a longer wait',originalName:'transit.txt',text:'Services in London will stop at midnight during repairs.'});
 assert.equal(article.geography.status,'pending');
 const model=http.createServer(async(req,res)=>{
  let raw='';for await(const part of req)raw+=part;
  const input=JSON.parse(JSON.parse(raw).messages.at(-1).content);
  const index=input.evidence.find(x=>x.text.includes('midnight')).index;
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({locations:[{index,placeId:'london',relation:'applies'}]})}}]}));
 });
 await new Promise(r=>model.listen(0,'127.0.0.1',r));t.after(()=>model.close());
 await f.post('profiles/save',{id:f.workflow.resolve().id,name:'Location review fixture',baseURL:'http://127.0.0.1:'+model.address().port+'/v1',model:'geo-test',isDefault:true});
 const collecting={enabled:true,revision:1,screeningQueue:{revision:1,items:[{}],offset:0}};
 f.desk.db.smartSubscriptions=[collecting];
 await f.workflow.reviewNextLocation();
 assert.equal(article.geography.status,'pending');
 assert.equal(f.workflow.activeModelRequest,null);
 delete collecting.screeningQueue;
 await f.workflow.reviewNextLocation();
 assert.equal(article.geography.status,'ready');assert.equal(article.geography.locations[0].paragraphId,'p1');
 const reopened=await createApp({dir:f.dir,autoSync:false});t.after(()=>reopened.smart.close());
 const cached=reopened.desk.db.documents.find(d=>d.id===article.id).geography;
 assert.deepEqual(cached,article.geography);
 const response=await fetch(f.base+'/api/earth?from=2000-01-01&to=2100-01-01');
 const london=(await response.json()).groups.find(g=>g.id==='london');
 assert.equal(london.articles[0].evidence,article.paragraphs[0].text);
});

test('evidence changes invalidate reuse but UI language changes keep the English edition',async t=>{
 const f=await fixture(t);
 const run=async()=>{
  const job=await f.workflow.generateReport({date:'2026-11-05',templateId:'summary'});
  const report=await job.promise;assert.ok(report,job.error);return report;
 };
 const first=await run(),calls=f.requests.length;
 const second=await run();assert.equal(second.reusedEditionId,first.id);
 assert.deepEqual(second.citations,first.citations);assert.equal(f.requests.length,calls);
 f.a.paragraphs[0].text+='新发布的勘误。';
 const changed=await run();assert.equal(changed.reusedEditionId,undefined);
 await f.post('preferences',{reportLanguage:'中文'});
 const next=await run();assert.equal(next.reusedEditionId,changed.id);assert.equal(next.language,'English');
});

test('poll only skips unchanged state and invalidates on restart or data change',async t=>{
 const f=await fixture(t),url=f.base+'/api/state';
 const first=await(await fetch(url)).json();
 const poll=async token=>(await fetch(url+'?since='+encodeURIComponent(token))).json();
 assert.deepEqual(await poll(first.stateToken),{unchanged:true,stateToken:first.stateToken});
 await f.post('documents/update',{id:f.a.id,read:true});
 const changed=await poll(first.stateToken);assert.ok(changed.documents.find(d=>d.id===f.a.id).read);
 assert.notEqual(changed.stateToken,first.stateToken);
 assert((await poll('previous-instance')).documents.length);
});

test('a repeated inbox query refreshes after changing a bookmark or deleting a story',async t=>{
 const f=await fixture(t),search=()=>f.post('search',{query:'政策',filters:{saved:true,timeZone:'America/New_York'}});
 assert.deepEqual((await search()).results,[]);
 await f.post('documents/update',{id:f.a.id,saved:true});
 const hit=(await search()).results;assert(hit.length);
 assert.deepEqual((await search()).results,hit);
 await f.post('documents/delete',{ids:[f.a.id]});
 assert.deepEqual((await search()).results,[]);
});

test('after automatic retries are exhausted, manual retry resumes the checked sections of the same draft',async t=>{
 const f=await fixture(t);
 for(const d of [f.a,f.b]){
  const passage={id:'p1',text:(d.title+'报道正文。').repeat(1200)};
  d.paragraphs=[passage];
  d.smartMatches={project:{documentId:d.id,summary:d.title,evidence:[{paragraphId:'p1',quote:d.title}]}};
 }
 let checks=0,interrupt=true;
 f.workflow.withModelActivity=async(role,{stage})=>{
  if(stage==='正在核对采集摘要与原文证据')return '{"reread":[]}';
  if(stage==='正在核对简报引用'){
   checks++;
   if(interrupt&&checks>=2)throw Error('HTTP 503');
   return '{"edits":[]}';
  }
  return 'First. [1]\nSecond. [2]';
 };
 const input={date:'2026-11-05',templateId:'summary'};
 const first=await f.workflow.generateReport(input);await first.promise;
 assert.equal(first.status,'failed');assert.equal(checks,4);
 assert.equal(first.error,'HTTP 503');assert.equal(first.citationRetry,undefined);
 assert.equal(f.desk.db.reports.length,0);
 const persisted=JSON.parse(await readFile(join(f.dir,'desk.json'),'utf8'));
 assert.deepEqual(Object.values(persisted.reportDrafts.at(-1).verifiedParts),['First. [1]']);
 interrupt=false;
 const retry=await f.workflow.generateReport(input),report=await retry.promise;
 assert.equal(retry.status,'completed',retry.error);
 assert.equal(checks,5);assert.deepEqual(report.citations.map(c=>c.number),[1,2]);
 assert.equal(f.desk.db.reportDrafts.length,0);
});

test('background preparation and a simultaneous briefing share four slots, count failures and reuse the full texts',async t=>{
 const f=await fixture(t),{prepareHeadlines}=await import('../articles.mjs');
 const docs=[];
 let active=0,peak=0,calls=0;
 f.desk.fetcher=async url=>{
  active++;peak=Math.max(peak,active);calls++;
  await new Promise(resolve=>setTimeout(resolve,25));active--;
  if(url.endsWith('/5'))throw new Error('HTTP 403');
  return {url,type:'text/html',text:'<html><title>World summit</title><body><article><p>'+'The joint statement is still being negotiated. '.repeat(10)+'</p></article></body></html>'};
 };
 for(let i=0;i<6;i++)docs.push(await f.desk.addDocument({sourceId:f.a.sourceId,title:'Headline '+i,kind:'rss',url:'https://example.org/'+i,blocks:[],pendingFullText:true,smartMatches:{p:{screeningMode:'title'}}}));
 const prep=prepareHeadlines(f.desk);
 const job=await f.workflow.generateReport({date:clockAt(new Date()).date});
 await Promise.all([prep,job.promise]);
 assert.equal(job.status,'completed',job.error);
 assert.equal(peak,4);assert.equal(calls,6);
 const report=f.desk.db.reports[0];
 assert.deepEqual(report.storyCoverage,{total:6,ready:5,pending:0,failed:1});
 assert.deepEqual(new Set(report.documentIds),new Set(docs.slice(0,5).map(d=>d.fullTextId)));
 assert.ok(report.citations.every(c=>report.documentIds.includes(c.docId)));
 await prepareHeadlines(f.desk);assert.equal(calls,6);
 const retry=await f.workflow.generateReport({date:clockAt(new Date()).date});
 await retry.promise;assert.equal(calls,6);assert.equal(retry.status,'completed',retry.error);
});

test('explicit retry can recover an unavailable headline without silently changing pinned selection',async t=>{
 const f=await fixture(t);
 const d=await f.desk.addDocument({sourceId:f.a.sourceId,title:'Summit',kind:'rss',url:'https://example.org/g20',blocks:[],pendingFullText:true,smartMatches:{p:{screeningMode:'title'}}});
 f.desk.fetcher=async()=>{throw new Error('HTTP 503');};
 const saved=await f.workflow.createBriefing({name:'Pinned headline',timeZone:'UTC',documentIds:[d.id]});
 await Promise.all([...f.workflow.jobs.values()].map(j=>j.promise));
 const task=f.desk.db.briefingTasks.find(item=>item.id===saved.id);
 assert.equal(task.status,'failed');assert.equal(task.lastCoverage.failed,1);
 f.desk.fetcher=async url=>({url,type:'text/html',text:'<html><title>World summit</title><body><article><p>'+'The joint statement is still being negotiated. '.repeat(10)+'</p></article></body></html>'});
 const job=await f.workflow.runBriefing(saved.id,{retry:true});await job.promise;
 assert.equal(job.status,'completed',job.error);
 assert.deepEqual(f.desk.db.reports[0].documentIds,[d.fullTextId]);
 assert.equal(task.lastCoverage.failed,0);
});

test('briefing pause aborts the active request, persists the checkpoint and resumes after restart', {timeout:10000},async t=>{
 const f=await fixture(t),calls=[];
 const waiting=Promise.withResolvers(),closed=Promise.withResolvers();
 const model=http.createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;
  const user=JSON.parse(raw).messages.at(-1).content;
  calls.push(user);
  if(calls.length===2){res.once('close',closed.resolve);waiting.resolve();return;}
  const n=user.match(/\[(\d+)\]/)?.[1]||1;
  const content=user.includes('Draft lines:')?'{"edits":[]}':'Verified fact ['+n+']';
  res.end(JSON.stringify({choices:[{message:{content}}]}));
 });
 model.listen(0,'127.0.0.1');await once(model,'listening');t.after(()=>{model.closeAllConnections();model.close();});
 await f.post('profiles/save',{id:f.workflow.activeProfile().id,name:'Pause test',baseURL:'http://127.0.0.1:'+model.address().port+'/v1',model:'controlled',isDefault:true});
 const story=await f.desk.addDocument({sourceId:f.a.sourceId,title:'Extended',text:Array.from({length:18},(_,i)=>'Passage '+i+'.').join('\n\n'),originalName:'pause.txt'});
 const {id}=await f.post('briefings/create',{name:'Pause',documentIds:[story.id],timeZone:'UTC'});
 await waiting.promise;
 const jobId=[...f.workflow.jobs.values()].find(j=>j.taskId===id).id;
 await f.post('briefings/control',{id,jobId,action:'pause'});
 await closed.promise;
 assert.equal(f.workflow.modelActivities.size,0);
 assert.equal(f.desk.db.reportDrafts[0].notes.length,1);
 const restored=await createApp({dir:f.dir,autoSync:false});t.after(()=>restored.server.close());
 assert.equal(restored.desk.db.briefingTasks.find(x=>x.id===id).status,'paused');
 const resume=await restored.workflow.controlBriefing({id,jobId,action:'resume'});
 const job=restored.workflow.jobs.get(resume.id);
 await job.promise;
 assert.equal(job.status,'completed',job.error);
 assert.equal(calls.filter(x=>x===calls[0]).length,1);
 assert.equal(calls[1],calls[2]);
 assert.equal(restored.desk.db.reports.length,1);
 assert.equal(restored.desk.db.reportDrafts.length,0);
});

test('stop discards only this draft, protects older editions and rejects stale controls', {timeout:10000},async t=>{
 const f=await fixture(t);
 const {id}=await f.workflow.createBriefing({name:'Keep archive',documentIds:[f.a.id],timeZone:'UTC'});
 await Promise.all([...f.workflow.jobs.values()].map(j=>j.promise));
 const previous=f.desk.db.reports[0].id;
 const task=f.desk.db.briefingTasks.find(x=>x.id===id);
 task.schedule={kind:'daily',time:'08:00'};task.nextRunAt='2030-01-01T08:00:00Z';
 const stalled=http.createServer(()=>{});
 stalled.listen(0,'127.0.0.1');await once(stalled,'listening');t.after(()=>{stalled.closeAllConnections();stalled.close();});
 f.workflow.activeProfile().baseURL='http://127.0.0.1:'+stalled.address().port+'/v1';
 for(const pause of [true,false]){
  const request=once(stalled,'request');
  const job=await f.workflow.runBriefing(id);
  await request;
  const jobId=job.id;
  assert.equal(f.desk.db.reportDrafts.length,1);
  await assert.rejects(f.workflow.controlBriefing({id,jobId:'other',action:'stop'}));
  if(pause)await f.workflow.controlBriefing({id,jobId,action:'pause'});
  await f.workflow.controlBriefing({id,jobId,action:'stop'});
  assert.equal(task.status,'stopped');assert.equal(task.nextRunAt,'2030-01-01T08:00:00Z');
  assert.deepEqual(f.desk.db.reports.map(r=>r.id),[previous]);
  assert.equal(f.desk.db.reportDrafts.length,0);
 }
});

test('pause during full text preparation detaches immediately and pins the initial set of stories', {timeout:8000},async t=>{
 const f=await fixture(t);
 const started=Promise.withResolvers(),release=Promise.withResolvers();
 const doc=await f.desk.addDocument({sourceId:f.a.sourceId,title:'Headline',kind:'rss',url:'https://example.org/paused',blocks:[],pendingFullText:true});
 f.desk.fetcher=async url=>{
  started.resolve();await release.promise;
  return {url,type:'text/html',text:'<html><title>Summit</title><body><article><p>'+'The joint statement is still being negotiated. '.repeat(10)+'</p></article></body></html>'};
 };
 const {id}=await f.workflow.createBriefing({name:'Freeze',timeZone:'UTC',days:1});
 await started.promise;
 const jobId=[...f.workflow.jobs.values()].find(j=>j.taskId===id).id;
 await f.workflow.controlBriefing({id,jobId,action:'pause'});
 await f.desk.addDocument({sourceId:f.a.sourceId,title:'Later',text:'Outside original selection.',originalName:'later.txt'});
 release.resolve();
 const resumed=await f.workflow.controlBriefing({id,jobId,action:'resume'});
 await f.workflow.jobs.get(resumed.id).promise;
 assert.deepEqual(f.desk.db.reports[0].documentIds,[doc.fullTextId]);
});

test('deleting an edition keeps stable numbers, the task, its schedule and inbox across reloads',async t=>{
 const f=await fixture(t),db=f.desk.db;
 // Legacy tasks have unnumbered editions and no counter. New tasks already
 // publish and number their first edition when created.
 const id='legacy-editions',due='2026-11-07T12:00:00.000Z';
 const task={id,name:'Editions',timeZone:'UTC',documentIds:[f.a.id],schedule:{frequency:'daily',time:'12:00',timeZone:'UTC'},
  templateId:'default',nextRunAt:due,days:7,status:'completed'};
 db.briefingTasks.push(task);
 const rows=['third','second','first'].map((key,i)=>({id:key,taskId:id,templateId:'default',text:key,documentIds:[f.a.id],
  createdAt:`2026-11-0${6-i}T12:01:00Z`,startedAt:`2026-11-0${6-i}T12:00:00Z`}));
 db.reports.push(...rows,{id:'foreign',taskId:'another',text:'second',reusedEditionId:'second'});
 const remove=editionId=>f.post('briefings/delete-edition',{id,editionId});
 for(const editionId of ['foreign','missing',undefined])await assert.rejects(f.workflow.deleteEdition({id,editionId}),/版本不可用/);
 task.status='paused';
 await assert.rejects(f.workflow.deleteEdition({id,editionId:'second'}),/继续或停止/);
 task.status='completed';
 f.workflow.jobs.set('run',{kind:'report',taskId:id,status:'running'});
 await assert.rejects(f.workflow.deleteEdition({id,editionId:'second'}),/正在生成/);
 f.workflow.jobs.set('run',{kind:'report',taskId:id,status:'completed',resultId:'second'});
 await remove('second');
 assert.equal(f.workflow.jobs.has('run'),false);
 await assert.rejects(f.workflow.deleteEdition({id,editionId:'second'}),/版本不可用/);
 const saved=JSON.parse(await readFile(join(f.dir,'desk.json'),'utf8'));
 assert.deepEqual(saved.reports.map(r=>[r.id,r.editionNumber]),[['third',3],['first',1],['foreign',undefined]]);
 assert.equal(saved.reports.at(-1).reusedEditionId,undefined);
 assert.equal(saved.reports.at(-1).text,'second');
 await remove('third');
 assert.equal(task.lastFinishedAt,rows[2].createdAt);
 await remove('first');
 assert.equal(task.status,'waiting');
 assert.equal(task.lastStartedAt,undefined);
 assert.equal(task.nextRunAt,due);
 assert.equal(task.schedule.time,'12:00');
 assert.deepEqual(task.documentIds,[f.a.id]);
 assert.ok(db.documents.some(d=>d.id===f.a.id&&!d.deletedAt));
 const restored=await createApp({dir:f.dir,autoSync:false});
 t.after(()=>restored.server.close());
 const run=await restored.workflow.runBriefing(id,{freshWrite:true});
 const next=await run.promise;
 assert.equal(run.status,'completed',run.error);
 assert.equal(next.editionNumber,4);
});

test('removing a legacy edition does not regenerate it on the next scheduler tick',async t=>{
 const f=await fixture(t),db=f.desk.db;
 const now=new Date('2026-11-05T09:00:00Z');
 const report=await (await f.workflow.generateReport({templateId:'default'},{now})).promise;
 await f.post('briefings/delete-edition',{id:'archive:default:',editionId:report.id});
 assert.equal(db.templates.find(t=>t.id==='default').schedule.enabled,true);
 await f.workflow.tick(now);
 assert.equal(db.reports.length,0);
 assert.equal(f.workflow.jobs.size,0);
 const next=await (await f.workflow.generateReport({templateId:'default'},{now})).promise;
 assert.equal(next.editionNumber,2);
});

test('briefing deletion isolates failed, paused and legacy tasks sharing a template',async t=>{
 const f=await fixture(t),db=f.desk.db;
 db.briefingTasks.push({id:'failed',projectDeleted:true,status:'failed'},{id:'paused',status:'paused',pauseInfo:{draftKey:'paused-key'}});
 db.reportDrafts=[{key:'paused-key'},{briefingId:'failed',key:'failed-key'},{key:'unrelated'}];
 db.reports.push({id:'first',taskId:'paused'},{id:'second',taskId:'paused'},{id:'archive',templateId:'default'},{id:'other',templateId:'default',projectId:'other'});
 db.legacyBriefingNames={'archive:default:':'Daily'};
 for(const id of ['failed','paused','archive:default:'])await f.post('briefings/delete',{id});
 const saved=JSON.parse(await readFile(join(f.dir,'desk.json'),'utf8'));
 assert.deepEqual(saved.reports.map(r=>r.id),['other']);
 assert.deepEqual(saved.reportDrafts,[{key:'unrelated'}]);
 assert.deepEqual(saved.legacyBriefingNames,{});
 assert.equal(saved.briefingTasks.length,0);
 assert.equal(saved.templates.find(t=>t.id==='default').schedule.enabled,false);
 assert.ok(saved.documents.some(d=>d.id===f.a.id));
 await assert.rejects(f.workflow.deleteBriefing('missing'),/不存在/);
});

test('deleting a running briefing cancels generation and keeps the source article', {timeout:8000},async t=>{
 const f=await fixture(t);
 const stalled=http.createServer(()=>{});
 stalled.listen(0,'127.0.0.1');await once(stalled,'listening');
 t.after(()=>{stalled.closeAllConnections();stalled.close();});
 f.workflow.activeProfile().baseURL='http://127.0.0.1:'+stalled.address().port+'/v1';
 const started=once(stalled,'request');
 const {id}=await f.workflow.createBriefing({name:'Disposable',documentIds:[f.a.id],timeZone:'UTC'});
 await started;
 const job=[...f.workflow.jobs.values()].find(j=>j.taskId===id);
 await f.post('briefings/delete',{id});
 assert.equal(job.status,'stopped');
 assert.ok(!f.desk.db.briefingTasks.some(t=>t.id===id));
 assert.ok(!f.desk.db.reports.some(r=>r.taskId===id));
 assert.ok(f.desk.db.documents.some(d=>d.id===f.a.id));
});

test('citation patches keep untouched clauses and reject missing, invalid or duplicate sources',async()=>{
 const {applyCitationEdits,citationTimeout}=await import('../workflow.mjs');
 const rows=['## 时间线','旧说法 [1]','原文 [2]'],sources=[{number:1},{number:2}];
 const apply=edits=>applyCitationEdits(JSON.stringify({edits}),rows,sources);
 assert.equal(apply([{line:2,text:'据甲方称 [1]，乙方则否认 [2]'}]),'## 时间线\n\n据甲方称 [1]，乙方则否认 [2]\n\n原文 [2]');
 assert.equal(apply([{line:2,text:''}]),'## 时间线\n\n原文 [2]');
 for(const bad of [[{line:2,text:'[9]'}],[{line:2,text:'无引用'}],[{line:1,text:'[1]'}],[{line:2,text:'[1]'},{line:2,text:'[2]'}]])assert.throws(()=>apply(bad));
 assert.ok(citationTimeout([{content:'a'.repeat(6000)}])>citationTimeout([{content:'a'}]));
 assert.equal(citationTimeout([{content:'a'.repeat(80000)}]),600000);
});

test('citation verification corrects malformed edits and resumes after a non-retryable failure',async()=>{
 const {verifyBriefing}=await import('../workflow.mjs');
 const source='## 甲\n事实 [11]\n## 乙\n另一事实 [22]';
 const evidence=[{number:11,text:'甲原文'},{number:22,text:'乙原文'}];
 let calls=0,saves=0;
 const progress=[];
 const checkpoint={parts:{},key:JSON.stringify,persist:async()=>{saves++},progress:(done,total)=>progress.push([done,total])};
 await assert.rejects(verifyBriefing(source,evidence,'',async messages=>{
   calls++;
   if(calls===1)return '{"edits":[{"line":2,"text":"修改 [22]"}]}';
   if(calls===2){
     assert.match(messages.at(-1).content,/L2.*\[11\]/);
     return '{"edits":[{"line":2,"text":"修正 [11]"}]}';
   }
   throw new Error('模型 HTTP 401 · 请检查 API Key');
 },checkpoint),/HTTP 401/);
 assert.equal(calls,3);
 assert.equal(saves,1);
 const result=await verifyBriefing(source,evidence,'',async messages=>{
   assert.match(messages.at(-1).content,/乙原文/);
   return '{"edits":[]}';
 },checkpoint);
 assert.equal(saves,2);
 assert.equal(result,'## 甲\n\n修正 [11]\n\n## 乙\n\n另一事实 [22]');
 assert.deepEqual(progress.at(-1),[2,2]);
});

test('a failed fifth section gets two targeted corrections without repeating the first four',async()=>{
 const {verifyBriefing}=await import('../workflow.mjs');
 const evidence=Array.from({length:6},(_,i)=>({number:i+1,text:'原文'+(i+1)}));
 const source=evidence.map(p=>'## 章节'+p.number+'\n草稿 ['+p.number+']').join('\n');
 const calls=[],retries=[],saved=[];
 const checkpoint={parts:{},key:JSON.stringify,persist:async()=>saved.push(Object.keys(checkpoint.parts).length),
  progress:(done,total)=>{checkpoint.position=[done,total];},
  onRetry:state=>retries.push([checkpoint.position,state])};
 const result=await verifyBriefing(source,evidence,'',async messages=>{
  const part=Number(messages[1].content.match(/原文(\d+)/)[1]);
  calls.push(part);
  if(part!==5)return '{"edits":[]}';
  if(calls.length===5)return '{"edits":[{"line":1,"text":"改标题 [5]"}]}';
  assert.match(messages.at(-1).content,/Allowed line numbers: 2\./);
  if(calls.length===6)return '{"edits":[{"line":2,"text":"错引 [3]"}]}';
  assert.match(messages.at(-1).content,/L2.*\[5\]/);
  assert.ok(!messages.some(m=>m.role==='assistant'));
  return '{"edits":[{"line":2,"text":"第五段修正 [5]"}]}';
 },checkpoint);
 assert.deepEqual(calls,[1,2,3,4,5,5,5,6]);
 assert.deepEqual(retries,[[[4,6],{attempt:1,max:2}],[[4,6],{attempt:2,max:2}],[[4,6],null]]);
 assert.deepEqual(saved,[1,2,3,4,5,6]);
 assert.match(result,/第五段修正 \[5\]/);
 assert.doesNotMatch(result,/改标题|错引/);
});

test('a model timeout and an invalid reply share one retry budget and never save unchecked edits',async()=>{
 const {verifyBriefing}=await import('../workflow.mjs');
 const calls=[],checkpoint={parts:{},key:JSON.stringify,persist:async()=>assert.fail('invalid edits must not be saved')};
 await assert.rejects(verifyBriefing('报道 [1]',[{number:1,text:'原文'}],'',async messages=>{
  calls.push(messages);
  if(calls.length===1)throw new Error('核对引用时模型响应超时');
  return calls.length===2?'invalid JSON':'{"edits":[{"line":1,"text":"无依据 [99]"}]}';
 },checkpoint),/超出本段范围/);
 assert.equal(calls.length,3);
 assert.deepEqual(calls[0],calls[1]);
 assert.deepEqual(checkpoint.parts,{});
});

test('cancellation interrupts the retry delay without another request or checkpoint',async()=>{
 const {verifyBriefing}=await import('../workflow.mjs');
 const ac=new AbortController(),retries=[];
 let calls=0;
 await assert.rejects(verifyBriefing('报道 [1]',[{number:1,text:'原文'}],'',async()=>{
  calls++;throw new Error('模型 HTTP 429');
 },{signal:ac.signal,parts:{},key:JSON.stringify,persist:async()=>assert.fail('cancelled'),
  onRetry:retry=>{retries.push(retry);if(retry)setImmediate(()=>ac.abort());}
 }),{name:'AbortError'});
 assert.deepEqual(retries,[{attempt:1,max:2},null]);
 assert.equal(calls,1);
});

test('citation job exposes its live retry position and publishes once after recovery',async t=>{
 const f=await fixture(t);
 for(const d of [f.a,f.b]){
  d.paragraphs=[{id:'p1',text:(d.title+'报道正文。').repeat(1200)}];
  d.smartMatches={project:{documentId:d.id,summary:d.title,evidence:[{paragraphId:'p1',quote:d.title}]}};
 }
 let checks=0;
 const observed=[];
 f.workflow.withModelActivity=async(role,{stage})=>{
  if(stage==='正在核对采集摘要与原文证据')return '{"reread":[]}';
  if(stage!=='正在核对简报引用')return 'First. [1]\nSecond. [2]';
  const job=f.workflow.state().jobs.find(j=>j.kind==='report'&&j.status==='running');
  observed.push([job.verification.done,job.citationRetry]);
  if(++checks===2)throw new DOMException('temporary','TimeoutError');
  return '{"edits":[]}';
 };
 const job=await f.workflow.generateReport({date:'2026-11-05',templateId:'summary'});
 const result=await job.promise;
 assert.equal(job.status,'completed',job.error);
 assert.deepEqual(observed,[[0,undefined],[1,undefined],[1,{attempt:1,max:2,section:2,total:2}]]);
 assert.equal(job.citationRetry,undefined);
 assert.equal(f.desk.db.reports.length,1);
 assert.deepEqual(result.citations.map(c=>c.number),[1,2]);
});

test('summary generation waits through collection and its queued screening slices',async t=>{
 const {workflow,desk,requests}=await fixture(t);
 let finishCollection;
 const collection=workflow.job('smart','test',()=>new Promise(resolve=>{finishCollection=()=>resolve({id:'test'});}));
 await workflow.summarizeNext();
 assert.equal(requests.length,0);
 finishCollection();
 await collection.promise;
 const project={enabled:true,revision:2,screeningQueue:{revision:2,items:[{},{}],offset:1}};
 desk.db.smartSubscriptions=[project];
 await workflow.summarizeNext();
 assert.equal(requests.length,0);
 project.screeningQueue.offset=2;
 await workflow.summarizeNext();
 assert.equal(requests.length,1);
});

test('manual briefings and reader summaries wait for collection and resume automatically',async t=>{
 const {workflow,desk,requests,a}=await fixture(t);
 const project={enabled:true,revision:1,screeningQueue:{revision:1,items:[{}],offset:0}};
 desk.db.smartSubscriptions=[project];
 const report=await workflow.generateReport({date:'2026-11-05',templateId:'summary',documentIds:[a.id]});
 const analysis=await workflow.analyze({documentId:a.id,mode:'summary',language:'English'});
 await t.waitFor(()=>assert.equal(report.progress,'Paused while collection is in progress'));
 assert.equal(requests.length,0);
 await workflow.tick();
 assert.equal([...workflow.jobs.values()].filter(job=>job.kind==='report').length,1);
 delete project.screeningQueue;
 await Promise.all([report.promise,analysis.promise]);
 assert.equal(report.status,'completed',report.error);
 assert.equal(analysis.status,'completed',analysis.error);
});

test('the LLM queue finishes the active request, then dispatches by priority and FIFO',async t=>{
 const {workflow,desk}=await fixture(t);
 let finish;
 const current=workflow.runModel('briefing',()=>new Promise(resolve=>{finish=resolve;}));
 await Promise.resolve();
 const project={enabled:true,revision:1,screeningQueue:{revision:1,items:[{}],offset:0}};
 desk.db.smartSubscriptions=[project];
 const order=[];
 const submit=(priority,label)=>workflow.runModel(priority,()=>order.push(label));
 const queued=[
  submit('probe','probe'),submit('location','map'),submit('summary','summary'),submit('briefing','briefing'),
  submit('interactive','chat'),submit('interactive','reader')
 ];
 const abort=new AbortController();
 const cancelled=workflow.runModel('interactive',()=>assert.fail('cancelled model call started'),{signal:abort.signal});
 const rejected=assert.rejects(cancelled,{name:'AbortError'});
 abort.abort();
 const collection=submit('collection','collection');
 assert.deepEqual(order,[]);
 finish();
 await Promise.all([current,rejected,collection]);
 assert.deepEqual(order,['collection']);
 project.enabled=false;
 await Promise.all(queued);
 assert.deepEqual(order,['collection','chat','reader','briefing','summary','map','probe']);
});
