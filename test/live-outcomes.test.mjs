import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Desk} from '../core.mjs';
import {SmartSubscriptions} from '../smart.mjs';
import {Workflow} from '../workflow.mjs';
import {findOutcome} from '../project-review.mjs';

async function collect(t, split,include=false) {
  const dir = await mkdtemp(join(tmpdir(), 'live-outcomes-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const desk = await new Desk(dir, {fetcher:async () => assert.fail('Unexpected website request')}).init();
  const workflow = await new Workflow(desk).init();
  workflow.resolve = () => ({id:'test'});
  const smart = await new SmartSubscriptions(desk, workflow, {screenWindowMs:split ? 0 : 90000}).init();
  t.after(() => smart.close());
  const site = 'https://www.tiinyverse.com/';
  smart.channels.site = async () => ['first','broken','second','last'].map(title => ({
    title, url:site+'posts/'+title, community:true
  }));
  smart.content = async candidate => {
    if(candidate.title === 'broken') throw new Error('Missing original');
    return {...candidate, blocks:[candidate.title], raw:Buffer.from(candidate.title), extension:'txt'};
  };
  // Capture exactly what a poll would see before the final decision is committed.
  let live;
  smart.review = async (project, plan, config, item) => {
    if(item.title === 'last'){
      live = structuredClone(smart.publicSubscription(project).currentRun);
      if(include){
        const filtered=live.details.filtered.at(-1);
        const result=await smart.handle('/api/projects/outcome',{id:project.id,runId:filtered.sliceId||live.id,
          type:'filtered',url:filtered.url,action:'include'});
        assert.equal(desk.db.documents.find(d=>d.id===result.id).title,filtered.title);
      }
    }
    return {rejection:'Outside scope: '+item.title};
  };
  const {id} = await smart.save({name:'Posts', collectionMode:'once',
    spec:{sites:[site], keywords:'user applications', lookbackDays:90, screeningMode:'full'}});
  await smart.active.get(id).job.promise;
  const project = smart.subscription(id);
  if(split){
    assert.equal(project.lastStats.pending,3);
    smart.screenWindowMs = 90000;
    await smart.run(id,{resumeOnly:true}).promise;
  }
  assert.equal(smart.publicSubscription(project).currentRun,undefined);
  assert.equal(project.history.length,1);
  assert.equal(project.lastStats.filtered,3);
  assert.equal(project.lastStats.failed,1);
  return {live,project};
}

test('active collections expose the completed filtered and failed items alongside their counts', async t => {
  const {live,project} = await collect(t,false);
  assert.equal(live.id,project.lastStats.id);
  assert.deepEqual([live.filtered, live.failed, live.pending],[2,1,1]);
  assert.deepEqual(live.details.filtered.map(item=>item.title),['first','second']);
  assert.match(live.details.filtered[1].reason,/Outside scope: second/);
  assert.equal(live.details.failed[0].title,'broken');
  assert.match(live.details.failed[0].reason,/Missing original/);
});

test('live continuations combine previous decisions with new ones and keep their detail links after completion', async t => {
  const {live,project} = await collect(t,true);
  assert.equal(live.id,project.lastStats.id);
  assert.deepEqual([live.filtered,live.failed,live.pending],[2,1,1]);
  assert.deepEqual(live.details.filtered.map(item=>item.title),['first','second']);
  assert.equal(live.details.filtered[0].sliceId || live.id,live.id);
  const [sliceId] = project.lastStats.sliceIds;
  assert.ok(sliceId && sliceId !== live.id);
  for(const type of ['filtered','failed']){
    const item = live.details[type].at(-1);
    assert.equal(item.sliceId,sliceId);
    const {entry} = findOutcome(project,{runId:item.sliceId,type,url:item.url});
    assert.equal(entry.reason,item.reason);
    assert.equal(entry.sliceId,sliceId);
  }
});

test('manually including a live outcome uses its own archive and persists across slice completion',async t=>{
  const {project}=await collect(t,true,true);
  assert.ok(project.lastStats.details.filtered.find(item=>item.title==='second').documentId);
});
