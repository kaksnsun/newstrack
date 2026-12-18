import assert from 'node:assert/strict';
import test from 'node:test';
import {once} from 'node:events';
import http from 'node:http';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../server.mjs';
import {Desk} from '../core.mjs';
import {migrateProjects,projectSpec} from '../projects.mjs';
import {CATALOG} from '../catalog.mjs';

test('all built-in feeds preserve the independent custom RSS and website selections',()=>{
 const builtIns=CATALOG.filter(m=>m.type==='rss').map(m=>m.url);
 const custom=Array.from({length:40},(_,i)=>'https://press.example/rss/'+i);
 const sites=Array.from({length:40},(_,i)=>'https://press.example/site/'+i);
 const feeds=[...builtIns,...custom.slice(0,5)];
 const spec=projectSpec({interval:60,feeds,sites,publisherSearch:false});
 assert.deepEqual(spec.feeds,feeds);
 assert.deepEqual(spec.sites,sites);
 assert.equal(spec.publisherSearch,false);
 const mixed=[...custom,...builtIns];
 assert.deepEqual(projectSpec({interval:60,feeds:[...mixed,custom[1]+'#duplicate'],sites}).feeds,mixed);
 for(const field of ['feeds','sites']){
  const urls=field==='feeds'?mixed:sites;
  assert.throws(()=>projectSpec({interval:60,[field]:[...urls,'https://press.example/extra']}),/40/);
  assert.throws(()=>projectSpec({interval:60,[field]:[...urls,'file:///not-public']}),/HTTP/);
 }
});

test('migrating feeds preserves pause state, ownership, paragraph anchors and original bytes across restarts',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'projects-migrate-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const d=await new Desk(dir).init(),feed=await d.addSource({type:'rss',name:'Paper',url:'https://press.example/feed'});
 const doc=await d.addDocument({sourceId:feed.id,title:'Archive',text:'Original paragraph'});doc.read=true;doc.saved=true;
 feed.enabled=false;d.db.smartSubscriptions=[];await d.persist();await migrateProjects(d);
 d.db.projectSchema=1;
 Object.assign(d.db.smartSubscriptions[0],{archived:true,nextRunAt:'2026-01-01'});
 await d.persist();
 const again=await new Desk(dir).init();await migrateProjects(again);
 assert.equal('archived' in again.db.smartSubscriptions[0],false);
 assert.equal(again.db.smartSubscriptions[0].nextRunAt,'');
 assert.equal(again.db.smartSubscriptions[0].status,'paused');
 const [p]=again.db.smartSubscriptions;assert.equal(again.db.smartSubscriptions.length,1);assert.equal(p.enabled,false);assert.deepEqual(p.spec.feeds,[feed.url]);
 const [story]=again.db.documents;assert.equal(story.id,doc.id);assert.ok(story.read&&story.saved&&story.smartMatches[p.id]);assert.equal(story.paragraphs[0].id,'p1');
 assert.equal(await readFile(join(dir,'originals',doc.originalFile),'utf8'),'Original paragraph');
});

test('two concurrent projects share one story, independently verify regional evidence, and scope reports and maps',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'projects-run-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const requests=[],now=new Date('2026-11-30T05:00:00Z'),body='Beijing residents tested the pocket computer. The battery lasted a full day.';
 const server=http.createServer(async(req,res)=>{
  let text='';for await(const chunk of req)text+=chunk;const data=JSON.parse(text||'{}');requests.push({path:req.url,data});
  res.setHeader('Content-Type','application/json');
  if(req.url.endsWith('systemone')){
   const answers=Object.fromEntries(Object.keys(data.questions).map(k=>[k,{type:'noul',noul:data.state.content.includes('Football')?.02:.96}]));
   res.end(JSON.stringify({answers,model:'fixture'}));
  }else res.end(JSON.stringify({choices:[{message:{content:data.messages[0].content.includes('news citation verifier')?'{"edits":[]}':'Readers in Beijing tested the device [1].'},finish_reason:'stop'}]}));
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const endpoint='http://127.0.0.1:'+server.address().port,feed='https://press.example/feed.xml',origin='https://press.example';
 const fetcher=async url=>{
  const text=url===feed?'<rss version="2.0"><channel><title>Press</title>'+['tech','sport'].map(k=>`<item><title>${k}</title><link>${origin}/${k}</link><pubDate>Mon, 30 Nov 2026 03:00:00 GMT</pubDate></item>`).join('')+'</channel></rss>':url.endsWith('/sport')?'Football leagues outside the region.':body;
  return {url,type:url===feed?'application/rss+xml':'text/plain',text,bytes:Buffer.from(text)};
 };
 const llm=async(_,messages)=>{
  if(messages[0].content.includes('任务编译器'))return JSON.stringify({queries:['computers'],rules:'Only firsthand accounts in Beijing',schedule:{kind:'interval',minutes:99},labels:[],lookbackDays:7});
  return JSON.stringify({matches:true,labels:[],reason:'Tested in Beijing',summary:'Personal device test',evidence:[{paragraphId:'p1',quote:body.slice(0,17)}]});
 };
 const app=await createApp({dir,fetcher,autoSync:false,smartOptions:{llm,now:()=>now}});app.server.listen(0,'127.0.0.1');await once(app.server,'listening');t.after(()=>app.server.close());
 const url='http://127.0.0.1:'+app.server.address().port;
 async function post(path,input){const r=await fetch(url+'/api/'+path,{method:'POST',body:JSON.stringify(input)}),value=await r.json();assert.equal(r.status,200,JSON.stringify(value));return value;}
 await app.workflow.saveProfile({name:'fixture',model:'fixture',baseURL:endpoint+'/v1',isDefault:true});
 await app.smart.saveConnections({jev:{baseURL:endpoint+'/v1',model:'fixture'}});
 const spec={interval:20,region:'北京使用者',topics:['科技与科学'],keywords:'pocket',feeds:[feed]};
 const [first,second]=await Promise.all(['A','B'].map(name=>post('projects/save',{name,spec,enabled:false})));
 await Promise.all([first,second].map(p=>post('projects/toggle',{id:p.id,enabled:true})));
 const jobs=[first,second].map(p=>app.smart.run(p.id));await Promise.all(jobs.map(j=>j.promise));assert.deepEqual(jobs.map(j=>j.status),['completed','completed']);
 const [story]=app.desk.db.documents;assert.equal(app.desk.db.documents.length,1);assert.equal(story.sourceName,'Press');assert.deepEqual(Object.keys(story.smartMatches).sort(),[first.id,second.id].sort());
 for(const p of [first,second]){const match=story.smartMatches[p.id];assert.equal(story.id,match.documentId);assert.ok(story.paragraphs[0].text.includes(match.evidence[0].quote));assert.equal(app.smart.subscription(p.id).nextRunAt,'2026-11-30T05:20:00.000Z');assert.equal(app.smart.subscription(p.id).lastStats.filtered,1);}
 assert.ok(requests.find(r=>r.data.questions?.region&&r.data.questions.relevant.instructions.includes(spec.keywords)));assert.ok(!requests.some(r=>r.path==='/search'));
 const other=await post('projects/save',{name:'Other',spec,enabled:false});
 const unrelated=await app.desk.addDocument({sourceId:other.sourceId,text:'Paris holds a separate election.',title:'Other news',url:origin+'/paris',publishedAt:now,smartMatches:{[other.id]:{labels:[]}}});
 const r=await app.workflow.generateReport({date:'2026-11-30',projectId:first.id});await r.promise;assert.equal(r.status,'completed',r.error);
 assert.deepEqual(app.desk.db.reports[0].documentIds,[story.id]);assert.equal(app.desk.db.reports[0].projectName,'A');
 const map=await (await fetch(url+'/api/earth?from=2026-11-30&to=2026-11-30&projectId='+first.id)).json();
 assert.ok(!JSON.stringify(map).includes(unrelated.id));assert.ok(JSON.stringify(map).includes(story.id));
 await post('projects/toggle',{id:first.id,enabled:false});assert.equal(app.smart.subscription(first.id).enabled,false);assert.ok(story.smartMatches[first.id]);
});

test('one-time projects finish once across ticks and restart, while scheduled projects repeat', async t => {
 const dir = await mkdtemp(join(tmpdir(), 'project-mode-'));
 t.after(() => rm(dir, {recursive:true, force:true}));
 let now = new Date('2026-12-09T00:00:00Z');
 const options = {dir, autoSync:false, smartOptions:{now:() => now}};
 let {smart} = await createApp(options);
 const stubModels=smart=>{
  smart.workflow.resolve=()=>({id:'test'});
  smart.connections.jev.baseURL='http://127.0.0.1:9999';
  smart.compile=async()=>({labels:[],queries:['News'],includeDomains:[],excludeDomains:[],urls:[],schedule:{kind:'interval',minutes:30}});
 };
 stubModels(smart);
 const spec = {keywords:'News',interval:30, feeds:['https://press.example/feed']};
 const emptyFeed = async () => [];
 smart.channels.feed = emptyFeed;
 const save = payload => smart.handle('/api/projects/save', payload);
 const first = await save({name:'Single edition', collectionMode:'once', spec});
 await smart.active.get(first.id).job.promise;
 assert.equal(smart.subscription(first.id).status, 'completed');
 assert.equal(smart.subscription(first.id).nextRunAt, '');
 smart.close();
 ({smart} = await createApp(options));
 stubModels(smart);
 smart.channels.feed = emptyFeed;
 t.after(() => smart.close());
 now = new Date(+now + 86400000);
 await smart.tick();
 assert.equal(smart.active.size, 0);
 await save({...first, name:'Renamed single edition', spec});
 assert.equal(smart.active.size, 0);
 const repeating = await save({id:first.id, name:first.name, collectionMode:'scheduled', spec});
 await smart.active.get(repeating.id).job.promise;
 const project = smart.subscription(first.id);
 assert.equal(Date.parse(project.nextRunAt), +now + 30 * 60000);
 await smart.tick();
 assert.equal(smart.active.size, 0);
 now = new Date(project.nextRunAt);
 await smart.tick();
 await smart.active.get(first.id).job.promise;
 assert.equal(project.history.length, 3);
});

test('hourly projects keep their display unit and run on the exact minute schedule',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'project-hours-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 let now=new Date('2026-12-17T20:15:00Z');
 const {smart}=await createApp({dir,autoSync:false,smartOptions:{
  now:()=>now,llm:async()=>JSON.stringify({rules:'G20',queries:['G20'],schedule:{kind:'interval',minutes:7}})
 }});
 t.after(()=>smart.close());
 smart.workflow.resolve=()=>({id:'test'});
 smart.connections.jev.baseURL='http://127.0.0.1:9999';
 smart.channels.feed=async()=>[];
 const spec={feeds:['https://press.example/feed'],keywords:'G20',interval:6*60};
 const input={name:'G20',collectionMode:'scheduled',intervalUnit:'hours',spec};
 const {id}=await smart.handle('/api/projects/save',input);
 await smart.active.get(id).job.promise;
 const project=smart.subscription(id);
 assert.equal(project.plan.schedule.minutes,360);
 assert.equal(project.nextRunAt,'2026-12-18T02:15:00.000Z',project.error);
 await smart.tick(new Date(Date.parse(project.nextRunAt)-1));
 assert.equal(smart.active.size,0);
 now=new Date(project.nextRunAt);
 await smart.tick();
 await smart.active.get(id).job.promise;
 assert.equal(project.nextRunAt,'2026-12-18T08:15:00.000Z',project.error);
 const saved=JSON.parse(await readFile(join(dir,'desk.json'),'utf8')).smartSubscriptions.find(p=>p.id===id);
 assert.equal(saved.intervalUnit,'hours');
 assert.equal(saved.spec.interval,360);
 const edit=interval=>smart.save({...input,id,enabled:false,spec:{...spec,interval}});
 await assert.rejects(edit(90),/小时/);
 await assert.rejects(edit(721*60),/采集间隔/);
 for(const hours of [1,720]){
  const result=await edit(hours*60);
  assert.equal(result.intervalUnit,'hours');
  assert.equal(result.spec.interval,hours*60);
  assert.equal(project.plan.schedule.minutes,hours*60);
 }
});

test('a project can collect every two days and override a seven-day plan with a 14-day window',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'project-days-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const now=new Date('2026-12-17T10:15:00Z'),feed='https://press.example/feed';
 const {smart,desk}=await createApp({dir,autoSync:false,smartOptions:{now:()=>now,llm:async()=>JSON.stringify({
  rules:'G20 summit',queries:['G20 summit'],lookbackDays:7
 })}});
 t.after(()=>smart.close());
 smart.workflow.resolve=()=>({id:'test'});
 smart.connections.jev.baseURL='http://127.0.0.1:9999';
 smart.jev=async()=>({answers:{relevant:{noul:.99}}});
 smart.channels.feed=async()=>[0,1].map(i=>({url:'https://press.example/'+i,title:'G20 summit news '+i,
  published_date:new Date(+now-14*86400000-i).toISOString(),feedURL:feed,entry:{contentSnippet:'G20 summit announcements'}}));
 const spec={feeds:[feed],screeningMode:'title',keywords:'G20 summit',lookbackDays:14,interval:2880};
 const input={name:'G20',collectionMode:'scheduled',intervalUnit:'days',spec};
 const project=await smart.save(input);
 await smart.active.get(project.id).job.promise;
 const p=smart.subscription(project.id);
 assert.equal(p.intervalUnit,'days');
 assert.equal(p.spec.lookbackDays,14);
 assert.equal(p.nextRunAt,'2026-12-19T10:15:00.000Z',p.error);
 assert.deepEqual(desk.db.documents.map(d=>d.url),['https://press.example/0']);
 assert.equal(p.lastStats.filtered,1);
 const edit={...input,id:p.id,enabled:false},revision=p.revision;
 await assert.rejects(smart.save({...edit,spec:{...spec,interval:2160}}),/整天/);
 await assert.rejects(smart.save({...edit,spec:{...spec,interval:31*1440}}),/采集间隔/);
 await smart.save({...edit,intervalUnit:'minutes',spec:{...spec,interval:90}});
 assert.equal(p.plan.schedule.minutes,90);
 assert.equal(p.revision,revision);
 assert.equal(p.intervalUnit,'minutes');
});

test('retired sources leave previous stories intact and pause only projects without channels',async()=>{
 const retired='https://feeds.bbci.co.uk/zhongwen/trad/rss.xml',valid='https://feeds.bbci.co.uk/news/world/rss.xml';
 const one={enabled:true,spec:{feeds:[retired],sites:[]}},two={enabled:true,spec:{feeds:[valid,retired],sites:[]}};
 const db={projectSchema:2,smartSubscriptions:[one,two],documents:[{id:'saved'}]};
 await migrateProjects({db,persist:async()=>{}});
 assert.equal(one.enabled,false);
 assert.equal(one.status,'paused');
 assert.deepEqual(two.spec.feeds,[valid]);
 assert.equal(two.enabled,true);
 assert.equal(db.documents[0].id,'saved');
});

test('saving a project requires direct sources and ignores retired search settings from older clients',()=>{
 const old={interval:60,engines:['brave','bing','google news','duckduckgo'],webSearch:true};
 assert.throws(()=>projectSpec(old),/请至少选择一种采集渠道/);
 assert.throws(()=>projectSpec({interval:60,webSearch:true}),/请至少选择一种采集渠道/);
 const spec=projectSpec({...old,sites:['https://custom.example/']});
 assert.deepEqual(spec.sites,['https://custom.example/']);
 assert.equal('engines' in spec,false);
 assert.equal('webSearch' in spec,false);
});

test('removing search channels keeps history, preserves direct schedules and pauses projects left without sources',async()=>{
 const feed='https://news.example.org/rss',site='https://news.example.org/';
 const scheduled='2026-12-18T20:00:00Z';
 const project=spec=>({enabled:true,nextRunAt:scheduled,history:[{id:'run'}],seen:{a:true},spec,
  plan:{queries:['topic']},candidateChecks:{a:1},screeningQueue:{items:[{searchQueries:['topic']},{entry:{title:'Direct'}}]}});
 const mixed=project({engines:['bing','google news'],feeds:[feed],sites:[site],webSearch:true,publisherSearch:false});
 const direct=project({feeds:[feed],sites:[],webSearch:false});
 const only=project({engines:['brave'],feeds:[],sites:[],webSearch:true});
 const service=project({feeds:[],sites:[],webSearch:true});
 const legacy=project(null);
 const db={projectSchema:4,smartSubscriptions:[mixed,direct,only,service,legacy],documents:[{id:'saved'}]};
 let writes=0;
 const desk={db,persist:async()=>writes++};
 await migrateProjects(desk);
 await migrateProjects(desk);
 assert.equal(writes,1);
 assert.equal(db.smartSubscriptions.length,5);
 assert.deepEqual(db.documents,[{id:'saved'}]);
 for(const p of db.smartSubscriptions){
  assert.deepEqual(p.history,[{id:'run'}]);
  assert.deepEqual(p.seen,{a:true});
  if(p!==direct){
   assert.equal(p.plan,null);
   assert.equal(p.screeningQueue,undefined);
   assert.equal(p.candidateChecks,undefined);
  }
 }
 for(const p of [only,service,legacy]){
  assert.equal(p.enabled,false);
  assert.equal(p.status,'paused');
  assert.equal(p.nextRunAt,'');
 }
 for(const p of [mixed,direct]){
  assert.equal(p.enabled,true);
  assert.equal(p.nextRunAt,scheduled);
 }
 assert.deepEqual(mixed.spec,{feeds:[feed],sites:[site],publisherSearch:false});
 assert.deepEqual(direct.spec,{feeds:[feed],sites:[]});
 assert.deepEqual(direct.plan,{queries:['topic']});
 assert.deepEqual(direct.screeningQueue.items,[{entry:{title:'Direct'}}]);
});

test('MSN aggregator links remain excluded from English candidates',async()=>{
 const {englishCandidate}=await import('../english-news.mjs');
 for(const mode of [true,false])assert.equal(englishCandidate({title:'The latest news from the summit',url:'https://www.msn.com/en-us/news/world/example'},mode),false);
});
