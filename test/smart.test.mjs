import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {mkdtemp,rm,readFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../server.mjs';
import {SmartSubscriptions,validatePlan,nextSmartRun,canonicalURL} from '../smart.mjs';
import {retrieve} from '../core.mjs';
const basePlan={queries:['tiiny pocket reviews site:news.example.org'],includeDomains:['news.example.org'],excludeDomains:[],urls:[],rules:'只保留 tiiny pocket 的直接使用体验',labels:[{name:'正向',description:'明确赞扬产品体验'},{name:'负向',description:'明确批评产品体验'}],lookbackDays:7,schedule:{kind:'interval',minutes:20}};
async function fixture(t){const dir=await mkdtemp(join(tmpdir(),'news-smart-'));t.after(()=>rm(dir,{recursive:true,force:true}));let original='I used tiiny pocket and the battery is excellent.',clock=new Date('2026-11-10T01:00:00Z'),invalidQuote=false,failJev=false,modelCalls=0,reviewCalls=0,siteCount=0;const requests=[];
 const services=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;const payload=raw?JSON.parse(raw):{};requests.push({url:req.url,payload,key:req.headers.authorization});res.setHeader('Content-Type','application/json');
 if(req.url==='/v1/systemone'){if(failJev){res.statusCode=503;return res.end('{}');}assert.equal(payload.questions.relevant.type,'noul');const answers=Object.fromEntries(Object.keys(payload.questions).map(k=>[k,{type:'noul',noul:String(payload.state?.content).includes('football')?.01:.99}]));return res.end(JSON.stringify({model:'jev-test',answers}));}res.statusCode=404;res.end('{}');});services.listen(0,'127.0.0.1');await once(services,'listening');t.after(()=>services.close());const endpoint=`http://127.0.0.1:${services.address().port}`;
 const fetcher=async url=>{assert.equal(new URL(url).hostname,'news.example.org','off-domain result must not be fetched');const text=url.includes('sports')?'The football team won the league.':original;return{type:'text/plain',url,text,bytes:Buffer.from(text)};};
 const llm=async(config,messages)=>{modelCalls++;if(messages[0].content.includes('任务编译器'))return JSON.stringify(basePlan);reviewCalls++;const item=JSON.parse(messages[1].content);return JSON.stringify({matches:true,labels:['正向'],summary:'使用者赞扬电池体验。',reason:'原文直接评价使用体验',evidence:[{paragraphId:'p1',quote:invalidQuote?'invented quote':item.paragraphs[0].text.slice(0,45)}]});};
 const app=await createApp({dir,autoSync:false,fetcher,smartOptions:{llm,now:()=>clock}});app.server.listen(0,'127.0.0.1');await once(app.server,'listening');t.after(()=>app.server.close());const base=`http://127.0.0.1:${app.server.address().port}`;
 async function post(path,body,expected=200){const r=await fetch(base+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),v=await r.json();assert.equal(r.status,expected,JSON.stringify(v));return v;}
 await app.workflow.saveProfile({name:'LLM fixture',baseURL:'http://127.0.0.1:9999/v1',model:'test',isDefault:true});
 await post('smart/settings/save',{jev:{baseURL:endpoint+'/v1',model:'jev-test',apiKey:'jev-fixture-secret'}});
 const site='https://news.example.org/';
 app.smart.channels.site=async url=>{
  siteCount++;
  assert.equal(url,site);
  return [{url:site+'one?utm_source=test',title:'tiiny pocket experience'},{url:site+'one',title:'Same result'},{url:site+'sports',title:'Sports'},{url:'https://evil.example.net/escape',title:'Out of scope'}];
 };
 const create=({name='Test project',prompt,enabled})=>post('projects/save',{name,enabled,spec:{keywords:prompt+' news.example.org',interval:20,sites:[site]}});
 const finish=async id=>{await app.smart.active.get(id)?.job.promise;};return{...app,dir,post,create,base,requests,finish,endpoint,get modelCalls(){return modelCalls;},get reviewCalls(){return reviewCalls;},get siteCount(){return siteCount;},set original(v){original=v;},set clock(v){clock=v;},set invalidQuote(v){invalidQuote=v;},set failJev(v){failJev=v;}};
}
test('custom website goes through typed Jev, verified LLM evidence and saves only matching originals; repeated content is skipped',async t=>{
 const f=await fixture(t),sub=await f.create({name:'tiiny pocket',prompt:'每20分钟在指定网站检索产品体验，按正向负向分类'});await f.finish(sub.id);const s=f.smart.subscription(sub.id);assert.equal(s.lastStats.accepted,1);assert.equal(s.lastStats.filtered,1);assert.equal(f.desk.db.documents.length,1);const doc=f.desk.db.documents[0];assert.equal(doc.url,'https://news.example.org/one');assert.equal(doc.sourceName,'news.example.org');assert.ok(doc.smartMatches[sub.id].evidence.every(q=>doc.paragraphs.find(p=>p.id===q.paragraphId).text.includes(q.quote)));assert.deepEqual(doc.smartMatches[sub.id].labels,['正向']);assert.equal((await readFile(join(f.dir,'originals',doc.originalFile),'utf8')),doc.paragraphs[0].text);
 const rejected=s.history[0].details.filtered;
 assert.equal(rejected.length,1);assert.equal(rejected[0].url,'https://news.example.org/sports');assert.equal(rejected[0].title,'Sports');assert.match(rejected[0].reason,/Jev.*0.010/);
 const jev=f.requests.find(r=>r.url==='/v1/systemone');assert.equal(jev.key,'Bearer jev-fixture-secret');assert.equal(jev.payload.questions.label_0,undefined);const before=f.reviewCalls;await f.post('smart/subscriptions/run',{id:s.id});await f.finish(s.id);assert.equal(f.desk.db.documents.length,1);assert.equal(s.lastStats.unchanged,2);assert.equal(f.reviewCalls,before);assert.equal(s.nextRunAt,'2026-11-10T01:20:00.000Z');
 assert.equal(retrieve(f.desk.db.documents,'',{sourceKind:'smart',smartLabel:'正向',subscriptionId:s.id}).length,1);assert.equal(retrieve(f.desk.db.documents,'',{sourceKind:'rss'}).length,0);
});
test('changed content preserves old originals and citations; same-URL content shared by subscriptions is not duplicated',async t=>{
 const f=await fixture(t);const a=await f.create({name:'A',prompt:'每20分钟跟踪体验'});await f.finish(a.id);const old=f.desk.db.documents[0],oldText=old.paragraphs[0].text;
 const b=await f.create({name:'B',prompt:'跟踪体验并分类'});await f.finish(b.id);assert.equal(f.desk.db.documents.length,1);assert.equal(Object.keys(old.smartMatches).length,2);assert.deepEqual(f.smart.subscription(b.id).lastStats.documentIds.accepted,[old.id]);
 f.original='I used tiiny pocket and the battery is excellent. The new firmware improves standby.';await f.post('smart/subscriptions/run',{id:a.id});await f.finish(a.id);const fresh=f.desk.db.documents[0];assert.equal(old.supersededBy,fresh.id);assert.equal(fresh.previousVersion,old.id);assert.equal(fresh.smartMatches[b.id],undefined,'a changed version cannot reuse unverified labels or quotes from another subscription');assert.equal(fresh.read,false);assert.equal(f.smart.subscription(a.id).lastStats.updated,1);assert.equal(old.paragraphs[0].text,oldText);assert.equal(await readFile(join(f.dir,'originals',old.originalFile),'utf8'),oldText);
});
test('invalid quotations and failed Jev never enter the inbox or poison dedup state',async t=>{
 const f=await fixture(t);f.invalidQuote=true;const sub=await f.create({prompt:'每20分钟跟踪体验'});await f.finish(sub.id);assert.equal(f.desk.db.documents.length,0);assert.equal(f.smart.subscription(sub.id).lastStats.failed,1);assert.match(f.smart.subscription(sub.id).error,/引用/);
 const stats=f.smart.subscription(sub.id).lastStats;
 assert.equal(stats.details.failed.length,stats.failed);assert.equal(stats.details.failed[0].url,'https://news.example.org/one');assert.match(stats.details.failed[0].reason,/LLM 复核.*原文引用/);
 f.invalidQuote=false;f.failJev=true;await f.post('smart/subscriptions/run',{id:sub.id});await f.finish(sub.id);assert.equal(f.desk.db.documents.length,0);assert.equal(f.smart.subscription(sub.id).lastStats.pending,2);assert.equal(f.smart.subscription(sub.id).lastStats.failed,0);const runId=f.smart.subscription(sub.id).lastStats.id;
 f.failJev=false;await f.smart.tick();assert.equal(f.smart.active.has(sub.id),false);
 f.clock=new Date('2026-11-10T01:01:01Z');await f.smart.tick();await f.finish(sub.id);
 assert.equal(f.smart.subscription(sub.id).lastStats.id,runId);assert.equal(f.desk.db.documents.length,1);
});
test('private service keys and internal plans never appear in state; keys persist securely and changing endpoint drops old credentials',async t=>{
 const f=await fixture(t),s=await f.create({prompt:'每20分钟在GitHub筛选产品体验'});await f.finish(s.id);const state=await(await fetch(f.base+'/api/state')).json(),text=JSON.stringify(state);assert.equal(text.includes('jev-fixture-secret'),false);assert.equal(state.searchRuntime,undefined);assert.equal(state.smartSettings.search,undefined);assert.equal(state.smartSettings.jev.hasKey,true);assert.equal(state.smartSubscriptions[0].plan,undefined);assert.equal(state.smartSubscriptions[0].seen,undefined);assert.equal(f.desk.state().smartSubscriptions,undefined);assert.equal((await readFile(join(f.dir,'desk.json'),'utf8')).includes('jev-fixture-secret'),false);assert.equal((await stat(join(f.dir,'smart-connections.json'))).mode&0o777,0o600);
 const reopened=await new SmartSubscriptions(f.desk,f.workflow).init();assert.equal(reopened.connections.jev.apiKey,'jev-fixture-secret');const changed=await f.post('smart/settings/save',{jev:{baseURL:f.endpoint+'/other',model:'new'}});assert.equal(changed.jev.hasKey,false);assert.equal(changed.search,undefined);
});
test('local scheduling follows project intervals, prevents overlap and respects pause and restart',async t=>{
 const f=await fixture(t),sub=await f.create({prompt:'每20分钟跟踪体验'});await f.finish(sub.id);const before=f.siteCount;f.clock=new Date('2026-11-10T01:19:00Z');await f.smart.tick();assert.equal(f.siteCount,before);f.clock=new Date('2026-11-10T01:21:00Z');await f.smart.tick();const first=f.smart.active.get(sub.id)?.job;assert.ok(first);await f.smart.tick();assert.equal(f.smart.active.get(sub.id).job.id,first.id);await first.promise;assert.equal(f.siteCount,before+1);
 await f.post('smart/subscriptions/toggle',{id:sub.id,enabled:false});f.clock=new Date('2026-11-11T01:21:00Z');await f.smart.tick();assert.equal(f.siteCount,before+1);await f.post('smart/subscriptions/run',{id:sub.id},400);const recovered=await new SmartSubscriptions(f.desk,f.workflow).init();assert.equal(recovered.subscription(sub.id).enabled,false);
});
test('schedule validation is bounded; daily and weekday tasks use configured timezone and canonical URLs preserve identifying parameters',()=>{
 assert.throws(()=>validatePlan({...basePlan,schedule:{kind:'interval',minutes:0}}),/间隔/);assert.throws(()=>validatePlan({...basePlan,schedule:{kind:'cron'}}),/频率/);assert.throws(()=>validatePlan({...basePlan,includeDomains:['127.0.0.1']}),/域名/);
 const daily=validatePlan({...basePlan,schedule:{kind:'daily',time:'08:00',weekdays:[1,2,3,4,5]}});assert.equal(nextSmartRun(daily,new Date('2026-11-06T01:00:00Z'),'Asia/Shanghai'),'2026-11-09T00:00:00.000Z');assert.equal(canonicalURL('https://news.example.org/article?id=1&utm_source=x#heading'),'https://news.example.org/article?id=1');
});
test('retired search services cannot be started, tested or configured and are absent from runtime state',async t=>{
 const f=await fixture(t);
 for(const action of ['start','restart','check'])await f.post('search-service/'+action,{},404);
 await f.post('smart/settings/save',{search:{provider:'tavily',baseURL:f.endpoint}},400);
 await f.post('smart/settings/test',{type:'search',config:{baseURL:f.endpoint}},400);
 assert.equal(f.requests.length,0);
 assert.equal(f.smart.searchRuntime,undefined);
 assert.equal(f.smart.connections.search,undefined);
 assert.equal(f.smart.connections.jev.apiKey,'jev-fixture-secret');
});
test('GitHub public issue comments are archived with comment URLs and position citations',async t=>{
 const f=await fixture(t);f.smart.llm=async(config,messages)=>{if(messages[0].content.includes('任务编译器'))return JSON.stringify({...basePlan,includeDomains:['github.com'],queries:['tiiny pocket site:github.com']});const ctx=JSON.parse(messages[1].content),p=ctx.paragraphs.find(p=>p.text.includes('battery stopped'));return JSON.stringify({matches:true,labels:['负向'],summary:'用户反馈电池故障。',reason:'使用者在评论中直接反馈故障',evidence:[{paragraphId:p.id,quote:'The battery stopped working.'}]});};
 f.smart.channels.site=async()=>[{url:'https://github.com/acme/pocket/issues/12',title:'Battery feedback'}];
 f.desk.fetcher=async url=>{assert.match(url,/^https:\/\/api.github.com\/repos\/acme\/pocket\/issues\/12/);const data=url.includes('/comments')?[{body:'The battery stopped working.',created_at:'2026-11-10T00:00:00Z',user:{login:'reviewer'},html_url:'https://github.com/acme/pocket/issues/12#issuecomment-77'}]:{title:'Battery feedback',body:'Discussing tiiny pocket usage.',created_at:'2026-10-01T00:00:00Z',updated_at:'2026-11-10T00:00:00Z',comments:1,html_url:'https://github.com/acme/pocket/issues/12'};return{text:JSON.stringify(data),url,type:'application/json',bytes:Buffer.from(JSON.stringify(data))};};
 const sub=await f.post('projects/save',{name:'Feedback',spec:{keywords:'tiiny pocket site:github.com',sites:['https://github.com/acme/pocket/issues'],interval:20}});await f.finish(sub.id);const doc=f.desk.db.documents[0];assert.ok(doc);assert.equal(doc.sourceName,'GitHub');const evidence=doc.smartMatches[sub.id].evidence[0];assert.equal(evidence.originURL,'https://github.com/acme/pocket/issues/12#issuecomment-77');assert.ok(doc.paragraphs.find(p=>p.id===evidence.paragraphId).text.includes(evidence.quote));assert.match(await readFile(join(f.dir,'originals',doc.originalFile),'utf8'),/issuecomment-77/);
});
test('Jev status follows the saved System One connection and caches its probe',async t=>{
 const f=await fixture(t);
 const pending=f.smart.refreshJev();
 await Promise.resolve();
 assert.equal(f.smart.jevStatus().state,'busy');
 await f.smart.refreshJev();
 assert.equal((await pending).state,'connected');
 assert.equal((await f.post('smart/jev/status',{})).state,'connected');
 assert.equal(f.requests.length,1);
 await Promise.all([
  f.post('smart/settings/save',{jev:{apiKey:'updated-fixture-key'}}),
  f.post('smart/settings/save',{jev:{model:'next'}})
 ]);
 assert.equal(f.smart.connections.jev.apiKey,'updated-fixture-key');
 assert.equal(f.smart.jevStatus().model,'next');
 assert.equal(f.smart.jevStatus().state,'checking');
 f.failJev=true;
 assert.equal((await f.post('smart/jev/status',{})).state,'offline');
});

test('manual review archives a filtered article and saves a revised rule only with consent',async t=>{
 const f=await fixture(t);
 const project=await f.create({name:'Feedback',prompt:'Track product feedback'});
 await f.finish(project.id);
 const stored=f.smart.subscription(project.id),run=stored.history[0],item=run.details.filtered[0];
 const target={id:project.id,runId:run.id,type:'filtered',url:item.url};
 assert.ok(item.archiveKey);
 const pending=await f.post('projects/outcome',{...target,action:'link'});
 assert.equal(pending.pendingFullText,true);
 const parent=f.desk.db.documents.find(d=>d.id===pending.id);
 assert.equal(parent.paragraphs.length,0);
 const included=await f.post('projects/outcome',{...target,action:'include'});
 assert.equal(included.id,parent.id);
 assert.equal(included.pendingFullText,false);
 assert.ok(f.desk.db.documents.find(d=>d.id===parent.fullTextId)?.paragraphs.length);
 await Promise.all([1,2].map(()=>f.post('projects/outcome',{...target,action:'include'})));
 assert.equal(f.desk.db.documents.filter(d=>d.url===item.url&&!d.readerOnly).length,1);
 f.smart.llm=async()=>'Track product feedback including independent testing.';
 const current=stored.spec.keywords,suggestion=await f.post('projects/suggest-rule',target);
 assert.equal(stored.spec.keywords,current);
 const change={id:stored.id,revision:suggestion.revision,rule:suggestion.proposal};
 await f.post('projects/apply-rule',{...change,consent:false},400);
 assert.equal(stored.spec.keywords,current);
 await f.post('projects/apply-rule',{...change,consent:true});
 assert.equal(stored.ruleHistory[0].previous,current);
 await f.post('projects/apply-rule',{...change,consent:true},400);
});

test('engine-only requests are rejected and blocked sites never trigger a search fallback',async t=>{
 const f=await fixture(t);
 await f.post('projects/save',{name:'Old',spec:{keywords:'tiiny pocket',interval:60,engines:['brave'],webSearch:true}},400);
 await f.post('smart/subscriptions/save',{name:'Old',prompt:'Only a prompt'},400);
 assert.equal(f.desk.db.smartSubscriptions.length,0);
 const site='https://news.example.org/',feed=site+'rss';
 f.smart.channels.site=async()=>{throw Error('HTTP 403');};
 f.smart.channels.feed=async()=>[{url:site+'one',title:'tiiny pocket experience'}];
 const {id}=await f.post('projects/save',{name:'Custom',spec:{keywords:'tiiny pocket',interval:60,sites:[site],feeds:[feed]}});
 await f.finish(id);
 const run=f.smart.subscription(id).history[0];
 assert.equal(run.accepted,1);
 assert.deepEqual(run.channels.map(c=>[c.channel,c.status]),[[site,'failed'],[feed,'ok']]);
 assert.match(run.channels[0].reason,/403/);
 assert.ok(f.requests.every(r=>r.url==='/v1/systemone'));
});

test('model lamp follows actual project model requests and clears a failed screen',async t=>{
 const f=await fixture(t), observations=[];
 const observe=async stage=>{
  const response=await fetch(f.base+'/api/model-activity');
  const {modelActivities}=await response.json();
  observations.push({stage,activities:modelActivities});
 };
 const originalJev=f.smart.jev.bind(f.smart),originalSite=f.smart.channels.site,originalLlm=f.smart.llm;
 f.smart.channels.site=async(...args)=>{await observe('fetch');return originalSite(...args);};
 f.smart.jev=async(...args)=>{await observe('screen');return originalJev(...args);};
 f.smart.llm=async(...args)=>{await observe('edit');return originalLlm(...args);};
 const sub=await f.create({name:'Test beat',prompt:'每20分钟在指定网站检索产品体验'});
 await f.finish(sub.id);
 assert.ok(observations.some(o=>o.stage==='fetch'&&o.activities.length===0));
 assert.ok(observations.some(o=>o.stage==='screen'&&o.activities.some(a=>a.role==='jev'&&a.title==='Test beat'&&a.context)));
 assert.ok(observations.some(o=>o.stage==='edit'&&o.activities.some(a=>a.role==='llm'&&a.title==='Test beat'&&a.stage==='复核报道')));
 f.original='A changed first-hand account.';f.failJev=true;
 await f.post('smart/subscriptions/run',{id:sub.id});await f.finish(sub.id);
 assert.ok(f.smart.subscription(sub.id).lastStats.pending>0);
 assert.deepEqual(f.workflow.state().modelActivities,[]);
});

test('screening keeps all feed candidates and resumes saved work without fetching the feed again',async t=>{
 const f=await fixture(t);
 const feed='https://news.example.org/rss';
 const entries=Array.from({length:61},(_,i)=>({url:'https://news.example.org/story/'+i,title:'Story '+i,entry:{content:'Evidence for story '+i},feedURL:feed}));
 f.smart.channels.feed=async()=>entries;
 f.smart.screenWindowMs=0;
 const {sourceProject}=await import('../projects.mjs');
 const source={id:crypto.randomUUID(),type:'rss',name:'News desk',url:feed,enabled:true,interval:30};
 f.desk.db.sources.push(source);
 const project=sourceProject(f.desk.db,source);
 f.smart.run(project.id);
 await f.finish(project.id);
 const first=f.smart.subscription(project.id);
 assert.equal(first.lastStats.discovered,61);
 assert.equal(first.lastStats.accepted,1);
 assert.equal(first.lastStats.pending,60);
 const disk=JSON.parse(await readFile(join(f.dir,'desk.json'),'utf8')).smartSubscriptions.find(p=>p.id===project.id);
 assert.equal(disk.screeningQueue.items.length,60);
 assert.equal(f.smart.publicSubscription(disk).queuedForScreening,60);
 const scheduled=first.nextRunAt;
 const now=new Date('2026-11-10T01:00:16Z');
 const resumed=await new SmartSubscriptions(f.desk,f.workflow,{now:()=>now}).init();
 resumed.channels.feed=async()=>assert.fail('resuming a queue must not hit the publisher again');
 await resumed.tick(now);
 await resumed.active.get(project.id).job.promise;
 assert.equal(first.history.length,1);
 assert.equal(first.lastStats.id,disk.history[0].id);
 assert.equal(first.lastStats.candidates,61);
 assert.equal(first.lastStats.discovered,61);
 assert.equal(first.lastStats.accepted,61);
 assert.equal(first.lastStats.pending,0);
 assert.equal(first.nextRunAt,scheduled);
 assert.equal(first.screeningQueue,undefined);
 assert.equal(new Set(f.desk.db.documents.map(d=>d.url)).size,61);
});

test('cached queries retain the subject and publisher discovery accepts public original URLs',async()=>{
 const {projectQueries,publisherURL,rankCandidates}=await import('../search-discovery.mjs');
 const name='Jacky Jie Cai Liang';
 const qs=projectQueries({queries:[name+' site:facebook.com OR site:twitter.com',name+' site:instagram.com']},{keywords:name});
 assert.equal(qs[0],name);assert.ok(qs.includes('"Jie Cai Liang"'));assert.equal(qs.some(q=>q.includes('site:')||q.endsWith('OR')),false);
 const bad={url:'http:///go/v1/opaque'};
 assert.equal(publisherURL(bad),'');assert.equal(publisherURL({...bad,original_url:'https://news.example.org/story'}),'https://news.example.org/story');
 assert.equal(rankCandidates([{url:'https://news.example.org/1',title:'Local news'},{url:'https://news.example.org/2',title:name}],name,qs,{})[0].title,name);
});

test('old screening slices fold into their original run and review links retain the archive for each slice',async t=>{
 const f=await fixture(t),sub=await f.post('projects/save',{name:'Archive',enabled:false,spec:{keywords:'Archive',feeds:['https://news.example.org/feed'],interval:30}});
 const project=f.smart.subscription(sub.id);
 const {cacheCandidate,findOutcome,restoreCandidate}=await import('../project-review.mjs');
 const first={id:'root',startedAt:'2026-11-10T01:00:00Z',candidates:5,discovered:5,accepted:1,pending:4,details:{},channels:[{channel:'press'}]};
 const item={title:'Archived text',url:'https://news.example.org/archived',blocks:['Original archived evidence.'],raw:Buffer.from('Original archived evidence.'),extension:'txt'};
 const slice={id:'tail',continuation:true,candidates:4,filtered:1,pending:3,details:{filtered:[{url:item.url,title:item.title,archiveKey:await cacheCandidate(f.dir,{id:'tail'},item)}]}};
 project.history=[slice,first,{id:'unrelated',candidates:25}];
 await f.smart.init();
 assert.deepEqual(project.history.map(r=>r.id),['root','unrelated']);
 assert.deepEqual(project.history[0].channels,first.channels);
 assert.equal(project.history[0].pending,3);
 const input={runId:'tail',url:item.url,type:'filtered',action:'include'};
 assert.equal(findOutcome(project,input).entry.sliceId,'tail');
 await restoreCandidate(f.smart,project,input);
 assert.equal(f.desk.db.documents[0].paragraphs[0].text,item.blocks[0]);
});

test('RSS preview promotes relevant stories, skips clear nonmatches and overlaps the next full read with review',async t=>{
 const f=await fixture(t),feed='https://news.example.org/rss',trace=[];
 const make=(id,summary)=>({title:id,url:'https://news.example.org/'+id,feedURL:feed,entry:{contentSnippet:summary}});
 const unrelated='Football clubs across the country published their season schedules and ticket prices, including dates for regional cup finals.';
 const entries=[make('teaser','Local updates'),make('sports',unrelated),make('match','A closely related story.'),make('unavailable','More local news')];
 f.smart.channels.feed=async()=>entries;
 f.smart.jev=async(_config,state,questions)=>{
  if(questions.other){
   trace.push('preview:'+state.title);
   return {answers:{relevant:{noul:state.title==='match'?.99:.01},other:{noul:.99},specific:{noul:.99}}};
  }
  return {answers:Object.fromEntries(Object.keys(questions).map(k=>[k,{noul:.99}]))};
 };
 let release;
 const hold=new Promise(r=>{release=r;});
 f.smart.content=async c=>{
  trace.push('read:'+c.title);
  if(c.title==='teaser')await hold;
  if(c.title==='unavailable')throw new Error('HTTP 403');
  const body='This article documents verified tiiny pocket feedback.';
  return {title:c.title,url:c.url,blocks:[body],raw:Buffer.from(body),extension:'txt'};
 };
 const review=f.smart.review.bind(f.smart);
 f.smart.review=async(...args)=>{
  const item=args[3];trace.push('review:'+item.title);
  if(item.title==='match'){
   assert.ok(trace.includes('read:teaser'));release();
  }
  return review(...args);
 };
 const sub=await f.post('projects/save',{name:'Beat',spec:{feeds:[feed],keywords:'tiiny pocket',interval:30}});
 await f.finish(sub.id);
 const run=f.smart.subscription(sub.id).lastStats;
 assert.equal(run.accepted,2);assert.equal(run.filtered,1);assert.equal(run.failed,1);
 assert.match(run.details.filtered[0].reason,/摘要初筛/);
 assert.equal(trace.includes('read:sports'),false);
 assert.deepEqual(trace.filter(k=>k.startsWith('review:')),['review:match','review:teaser']);
 assert.ok(trace.indexOf('preview:teaser')<trace.indexOf('read:teaser'));
 for(const doc of f.desk.db.documents)assert.ok(doc.smartMatches[sub.id].evidence.some(q=>doc.paragraphs[0].text.includes(q.quote)));
});

test('preview safeguards keep explicit subject mentions, search hits and incomplete teasers eligible for a full read',async()=>{
 const {screenFeedPreview}=await import('../rss-screening.mjs');
 const context={key:['v1'],focus:'Jacky Jie Cai Liang'};
 let calls=0;
 const negative=async()=>{calls++;return {answers:{relevant:{noul:.01},other:{noul:.99},specific:{noul:.99}}};};
 const long='The article describes the new schedule for an international football championship and lists the dates of each of the regional qualifying matches.';
 for(const [summary,searchHit,priority] of [[long,true,'uncertain'],[long+'…',false,'uncertain'],['Updates',false,'uncertain'],[long+' Jacky Jie Cai Liang',false,'high'],[long,false,'unrelated']]){
  const item={url:'https://news.example.org/news',title:'Today',entry:{contentSnippet:summary},searchHit};
  await screenFeedPreview(item,context,negative);
  assert.equal(item.preview.priority,priority);
  const before=calls;
  await screenFeedPreview(item,context,negative);
  assert.equal(calls,before,'a resumed queue reuses the stored judgment');
  item.entry.contentSnippet+=' Updated.';
  await screenFeedPreview(item,context,negative);
  assert.equal(calls,before+1,'changed metadata receives a fresh decision');
 }
});

test('a cached plan and its classification labels cannot narrow the saved topic or veto a sourced match',async t=>{
 const f=await fixture(t);
 const focus='Tesla SpaceX acquisition';
 const project=await f.smart.save({name:focus,spec:{keywords:focus,sites:['https://news.example.org'],interval:60},enabled:false});
 const s=f.smart.subscription(project.id);
 s.plan={...basePlan,rules:'Only a completed acquisition counts',labels:[{name:'Completed',description:'The merger must have closed'}]};
 const text='Tesla and SpaceX ended merger talks after disagreeing over the valuation.';
 const url='https://news.example.org/one';
 f.smart.channels.site=async()=>[{url,title:'Talks ended'}];
 f.smart.readCandidate=async()=>({url,title:'Talks ended',blocks:[text],raw:Buffer.from(text),extension:'txt'});
 let classified=false;
 f.smart.llm=async(_cfg,messages)=>{
  const request=JSON.parse(messages[1].content);
  assert.equal(request.rules.relevant,focus);
  assert.deepEqual(request.optionalLabelNames,['Completed']);
  assert.ok(!JSON.stringify(request).includes('must have closed'));
  classified=true;
  return JSON.stringify({matches:true,labels:[],reason:'Negotiations ended',summary:text,evidence:[{paragraphId:'p1',quote:text}]});
 };
 await f.smart.toggle(s.id,true);
 await f.smart.run(s.id).promise;
 assert.ok(classified);
 assert.equal(s.lastStats.accepted,1);
 assert.deepEqual(f.desk.db.documents[0].smartMatches[s.id].labels,[]);
 const {questions}=f.requests.find(r=>r.url==='/v1/systemone').payload;
 assert.ok(questions.relevant.instructions.includes(focus));
 assert.ok(!JSON.stringify(questions).includes('completed acquisition'));
});

test('active collections expose live counters and revalidate repeat articles before reusing a review',async t=>{
 const f=await fixture(t);
 const sub=await f.create({prompt:'Follow pocket computer reviews',enabled:false});
 const project=f.smart.subscription(sub.id),urls=['https://news.example.org/a','https://news.example.org/b'];
 f.smart.channels.site=async()=>urls.map(url=>({url,title:url}));
 let tag='"v1"',body='A first-hand pocket computer review.';
 const requests=[];
 f.desk.fetcher=async(url,{validator}={})=>{
  requests.push({url,validator});
  if(validator?.etag===tag)return {url,notModified:true};
  return {url,etag:tag,type:'text/plain',text:body,bytes:Buffer.from(body)};
 };
 const review=f.smart.review.bind(f.smart);
 let reached,release;
 const second=new Promise(resolve=>{reached=resolve;});
 const hold=new Promise(resolve=>{release=resolve;});
 f.smart.review=async(...args)=>{
  if(args[3].url===urls[1]){reached();await hold;}
  return review(...args);
 };
 await f.smart.toggle(sub.id,true);
 const job=f.smart.run(sub.id),first=f.smart.publicSubscription(project).currentRun;
 assert.equal(first.processed,0);
 await second;
 const live=f.smart.publicSubscription(project).currentRun;
 release();await job.promise;
 assert.deepEqual([live.id,live.candidates,live.processed,live.pending,live.accepted],[first.id,2,1,1,1]);
 assert.equal(project.history[0].id,first.id);
 assert.equal(f.smart.publicSubscription(project).currentRun,undefined);
 const calls=f.reviewCalls;
 await f.smart.run(sub.id).promise;
 assert.equal(requests.at(-1).validator.etag,tag);
 assert.equal(f.reviewCalls,calls);
 assert.equal(project.lastStats.cacheHits,2);
 assert.equal(project.lastStats.unchanged,2);
 assert.notEqual(project.lastStats.id,first.id);
 tag='"v2"';body+=' A new finding.';
 await f.smart.run(sub.id).promise;
 assert.equal(project.lastStats.updated,2);
 assert.equal(f.reviewCalls,calls+2);
});

test('retrying a project creation keeps the original project, source and collection round',async t=>{
 const f=await fixture(t);
 const payload={requestId:crypto.randomUUID(),name:'Tesla acquisition',collectionMode:'once',
  spec:{keywords:'Tesla acquisition',interval:60,sites:['https://news.example.org/']}};
 const [first,again]=await Promise.all([f.post('projects/save',payload),f.post('projects/save',payload)]);
 assert.equal(again.id,first.id);
 await f.finish(first.id);
 const before=f.smart.subscription(first.id).history.map(r=>r.id);
 assert.equal(before.length,1);
 const previous=await f.post('projects/save',payload);
 assert.equal(previous.id,first.id);
 assert.deepEqual(f.smart.subscription(first.id).history.map(r=>r.id),before);
 assert.equal(f.desk.db.smartSubscriptions.filter(s=>s.requestId===payload.requestId).length,1);
 assert.equal(f.desk.db.sources.filter(s=>s.id===first.sourceId).length,1);
});

test('fast projects use supplied snippets, cache decisions and fetch the article on open',async t=>{
 const f=await fixture(t),seen=[];
 const feed='https://news.example.org/rss';
 const sample=(title,id,contentSnippet)=>({title,url:'https://news.example.org/'+id,feedURL:feed,entry:{contentSnippet}});
 const entries=[sample('G20 summit opens','one','Sports results'),sample('Sports results','two','The summit opens'),sample('','three','G20 summit opens')];
 f.smart.channels.feed=async()=>structuredClone(entries);
 let reads=0;
 f.smart.readCandidate=async()=>{reads++;throw Error('unexpected full read')};
 f.smart.jev=async(_,state)=>{
  seen.push(state);return {answers:{relevant:{noul:state.title.startsWith('G20')?.97:.03}}};
 };
 const spec={feeds:[feed],interval:30,keywords:'G20 summit',screeningMode:'title'};
 const {id}=await f.post('projects/save',{name:'G20',spec,collectionMode:'once'});
 await f.finish(id);
 const s=f.smart.subscription(id);
 assert.equal(s.spec.screeningMode,'title');
 assert.equal(s.lastStats.accepted,1,s.error);assert.equal(s.lastStats.filtered,2);
 assert.equal(reads,0);assert.equal(f.modelCalls,1);
 assert.deepEqual(seen,[{title:'G20 summit opens',content:'Sports results'},{title:'Sports results',content:'The summit opens'}]);
 const doc=f.desk.db.documents[0];
 assert.equal(doc.pendingFullText,true);assert.equal(doc.kind,'rss');
 assert.equal(doc.paragraphs.length,0);
 await f.smart.run(id).promise;
 assert.equal(seen.length,2);assert.equal(f.desk.db.documents.length,1);
 f.desk.fetcher=async url=>({type:'text/html',url,text:'<html><body><article><h1>Summit</h1><p>'+'Leaders debated trade agreements at the summit. '.repeat(10)+'</p></article></body></html>'});
 const resolved=await f.post('articles/resolve',{documentId:doc.id});
 assert.equal(resolved.status,'full',resolved.error);assert.ok(resolved.document.smartMatches[id]);assert.equal(doc.pendingFullText,false);
 await f.post('projects/save',{name:'G20',id,spec:{...spec,screeningMode:'full'},collectionMode:'once'});
 await f.smart.run(id).promise;
 assert.ok(reads>0,'switching to full must not reuse title-only results');
});

test('excluding a failed article survives restart, skips review across projects and preserves distinct links',async t=>{
 const f=await fixture(t),feed='https://news.example.org/rss';
 const row=(url,title)=>({title,url,feedURL:feed,entry:{contentSnippet:'Summit news'}});
 const root='https://news.example.org/story?edition=7';
 const spec={feeds:[feed],interval:30,keywords:'G20 summit',screeningMode:'title'};
 f.smart.channels.feed=async()=>[row(root+'&utm_source=test','G20')];
 f.smart.jev=async()=>({answers:{relevant:{noul:.97}}});
 const {id}=await f.post('projects/save',{name:'First',spec,collectionMode:'once'});
 await f.finish(id);
 const d=f.desk.db.documents[0];
 assert.equal(f.desk.state().documents[0].fullTextState,'pending');
 await f.post('documents/exclude-failed',{ids:[d.id]},400);
 f.desk.fetcher=async()=>{throw Error('HTTP 403')};
 await f.post('articles/resolve',{documentId:d.id});
 assert.equal(f.desk.state().documents[0].fullTextState,'failed');
 await f.post('documents/exclude-failed',{ids:[d.id,'invalid']},400);
 assert.ok(!d.deletedAt);
 await f.post('documents/exclude-failed',{ids:[d.id]});
 assert.ok(d.deletedAt);
 const {Desk}=await import('../core.mjs');
 const restored=await new Desk(f.dir).init();
 assert.ok(restored.articleExcluded(root+'#part'));
 assert.ok(!restored.articleExcluded(root+'1'));
 const seen=[];
 f.smart.jev=async(_,state)=>{seen.push(state.title);return {answers:{relevant:{noul:.03}}};};
 f.smart.channels.feed=async()=>[row(root+'&fbclid=xyz','Updated title'),row(root+'1','Sports')];
 const second=await f.post('projects/save',{name:'Second',spec,collectionMode:'once'});
 await f.finish(second.id);
 const result=f.smart.subscription(second.id).history[0];
 assert.deepEqual(seen,['Sports']);
 assert.equal(result.filtered,2);
 assert.ok(result.details.filtered.some(x=>x.excluded));
 let calls=0;
 f.smart.readCandidate=async()=>{calls++;throw Error('Unexpected read')};
 f.smart.channels.feed=async()=>[row(root,'New title')];
 const third=await f.post('projects/save',{name:'Full',spec:{...spec,screeningMode:'full'},collectionMode:'once'});
 await f.finish(third.id);
 assert.equal(f.smart.subscription(third.id).history[0].filtered,1);
 assert.equal(calls,0);assert.deepEqual(seen,['Sports']);
});

test('deleting a paused project keeps shared inbox articles and historical briefings',async t=>{
 const f=await fixture(t),db=f.desk.db;
 const create=name=>f.post('projects/save',{name,spec:{keywords:name,interval:30,feeds:['https://news.example.org/rss'],screeningMode:'title'},collectionMode:'once',enabled:false});
 const {id}=await create('G20 Summit'),other=await create('World news');
 const sourceId=f.smart.subscription(id).sourceId;
 const doc=await f.desk.addDocument({sourceId,title:'Summit',text:'Global summit coverage',url:'https://news.example.org/one',smartMatches:{[id]:{labels:[]},[other.id]:{labels:[]}}});
 db.briefingTasks.push({id:'linked',projectId:id,schedule:{enabled:true},nextRunAt:'2027-01-01'});
 db.briefingTasks.push({id:'both',projectIds:[id,other.id],projectId:'',days:14,status:'failed',error:'old failure',schedule:{frequency:'daily',time:'08:00'},nextRunAt:'2027-01-01'});
 db.reportDrafts=[{briefingId:'both'},{briefingId:'unrelated'}];
 db.reportEventMemory=[{projectId:'',projectIds:[id,other.id],key:'both'},{projectId:other.id,key:'only-other'}];
 db.reportNoteCache={both:'obsolete','only-other':'keep'};
 db.reports.push({id:'past',taskId:'linked',documentIds:[doc.id]});
 assert.equal(f.smart.subscription(id).enabled,false);
 await f.post('projects/delete',{id});
 const saved=JSON.parse(await readFile(join(f.dir,'desk.json'),'utf8'));
 assert.deepEqual(saved.smartSubscriptions.map(s=>s.id),[other.id]);
 assert.deepEqual(Object.keys(saved.documents.find(d=>d.id===doc.id).smartMatches),[other.id]);
 assert.equal(saved.briefingTasks.find(t=>t.id==='linked').schedule,null);
 const remaining=saved.briefingTasks.find(t=>t.id==='both');
 assert.deepEqual(remaining.projectIds,[other.id]);
 assert.equal(remaining.projectId,other.id);
 assert.equal(remaining.status,'waiting');
 assert.equal(remaining.schedule.frequency,'daily');
 assert.deepEqual(saved.reportDrafts.map(d=>d.briefingId),['unrelated']);
 assert.deepEqual(saved.reportNoteCache,{'only-other':'keep'});
 assert.deepEqual(saved.reports.find(r=>r.id==='past').documentIds,[doc.id]);
 await f.post('projects/delete',{id:other.id});
 assert.equal(db.briefingTasks.find(t=>t.id==='both').projectDeleted,true);
 assert.equal(db.briefingTasks.find(t=>t.id==='both').schedule,null);
 assert.deepEqual(db.reportNoteCache,{});
});

test('deleting during collection aborts the job and prevents rescheduling',async t=>{
 const f=await fixture(t);
 const sub=await f.create({name:'Active project',prompt:'每20分钟在指定网站检索产品体验'});
 if(!f.smart.active.has(sub.id))f.smart.run(sub.id);
 const active=f.smart.active.get(sub.id);
 await f.smart.removeProject(sub.id);
 assert.equal(active.controller.signal.aborted,true);
 assert.equal(f.smart.active.has(sub.id),false);
 assert.equal(f.desk.db.smartSubscriptions.some(s=>s.id===sub.id),false);
});

test('deleted inbox stories are filtered before title and full review and no longer inflate run links',async t=>{
 const f=await fixture(t),feed='https://news.example.org/rss';
 const spec={feeds:[feed],interval:30,keywords:'G20 summit',screeningMode:'title'};
 f.smart.channels.feed=async()=>['one','two'].map(key=>({title:'G20 '+key,url:'https://news.example.org/'+key,entry:{contentSnippet:'G20 summit'},feedURL:feed}));
 f.smart.jev=async()=>({answers:{relevant:{noul:.97}}});
 async function collect(name,mode='title'){
  const {id}=await f.post('projects/save',{name,spec:{...spec,screeningMode:mode},collectionMode:'once'});
  await f.finish(id);
  return f.smart.subscription(id).history[0];
 }
 const run=await collect('First');
 assert.equal(run.accepted,2);
 await f.post('documents/delete',{ids:[run.documentIds.accepted[0]]});
 const {runStories,liveRunNumbers}=await import('../public/smart-ui.js');
 const db=f.desk.state();
 assert.equal(runStories(db,{},run,'accepted').length,1);
 assert.match(liveRunNumbers(run,db,{}),/New<\/span> 1<\/button>.*Deleted<\/span> 1/);
 const next=await collect('Next');
 assert.equal(next.accepted,1);
 assert.equal(next.filtered,1);
 await f.post('documents/delete',{ids:[run.documentIds.accepted[1]]});
 const full=await collect('Full','full');
 assert.equal(full.filtered,2);
 assert.equal(full.accepted,0);
});

test('English intake filters website links before title scoring and rejects non-English bodies in full mode',async t=>{
 const f=await fixture(t),spec={keywords:'G20 summit',sites:['https://news.example.org/'],interval:30};
 const results=['G20 leaders gather at the summit in Miami','二十国集团峰会今天举行','Les dirigeants se réunissent pour le sommet du G20','El presidente anuncia una nueva política exterior'].map((title,i)=>({title,url:'https://news.example.org/'+i}));
 results.push({title:'G20 summit in Miami',url:'https://www.bbc.com/zhongwen/story'},{title:'Leaders gather in Miami for talks',language:'de',url:'https://news.example.org/5'});
 f.smart.channels.site=async()=>results;
 const seen=[];
 f.smart.jev=async(_,state)=>{seen.push(state.title);return {answers:{relevant:{noul:.98}}};};
 const fast=await f.post('projects/save',{name:'Fast English',spec:{...spec,screeningMode:'title'},collectionMode:'once'});
 await f.finish(fast.id);
 assert.deepEqual(seen,[results[0].title]);
 assert.equal(f.smart.subscription(fast.id).lastStats.accepted,1);
 f.smart.readCandidate=async c=>({title:c.title,url:c.url,blocks:['El presidente presentó un informe sobre la situación económica de los países participantes en la reunión internacional.']});
 const full=await f.post('projects/save',{name:'Full English',spec:{...spec,screeningMode:'full'},collectionMode:'once'});
 await f.finish(full.id);
 const stats=f.smart.subscription(full.id).lastStats;
 assert.equal(stats.accepted,0);
 assert.equal(stats.filtered,1);
 assert.equal(seen.length,1);
});

test('fast person focus admits name variants and only asks JEV about corroborated clues',async t=>{
 const f=await fixture(t),feed='https://news.example.org/rss',scores=[];
 const titles=['Jacky Liang in Brooklyn subway attack','Liang Jiecai subway attack','Jacky Jie Cai Liang update','Brooklyn subway attack prompts debate','Chip manufacturer Rodrigo Liang announces the launch of a new processor','The Fed holds rates'];
 f.smart.channels.feed=async()=>titles.map((title,i)=>({title,feedURL:feed,url:'https://news.example.org/'+i,entry:{contentSnippet:'Local news'}}));
 f.smart.llm=async()=>JSON.stringify({...basePlan,headline:{person:true},labels:[]});
 f.smart.jev=async(_,state)=>{scores.push(state.title);return {answers:{relevant:{noul:.88}}};};
 f.smart.readCandidate=async()=>assert.fail('No original read during headline admission');
 const {id}=await f.post('projects/save',{name:'New',collectionMode:'once',spec:{keywords:'Jacky Jie Cai Liang',screeningMode:'title',feeds:[feed]}});
 await f.finish(id);
 assert.deepEqual(scores,[titles[3]]);
 assert.equal(f.smart.subscription(id).lastStats.accepted,4);
 assert.equal(f.smart.subscription(id).lastStats.filtered,2);
});

test('precise screening uses direct evidence and sends ambiguous articles to review',async t=>{
 const f=await fixture(t),feed='https://news.example.org/rss';
 f.smart.channels.feed=async()=>['Jacky Liang case update','Local news in Brooklyn'].map((title,i)=>({title,feedURL:feed,url:'https://news.example.org/'+i}));
 f.smart.compile=async()=>({...basePlan,labels:[],headline:{person:true}});
 f.smart.jev=async()=>({answers:{relevant:{noul:.93}}});
 f.smart.readCandidate=async c=>({title:c.title,url:c.url,blocks:['The case of Jacky Liang prompted a public response in Brooklyn.'],raw:Buffer.from(c.title),extension:'txt'});
 const reviews=[];
 f.smart.review=async(s,p,config,item)=>{reviews.push(item.title);return {rejection:'unclear identity'}};
 const {id}=await f.post('projects/save',{name:'New',collectionMode:'once',spec:{keywords:'Jacky Liang',screeningMode:'full',feeds:[feed]}});
 await f.finish(id);
 assert.deepEqual(reviews,['Local news in Brooklyn']);
 assert.equal(f.smart.subscription(id).lastStats.accepted,1);
 assert.match(f.desk.db.documents[0].smartMatches[id].evidence[0].quote,/Jacky Liang/);
});

test('fast cold start uses snippets as clues, respects global name variants and never opens articles',async t=>{
 const f=await fixture(t),feed='https://news.example.org/rss',seen=[];
 const entries=['Brooklyn subway attack aftermath','New York trial begins','Jacky Liang issues statement','Rodrigo Liang joins chipmaker'].map((title,i)=>({title,url:'https://news.example.org/'+i,feedURL:feed,entry:{}}));
 entries[1].entry.contentSnippet='Jacky Jie Cai Liang was injured in an incident in New York.';
 f.smart.channels.feed=async()=>structuredClone(entries);
 f.smart.compile=async()=>({...basePlan,labels:[],headline:{person:true}});
 f.smart.jev=async(_,state)=>{seen.push(state);return {answers:{relevant:{noul:.84}}};};
 f.smart.readCandidate=async()=>assert.fail('Unexpected full text request');
 const {id}=await f.post('projects/save',{name:'Person',collectionMode:'once',spec:{keywords:'Jacky Jie Cai Liang',region:'全球',screeningMode:'title',feeds:[feed]}});
 await f.finish(id);
 const p=f.smart.subscription(id);
 assert.ok(seen.some(row=>row.content===entries[1].entry.contentSnippet));
 assert.equal(seen.length,1);
 assert.equal(p.lastStats.accepted,2);
 entries[1].entry.contentSnippet='Jacky Jie Cai Liang was hurt in a Brooklyn subway attack.';
 await f.smart.run(id).promise;
 assert.ok(seen.some(row=>row.title===entries[0].title));
 assert.ok(!seen.some(row=>row.title===entries[2].title||row.title===entries[3].title));
 assert.equal(f.modelCalls,0);
});

test('event clues use the current project and cannot bypass geographical restrictions',async()=>{
 const {headlinePolicy}=await import('../headline-screening.mjs');
 const s={spec:{keywords:'Jacky Jie Cai Liang',region:'Canada'}},plan={headline:{person:true}};
 const history=[{title:'Jacky Liang and the Brooklyn subway attack'}];
 assert.equal(headlinePolicy(s,plan,[]).classify('Jacky Liang update'),'review');
 assert.equal(headlinePolicy(s,plan,[]).classify('Brooklyn subway attack hearing'),'reject');
 assert.equal(headlinePolicy(s,plan,[],history).classify('Brooklyn subway attack hearing'),'review');
});

test('missing project focus cannot save, overwrite a rule or resume a blank project',async t=>{
 const f=await fixture(t);
 const save=spec=>f.smart.handle('/api/projects/save',{name:'Jacky Jie Cai Liang',enabled:false,spec});
 const spec={feeds:['https://news.example.org/rss'],interval:30};
 const before=f.desk.db.smartSubscriptions.length;
 for(const screeningMode of ['title','full'])for(const keywords of [undefined,'',' \n\t　',[]]){
  await assert.rejects(save({...spec,screeningMode,keywords}),/请填写关键词或具体需求/);
 }
 assert.equal(f.desk.db.smartSubscriptions.length,before);
 const {id}=await save({...spec,keywords:' Jacky Liang '});
 const p=f.smart.subscription(id);
 await assert.rejects(f.smart.save({id,name:p.name,spec:{...spec,keywords:'  '}}),/请填写关键词/);
 assert.equal(p.spec.keywords,'Jacky Liang');
 p.spec.keywords='';
 await assert.rejects(f.smart.toggle(id,true),/请先编辑项目/);
 assert.throws(()=>f.smart.run(id,{resumeOnly:true}),/请先编辑项目/);
 assert.equal(p.enabled,false);
});

test('publisher discovery deduplicates RSS and falls back to the feed if the official site fails',async t=>{
 const f=await fixture(t),feed='https://feeds.bbci.co.uk/news/world/rss.xml';
 const title='Jacky Liang and the Brooklyn subway case',url='https://www.bbc.com/news/articles/c123';
 f.smart.channels.feed=async()=>[{url,title,feedURL:feed,entry:{contentSnippet:'Original feed description'}}];
 f.smart.compile=async()=>({...basePlan,labels:[],queries:['Jacky Liang'],includeDomains:[]});
 const requests=[];
 f.desk.fetcher=async url=>{
  requests.push(url);
  return {url,text:url.includes('sitemap')?'<urlset></urlset>':url.includes('/search?')?
   ['c123','c456'].map(id=>'<main><a href="/news/articles/'+id+'"><h2>'+title+'</h2></a></main>').join(''):
   '<html><head><meta property="article:published_time" content="2026-11-09"></head></html>'};
 };
 const create=async publisherSearch=>{
  const {id}=await f.post('projects/save',{name:'Test',collectionMode:'once',spec:{keywords:'Jacky Liang',screeningMode:'title',feeds:[feed],publisherSearch}});
  await f.finish(id);
  return f.smart.subscription(id).history[0];
 };
 assert.equal((await create(false)).candidates,1);
 assert.equal(requests.length,0);
 const dual=await create(true);
 assert.equal(dual.candidates,2);
 assert.equal(dual.channels.find(x=>x.publishers).publishers[0].site,2);
 assert.ok(requests.length>0&&requests.every(url=>['www.bbc.com','www.bbc.co.uk'].includes(new URL(url).hostname)));
 f.desk.fetcher=async()=>{throw Error('HTTP 429')};
 const limited=await create(true);
 assert.equal(limited.candidates,1);
 assert.match(limited.channelErrors.join(' '),/429/);
 assert.deepEqual(limited.channels.map(c=>c.channel),[feed,'官网搜索与新闻索引']);
});

test('deep publisher search runs once per plan, not on manual reruns, scheduled retries or interval edits',async t=>{
 const f=await fixture(t);
 const spec={keywords:'G20 summit',interval:60,feeds:['https://feeds.bbci.co.uk/news/world/rss.xml']};
 const queries=['G20 agenda','G20 trade','G20 policy','G20 declaration'];
 f.smart.compile=async()=>({...basePlan,queries,includeDomains:[],labels:[]});
 f.smart.channels.feed=async()=>[];
 let partial=false;
 f.desk.fetcher=async url=>{
  if(url.includes('sitemap')){
   if(partial)throw Error('HTTP 503');
   return {url,text:'<urlset></urlset>'};
  }
  if(url.includes('/search?')){
   const params=new URL(url).searchParams;
   const id=(queries.indexOf(params.get('q'))+1)+'p'+params.get('page');
   return {url,text:'<main><a href="/news/articles/'+id+'"><h2>G20 summit trade talks and policy decisions</h2></a></main>'};
  }
  // Undated pages exercise discovery without sending stories to the screener.
  return {url,text:'<html></html>'};
 };
 const pages=async id=>{
  await f.finish(id);
  return f.smart.subscription(id).history[0].channels.find(c=>c.publishers).publishers[0].pages;
 };
 const create=async collectionMode=>(await f.post('projects/save',{name:'G20',collectionMode,spec})).id;
 const once=await create('once');
 assert.equal(await pages(once),50);
 await f.smart.run(once).promise;
 assert.equal(await pages(once),6);
 partial=true;
 const id=await create('scheduled');
 assert.equal(await pages(id),50);
 partial=false;
 f.clock=new Date(f.smart.subscription(id).nextRunAt);
 await f.smart.tick();
 assert.equal(await pages(id),6);
 f.clock=new Date(f.smart.subscription(id).nextRunAt);
 await f.smart.tick();
 assert.equal(await pages(id),1);
 await f.post('projects/save',{id,name:'G20',spec:{...spec,interval:120}});
 assert.equal(await pages(id),1);
 await f.post('projects/save',{id,name:'G20',spec:{...spec,keywords:'G20 finance'}});
 assert.equal(await pages(id),50);
});

test('low scores require scoped body evidence, keep ordinary fast matches cheap and reuse stored decisions',async t=>{
 const f=await fixture(t),feed='https://news.example.org/rss',fetched=[],calls=[];
 const spec={feeds:[feed],screeningMode:'title',keywords:'G20 summit'};
 f.smart.compile=async()=>({...basePlan,headline:{events:[],clues:{events:['g20 summit']}}});
 const row=(id,title,snippet='')=>({url:'https://news.example.org/'+id,title,feedURL:feed,entry:{contentSnippet:snippet}});
 const input=[row(1,'G20 summit trade talks'),row(2,'Top business stories','Today the G20 summit got underway'),row(3,'G20 summit in a fictional film'),row(4,'A mountain summit opens to visitors')];
 f.smart.channels.feed=async()=>structuredClone(input);
 f.smart.jev=async(_,state)=>({answers:{relevant:{noul:state.title===input[0].title?.91:.02}}});
 f.smart.readCandidate=async c=>{
  fetched.push(c.url);
  const text=c.url.endsWith('2')?'The leaders met at the G20 summit to negotiate a deal on global commerce.':'The actors were making a fictional movie about an imaginary event.';
  return {url:c.url,title:c.title,raw:Buffer.from(text),extension:'txt',blocks:[text]};
 };
 f.smart.llm=async(_,messages)=>{
  const {articles}=JSON.parse(messages[1].content);
  calls.push(articles);
  return JSON.stringify(Object.fromEntries(articles.map(a=>[a.id,a.title===input[1].title?a.paragraphs[0].id:null])));
 };
 const {id}=await f.post('projects/save',{name:'Summit',spec,collectionMode:'once'});
 await f.finish(id);
 const run=f.smart.subscription(id).history[0];
 assert.equal(run.accepted,2,JSON.stringify(run.details.failed));assert.equal(run.filtered,2);
 assert.deepEqual(fetched.sort(),[input[1].url,input[2].url]);
 const doc=f.desk.db.documents.find(d=>d.url===input[1].url);
 assert.equal(doc.kind,'web');assert.ok(!doc.pendingFullText);
 assert.equal(doc.smartMatches[id].clue,'events');
 assert.equal(doc.smartMatches[id].evidence[0].quote,doc.paragraphs[0].text);
 assert.equal(doc.smartMatches[id].evidence[0].paragraphId,doc.paragraphs[0].id);
 assert.ok(f.desk.db.documents.find(d=>d.url===input[0].url).pendingFullText);
 assert.equal(calls.length,1);
 await f.smart.run(id).promise;
 assert.equal(fetched.length,2);assert.equal(calls.length,1);
 assert.equal(f.smart.subscription(id).history[0].unchanged,4);
 const other=await f.post('projects/save',{name:'Another',spec,collectionMode:'once'});
 await f.finish(other.id);
 assert.equal(fetched.filter(url=>url===doc.url).length,1);
 assert.equal(f.desk.db.documents.filter(d=>!d.readerOnly&&d.url===doc.url).length,1);
 assert.ok(doc.smartMatches[id]&&doc.smartMatches[other.id]);
});
test('a low-score review cannot cite a different article and must not accept a missing verdict',async t=>{
 const f=await fixture(t),items=['a','b','c'].map(x=>({item:{url:'https://news.example.org/'+x,title:x},paragraphs:[{id:'p1',text:'A report from '+x}]}));
 f.smart.llm=async()=>JSON.stringify({d1:'d2-p1',d2:'d2-p1'});
 const verdicts=await f.smart.verifyClues({name:'Test'},{criteria:{}},{},items,new AbortController().signal);
 assert.ok(verdicts[0].error&&verdicts[2].error);
 assert.deepEqual(verdicts[1].evidence,[{paragraphId:'p1',quote:'A report from b',originURL:items[1].item.url}]);
});
test('quick review repairs broken model output once under the same deadline and respects cancellation',async t=>{
 const f=await fixture(t);
 const items=[{item:{title:'A report',url:'https://news.example.org/story'},paragraphs:[{id:'p1',text:'The council voted on the proposal.'}]}];
 const verify=signal=>f.smart.verifyClues({name:'Test'},{criteria:{}},{},items,signal);
 for(const first of ['{"d1":',Object.assign(new Error('truncated'),{code:'MODEL_OUTPUT_TRUNCATED'})]){
  const attempts=[];
  f.smart.llm=async(config,messages,{signal})=>{
   attempts.push({budget:config.maxTokens,content:messages[1].content,signal});
   if(attempts.length>1)return '{"d1":"d1-p1"}';
   if(first instanceof Error)throw first;
   return first;
  };
  const [verdict]=await verify(new AbortController().signal);
  assert.equal(verdict.evidence[0].paragraphId,'p1');
  assert.deepEqual(attempts.map(a=>a.budget),[112,224]);
  assert.equal(attempts[0].signal,attempts[1].signal);
  assert.equal(attempts[0].content,attempts[1].content);
 }
 let calls=0;
 f.smart.llm=async()=>{calls++;return '{';};
 await assert.rejects(verify(),/有效的任务数据/);
 assert.equal(calls,2);
 const controller=new AbortController();
 f.smart.llm=async()=>{calls++;controller.abort();return '{';};
 await assert.rejects(verify(controller.signal),{name:'AbortError'});
 assert.equal(calls,3);
 f.smart.llm=async()=>{calls++;throw new Error('HTTP 403');};
 await assert.rejects(verify(),/HTTP 403/);
 assert.equal(calls,4);
});
test('excluded, expired and non-English bodies are not sent for a relevance verdict',async t=>{
 const f=await fixture(t),feed='https://news.example.org/rss';
 f.smart.compile=async()=>({...basePlan,headline:{clues:{products:['delta 42']}}});
 f.smart.jev=async()=>({answers:{relevant:{noul:.2}}});
 f.smart.channels.feed=async()=>['blocked','expired','foreign'].map(id=>({title:'Testing the new Delta 42 model',url:'https://news.example.org/'+id,feedURL:feed,entry:{}}));
 f.smart.readCandidate=async c=>({title:c.title,url:c.url,publishedAt:c.url.endsWith('expired')?'2020-01-01':'',blocks:[c.url.endsWith('foreign')?'这篇新闻使用中文撰写，不应该入箱。':'This news story covers the launch of the Delta 42 model.']});
 const excluded=f.desk.articleExcluded.bind(f.desk);
 f.desk.articleExcluded=url=>url.endsWith('blocked')||excluded(url);
 const {id}=await f.post('projects/save',{name:'Launch',collectionMode:'once',spec:{feeds:[feed],keywords:'Delta 42',screeningMode:'title'}});
 await f.finish(id);
 const r=f.smart.subscription(id).history[0];
 assert.equal(r.filtered,3);assert.equal(r.failed,0);assert.equal(f.modelCalls,0);
 assert.ok(r.details.filtered.some(x=>x.excluded));
 assert.ok(r.details.filtered.some(x=>x.reason.includes('时间范围')));
 assert.ok(r.details.filtered.some(x=>x.reason.includes('英文')));
});
test('a repeat collection upgrades an older fast plan from refreshed publisher clues',async t=>{
 const f=await fixture(t);
 const {id}=await f.post('projects/save',{name:'Test',enabled:false,spec:{keywords:'Flooding in Brooklyn',screeningMode:'title',interval:60,feeds:['https://news.example.org/rss']}});
 const s=f.smart.subscription(id);
 s.plan={...basePlan,queries:['flooding'],headline:{person:false,aliases:[],anchors:['brooklyn']}};
 f.smart.channels.feed=async()=>[];
 let calls=0;
 f.smart.llm=async()=>{calls++;return JSON.stringify({...basePlan,headline:{...s.plan.headline,clues:{places:['Brooklyn'],actions:['Flooding'],invented:['test']}}});};
 await f.smart.toggle(id,true);
 await f.smart.run(id).promise;
 assert.equal(calls,1);
 assert.deepEqual(s.plan.queries,['flooding']);
 assert.deepEqual(s.plan.headline.clues,{places:['brooklyn'],actions:['flooding']});
 assert.deepEqual(s.plan.headline.anchors,['brooklyn']);
});

test('a reviewed article completes a pending headline in another project without a second download',async t=>{
 const f=await fixture(t),feed='https://news.example.org/rss',url='https://news.example.org/review';
 const spec={feeds:[feed],screeningMode:'title',keywords:'Riverside flooding'};
 f.smart.compile=async()=>({...basePlan,headline:{clues:{places:['riverside'],actions:['flooding']}}});
 f.smart.channels.feed=async()=>[{title:'A day of flooding in Riverside',url,feedURL:feed,entry:{}}];
 f.smart.jev=async()=>({answers:{relevant:{noul:.96}}});
 const first=await f.post('projects/save',{name:'Headlines',spec,collectionMode:'once'});
 await f.finish(first.id);
 const doc=f.desk.db.documents.find(d=>d.url===url);
 assert.ok(doc.pendingFullText);
 let reads=0;
 const text='The flooding in Riverside caused schools and local businesses to close this morning.';
 f.smart.jev=async()=>({answers:{relevant:{noul:.1}}});
 f.smart.readCandidate=async c=>{
  reads++;
  return {url,title:c.title,raw:Buffer.from(text),extension:'txt',blocks:[text]};
 };
 f.smart.llm=async()=>JSON.stringify({d1:'d1-p1'});
 const second=await f.post('projects/save',{name:'Local flood',spec,collectionMode:'once'});
 await f.finish(second.id);
 assert.equal(reads,1);
 assert.equal(f.smart.subscription(second.id).history[0].accepted,1);
 assert.equal(doc.pendingFullText,false);
 const full=f.desk.db.documents.find(d=>d.id===doc.fullTextId);
 assert.ok(full.readerOnly&&full.smartMatches[first.id]&&full.smartMatches[second.id]);
 assert.deepEqual(full.smartMatches[second.id].evidence,[{paragraphId:'p1',quote:text,originURL:url}]);
 assert.equal(f.desk.db.documents.filter(d=>!d.readerOnly&&d.url===url).length,1);
});

test('fast summit review rejects a travel aside even if the model cites it, but retains direct negotiations in the same batch',async t=>{
 const f=await fixture(t),feed='https://news.example.org/rss',keywords='G20 Summit 2026';
 const earthquake='At least 62 killed in strong earthquake in China';
 const deal='Trade negotiations enter final round';
 const travel='China’s president, who is in Miami for the G20 summit meeting, instructed rescue teams to search for survivors under the debris.';
 const talks='Leaders at the G20 summit negotiated a trade agreement and pledged to end tariffs on agricultural goods.';
 const rows=[
  {url:'https://news.example.org/earthquake',title:earthquake,feedURL:feed,entry:{contentSnippet:travel}},
  {url:'https://news.example.org/deal',title:deal,feedURL:feed,entry:{contentSnippet:talks}}
 ];
 const reads=[],batches=[];
 f.smart.compile=async()=>({...basePlan,queries:[keywords],rules:keywords,headline:{clues:{events:['g20 summit']}}});
 f.smart.channels.feed=async()=>structuredClone(rows);
 f.smart.jev=async()=>({answers:{relevant:{noul:.57}}});
 f.smart.readCandidate=async c=>{
  reads.push(c.url);
  const blocks=c.title===earthquake?['A strong earthquake struck a rural community and destroyed dozens of homes.',travel]:[talks];
  return {url:c.url,title:c.title,raw:Buffer.from(blocks.join('\n\n')),extension:'txt',blocks};
 };
 f.smart.llm=async(_,messages)=>{
  const {articles}=JSON.parse(messages[1].content);
  batches.push(articles.map(a=>a.title));
  // Both citations are genuine, but the first only establishes the president's whereabouts.
  return JSON.stringify(Object.fromEntries(articles.map(a=>[a.id,a.paragraphs.find(p=>p.text.includes('G20')).id])));
 };
 const {id}=await f.post('projects/save',{name:keywords,spec:{feeds:[feed],keywords,screeningMode:'title'},collectionMode:'once'});
 await f.finish(id);
 const run=f.smart.subscription(id).history[0];
 assert.equal(run.failed,0,JSON.stringify(run.details.failed));
 assert.deepEqual(reads.sort(),rows.map(r=>r.url).sort());
 assert.equal(batches.length,1);
 assert.deepEqual(batches[0].sort(),[earthquake,deal].sort());
 assert.equal(run.filtered,1);
 assert.equal(run.details.filtered[0].url,rows[0].url);
 assert.match(run.details.filtered[0].reason,/背景|行程/);
 assert.equal(run.accepted,1);
 assert.ok(!f.desk.db.documents.some(d=>d.url===rows[0].url));
 const story=f.desk.db.documents.find(d=>d.url===rows[1].url);
 assert.equal(story.smartMatches[id].evidence[0].quote,talks);
 await f.smart.run(id).promise;
 assert.equal(f.smart.subscription(id).history[0].unchanged,2);
 assert.equal(reads.length,2);
 assert.equal(batches.length,1);
});

test('a timed-out fast review batch does not block the rest of the candidate queue',async t=>{
 const f=await fixture(t),feed='https://news.example.org/rss';
 const rows=[
  {title:'The summit opens with trade talks',url:'https://news.example.org/a',searchHit:true,
   entry:{contentSnippet:'Leaders are negotiating at the G20 summit.'}},
  {title:'More developments at the conference',url:'https://news.example.org/b',
   entry:{contentSnippet:'Leaders are negotiating at the G20 summit.'}},
  {title:'The football team wins the league',url:'https://news.example.org/sports',entry:{}}
 ];
 f.smart.channels.feed=async()=>structuredClone(rows);
 f.smart.compile=async()=>({...basePlan,headline:{clues:{events:['G20 summit']}}});
 f.smart.jev=async(_,state)=>({answers:{relevant:{noul:state.title===rows[1].title?.9:.1}}});
 f.smart.readCandidate=async candidate=>({
  title:candidate.title,url:candidate.url,raw:Buffer.from(candidate.title),extension:'txt',
  blocks:['At the G20 summit, national leaders agreed on new terms for agricultural exports.']
 });
 f.smart.verifyClues=async()=>{throw new DOMException('The operation was aborted due to timeout','TimeoutError');};
 const {id}=await f.post('projects/save',{name:'Fast summit',collectionMode:'once',
  spec:{feeds:[feed],keywords:'G20 summit',screeningMode:'title'}});
 await f.finish(id);
 const run=f.smart.subscription(id).history[0];
 assert.equal(run.accepted,1);
 assert.equal(run.filtered,1);
 assert.equal(run.failed,1);
 assert.equal(run.pending??0,0);
 assert.match(run.details.failed[0].reason,/timed out/);
 assert.ok(run.details.failed[0].archiveKey);
 assert.equal(f.desk.db.documents.find(d=>d.url===rows[0].url),undefined);
 assert.ok(f.desk.db.documents.find(d=>d.url===rows[1].url));
});

test('new collection waits for an already running story summary before using the model',async t=>{
 const f=await fixture(t);
 let finishSummary;
 const summary=f.workflow.runModel('summary',()=>new Promise(resolve=>{finishSummary=resolve;}));
 await Promise.resolve();
 let planned=false;
 f.smart.compile=async()=>{planned=true;return basePlan;};
 const {id}=await f.post('projects/save',{name:'Wait for summary',collectionMode:'once',
  spec:{sites:['https://news.example.org/'],keywords:'tiiny pocket'}});
 const active=f.smart.active.get(id);
 try{
  assert.equal(active.job.progress,'Waiting for the current model request to finish');
  assert.equal(planned,false);
 }finally{
  finishSummary();
  await summary;
  await active.job.promise;
 }
 assert.equal(planned,true);
});
