import test from 'node:test';
import assert from 'node:assert/strict';
import {filterFocus,recordFacts,compareFacts,forgetBriefingFacts,migrateBriefingFacts} from '../briefing-facts.mjs';

const task={id:'trade',focus:'trade',memoryRevision:1,projectIds:['summit']};
const first='2026-12-10T08:00:00.000Z',second='2026-12-11T08:00:00.000Z';
const claim='The Alpine committee announced tariffs on ten agricultural products.';
const article=(id,text=claim,project='summit')=>({
  id,title:'Summit on trade',sourceName:'Press '+id,smartMatches:{[project]:{}},
  paragraphs:[{id:'p1',text}]
});
const evidence=docs=>docs.flatMap(d=>d.paragraphs.map(p=>({docId:d.id,title:d.title,paragraphId:p.id,text:p.text})))
  .map((p,i)=>({...p,number:i+1}));
const fail=()=>assert.fail('No model call expected');
function remember(db,docs,options={}){
  const {at=first,id='baseline',owner=task,changes=[],citations=evidence(docs)}=options;
  recordFacts({db,task:owner,docs,changes,report:{id,createdAt:at,date:at.slice(0,10),projectIds:owner.projectIds,citations}});
}
function compare(db,docs,options={}){
  return compareFacts({db,task,docs,evidence:evidence(docs),asOf:second,ask:fail,...options});
}

test('independent task focus selects all matching stories in bounded batches, including repeated reports',async()=>{
  const docs=Array.from({length:38},(_,i)=>article(String(i),i%2?'Weather forecast.':'Alpine trade agreement.'));
  docs[0].paragraphs[0].text='a'.repeat(38000)+' Alpine trade agreement.';
  assert.equal(await filterFocus({docs,focus:' ',ask:fail}),docs);
  const all=[],progress=[];
  const result=await filterFocus({docs,focus:'trade',onProgress:(done,total)=>progress.push([done,total]),ask:async messages=>{
    assert.doesNotMatch(messages[0].content,/\p{Script=Han}/u);
    const {articles,focus}=JSON.parse(messages[1].content);
    assert.equal(focus,'trade');
    assert.ok(messages[1].content.length<=14200);
    all.push(...articles.map(a=>a.id));
    return JSON.stringify({matches:articles.filter(a=>a.passages.join(' ').includes('trade')).map(a=>a.id)});
  }});
  assert.deepEqual(all,docs.map((d,i)=>i+1));
  assert.deepEqual(result,docs.filter((d,i)=>!(i%2)));
  assert.deepEqual(progress.at(-1),[38,38]);
  assert.ok(progress.length>1);
  assert.deepEqual(await filterFocus({docs,focus:'unrelated',ask:async()=>'{"matches":[]}'}),[]);
});

test('focus errors and cancellation never silently drop articles or count as zero matches',async()=>{
  const docs=[article('a')];
  const prompts=[];
  await assert.rejects(filterFocus({docs,focus:'贸易',ask:async messages=>{
    prompts.push(messages[0].content);
    assert.equal(JSON.parse(messages[1].content).focus,'贸易');
    return '{"matches":[999]}';
  }}),/筛选结果/);
  assert.equal(prompts.length,2);
  assert.doesNotMatch(prompts.join('\n'),/\p{Script=Han}/u);
  await assert.rejects(filterFocus({docs,focus:'trade',ask:async()=>{throw Error('offline');}}),/offline/);
  const controller=new AbortController();
  await assert.rejects(filterFocus({docs,focus:'trade',signal:controller.signal,ask:async()=>{
    controller.abort();return '{"matches":[]}';
  }}),{name:'AbortError'});
});

test('public project observations cross tasks, private previous-report pointers do not',async()=>{
  const db={};
  remember(db,[article('one')]);
  const shared=[article('other')];
  const row=(await compare(db,shared)).changes[0];
  assert.equal(row.previousReportId,'baseline');
  assert.equal(row.firstSeen,'2026-12-10');
  assert.equal(row.previousDocId,'one');
  assert.equal(row.docId,'other');
  assert.equal(row.type,'known');
  for(const owner of [{...task,id:'climate'}, {...task,focus:'climate',memoryRevision:2}]){
    const found=(await compare(db,shared,{task:owner})).changes[0];
    assert.equal(found.type,'known');
    assert.equal(found.previousReportId,undefined);
  }
  const separate={...task,id:'other',projectIds:['unrelated']};
  assert.equal((await compare(db,shared,{task:separate})).changes[0].type,'new');
  remember(db,[article('environment','New emissions cap.')],{id:'rebuild',owner:{...task,focus:'climate',memoryRevision:2}});
  assert.deepEqual(db.briefingFacts.tasks.trade.editions.map(e=>e.reportId),['rebuild']);
  assert.equal(db.briefingFacts.projects.summit.length,2);
});

test('a manual full report never consumes the next delta and identical stories retain all current addresses',async()=>{
  const db={},owner={...task,lastDeltaAt:first};
  const a=article('a');
  remember(db,[a],{owner,at:'2026-12-10T15:00:00Z',id:'afternoon'});
  assert.equal(owner.lastDeltaAt,first);
  const docs=[a,article('duplicate'),article('other','The parties published a new negotiation calendar.')];
  const {changes}=await compare(db,docs,{task:owner,ask:async m=>{
    const {current}=JSON.parse(m[1].content);
    return JSON.stringify({changes:current.map(c=>({id:c.id,type:'new'}))});
  }});
  assert.deepEqual(changes.map(c=>c.type),['known','new']);
  assert.equal(changes[0].previousReportId,'afternoon');
  assert.equal(changes[0].also[0].docId,'duplicate');
  assert.equal(owner.lastDeltaAt,first);
});

test('one archived article added to two projects on separate days is not backdated in the second project',async()=>{
  const db={},story=article('x');
  story.smartMatches.region={};
  const other={...task,id:'regional',projectIds:['region']};
  remember(db,[story]);
  remember(db,[story],{owner:other,at:second,id:'added-later'});
  const query=[article('y',claim,'region')];
  assert.equal((await compare(db,query,{task:other,asOf:first})).changes[0].type,'new');
  const now=(await compare(db,query,{task:other,asOf:second})).changes[0];
  assert.equal(now.type,'known');
  assert.equal(now.firstSeen,'2026-12-11');
  assert.equal(now.previousReportId,'added-later');
});

test('uncited full-report materials enter the correct public project without becoming a private report conclusion',async()=>{
  const db={},owner={...task,projectIds:['summit','region']};
  const docs=[article('a'),article('b','The new treaty includes a transitional period.','region')];
  const all=evidence(docs);
  recordFacts({db,docs,task:owner,evidence:all,report:{id:'full',createdAt:first,date:'2026-12-10',
    projectIds:owner.projectIds,citations:[all[0]]}});
  const {changes}=await compare(db,docs,{task:owner});
  assert.deepEqual(changes.map(c=>c.type),['known','known']);
  assert.equal(changes[0].previousReportId,'full');
  assert.equal(changes[1].previousReportId,undefined);
  assert.equal(db.briefingFacts.projects.summit.length,1);
  assert.equal(db.briefingFacts.projects.region.length,1);
  assert.equal(db.briefingFacts.tasks.trade.editions[0].keys.length,1);
});

test('one article may contain old, corrected, disputed and supplementary statements with immutable evidence links',async()=>{
  const db={};
  remember(db,[article('a')]);
  const docs=[article('b',claim+' The Alpine committee corrected the number to twelve. Another report put the Alpine tariffs at fifteen. The Alpine committee specified four tariff bands.')];
  const {changes,guide}=await compare(db,docs,{ask:async messages=>{
    assert.doesNotMatch(messages[0].content,/\p{Script=Han}/u);
    const {current,past}=JSON.parse(messages[1].content);
    assert.equal(past[0].text,claim);
    return JSON.stringify({changes:current.map(c=>({
      id:c.id,previous:1,type:c.text.includes('bands')?'supplement':'correction',text:'forged'
    }))});
  }});
  assert.deepEqual(changes.map(r=>r.type),['known','correction','supplement','supplement']);
  assert.equal(changes[2].disputed,true);
  assert.equal(changes[1].previousText,claim);
  assert.equal(changes[1].previousParagraphId,'p1');
  assert.match(guide,/disputed, no confirmed correction/);
  assert.doesNotMatch(guide,/\p{Script=Han}/u);
  assert.ok(changes.every(c=>docs[0].paragraphs[0].text.includes(c.text)));
  remember(db,docs,{changes,id:'delta',at:second});
  const memory=db.briefingFacts;
  assert.equal(memory.tasks.trade.editions.length,2);
  const edge=memory.tasks.trade.editions[1].edges.find(e=>e.type==='correction');
  assert.equal(memory.facts[edge.previous].text,claim);
  assert.match(memory.facts[edge.key].text,/corrected/);
  const stale=(await compare(db,[article('stale')])).changes[0];
  assert.equal(stale.disputed,true);
  assert.match(stale.historicalCorrection,/corrected/);
  assert.equal((await compare(db,[article('then')],{asOf:first})).changes[0].type,'known');
});

test('historical replays use a frozen snapshot even if empty and never include a later report or a newly recorded older article',async()=>{
  const db={},docs=[article('b')];
  const empty=await compare(db,docs);
  remember(db,[article('a')]);
  const known=await compare(db,docs);
  remember(db,[article('late','The Alpine committee corrected the statement.')],{id:'later',at:'2026-12-12T08:00:00Z'});
  assert.equal((await compare(db,docs,{history:empty.history})).changes[0].type,'new');
  assert.equal((await compare(db,[article('c','The Alpine committee corrected the statement.')],{
    ask:async messages=>{
      const {current,past}=JSON.parse(messages[1].content);
      assert.equal(past.length,1);assert.equal(past[0].text,claim);
      return JSON.stringify({changes:current.map(c=>({id:c.id,previous:1,type:'correction'}))});
    }
  })).changes[0].previousReportId,'baseline');
  forgetBriefingFacts(db,{reportId:'baseline'});
  assert.equal((await compare(db,docs)).changes[0].previousReportId,undefined);
  assert.deepEqual((await compare(db,docs,{history:structuredClone(known.history)})).changes,known.changes);
  forgetBriefingFacts(db,{taskId:task.id});
  assert.equal(db.briefingFacts.tasks.trade,undefined);
  assert.ok(db.briefingFacts.projects.summit.length);
});

test('model cannot supply fake facts, address non-existing history, or suppress an input item',async()=>{
  const db={},docs=[article('b','The Alpine committee met again to discuss tariffs.')];
  remember(db,[article('a')]);
  const before=structuredClone(db);
  await assert.rejects(compare(db,docs,{evidence:[{...evidence(docs)[0],text:'Invented'}]}),/与原文段落不符/);
  await assert.rejects(compare(db,docs,{ask:async()=>'{"changes":[]}'}),/增量对照结果/);
  await assert.rejects(compare(db,docs,{ask:async()=>'{"changes":[{"id":1,"type":"known","previous":99}]}'}),/增量对照结果/);
  assert.deepEqual(db,before);
});

test('legacy migration is idempotent and only imports verifiable references for the same project without creating a cursor',async()=>{
  const active={id:'task',projectIds:['summit'],memoryRevision:1,focus:''};
  const docs=[article('a'),{...article('removed'),deletedAt:second},article('b','Extra detail.')];
  const old={taskId:'task',projectId:'summit',projectIds:[],date:first.slice(0,10),createdAt:first};
  const reports=[
    {...old,id:'first',citations:[...evidence(docs.slice(0,2)),{docId:'a',text:'invented',paragraphId:'p1'}]},
    {...old,id:'different',projectId:'unrelated',citations:evidence([docs[2]])},
    {...old,id:'old-scope',focus:'weather',citations:evidence([docs[2]])}
  ];
  const db={documents:docs,briefingTasks:[active],reports};
  const frozen=structuredClone(db);
  assert.equal(migrateBriefingFacts(db),true);
  assert.equal(migrateBriefingFacts(db),false);
  const {briefingFacts,...original}=db;
  assert.deepEqual(original,frozen);
  assert.equal(Object.keys(briefingFacts.facts).length,1);
  assert.equal((await compare(db,[article('reprint')],{task:active})).changes[0].previousReportId,'first');
});

test('large comparisons are batched, preserve progress and accept JSON code fences with trailing commentary',async()=>{
  const db={},progress=[];
  remember(db,[article('a')]);
  const docs=Array.from({length:40},(_,i)=>article(String(i),'The Alpine committee voted on agricultural tariff revision '+i+'.'));
  const result=await compare(db,docs,{onProgress:(done,total)=>progress.push([done,total]),ask:async messages=>{
    const {current}=JSON.parse(messages[1].content);
    assert.ok(messages[1].content.length<15000);
    return '```json\n'+JSON.stringify({changes:current.map(c=>({id:c.id,type:'supplement',previous:c.candidates[0]}))})+'\n```\nRationale';
  }});
  assert.ok(progress.length>=4);
  assert.deepEqual(progress.at(-1),[40,40]);
  assert.equal(result.changes.length,40);
  assert.ok(result.changes.every(c=>c.type==='supplement'&&c.previousReportId==='baseline'));
  assert.ok(result.guide.length<4300);
  assert.equal(result.history.length,1);
});

test('short-context retries keep original article and sentence addresses, and an unconfirmed correction stays disputed',async()=>{
  const db={};
  remember(db,[article('a')]);
  const docs=[article('b','The Alpine committee has not corrected the tariff rate.'),article('c','The Alpine committee corrected the tariff count to 18, not 12.')];
  const ask=async messages=>{
    const {articles,current}=JSON.parse(messages[1].content);
    if((articles||current).length>1)throw Error('context window exceeded');
    if(articles)return JSON.stringify({matches:[articles[0].id]});
    return JSON.stringify({changes:[{id:current[0].id,type:'correction',previous:current[0].candidates[0]}]});
  };
  assert.deepEqual(await filterFocus({docs,focus:'tariffs',ask}),docs);
  const {changes}=await compare(db,docs,{ask});
  assert.deepEqual(changes.map(c=>[c.docId,c.type,c.disputed]),[['b','supplement',true],['c','correction',undefined]]);
});
