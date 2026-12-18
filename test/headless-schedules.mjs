// Run with node test/headless-schedules.mjs [--relocate]. The optional move
// happens before either real 30s scheduler cycle, with test-only data and models.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../server.mjs';

const feed = 'https://press.example/feed.xml';
const stories = [
  ['Beijing tests a pocket computer', 'Beijing residents tested the pocket computer. The battery lasted a full day.'],
  ['Shanghai launches a mobile laboratory', 'Shanghai opened a pocket computer laboratory. Thirty engineers attended the launch.']
];

async function worker(round) {
  const dir = process.env.NEWS_DESK_DATA;
  assert.ok(process.send && dir && dirname(dir) === resolve(tmpdir()));
  assert.match(basename(dir), /^newstrack-schedules-[a-zA-Z0-9]{6}$/);
  assert.ok(round === 0 || round === 1);
  const [title, body] = stories[round];
  const link = 'https://press.example/story-' + round;
  const fetcher = async url => {
    assert.ok(url === feed || url === link, 'Unexpected fixture URL ' + url);
    const text = url === feed ? `<rss version="2.0"><channel><title>Press</title><item>
      <title>${title}</title><link>${link}</link><pubDate>${new Date().toUTCString()}</pubDate>
      </item></channel></rss>` : body;
    return { url, type: url === feed ? 'application/rss+xml' : 'text/plain', text, bytes: Buffer.from(text) };
  };
  const llm = async (_, messages) => messages[0].content.includes('任务编译器')
    ? JSON.stringify({ queries: ['computers'], rules: 'Pocket computers', schedule: {kind:'interval', minutes:20}, labels:[], lookbackDays:7 })
    : JSON.stringify({ matches:true, labels:[], reason:title, summary:body, evidence:[{paragraphId:'p1',quote:body.split('.')[0]}] });
  const {server} = await createApp({fetcher, smartOptions:{llm}});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  // The parent observes the files only. Never trigger tick(), a run, or an API call.
  process.on('disconnect', () => server.close());
}

async function models(req, res) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const input = JSON.parse(raw);
  res.setHeader('Content-Type', 'application/json');
  if (req.url.endsWith('/systemone')) {
    const answers = Object.fromEntries(Object.keys(input.questions).map(k => [k, {type:'noul', noul:0.96}]));
    return res.end(JSON.stringify({answers, model:'fixture'}));
  }
  const system = input.messages[0].content;
  const content = system.includes('news citation verifier') ? '{"edits":[]}'
    : system.includes('changes') && system.includes('"new"') ? '{"changes":[{"id":1,"type":"new"}]}'
    : '## Update\n\n' + (raw.includes('Shanghai') ? stories[1] : stories[0])[1] + ' [1].';
  res.end(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]}));
}

async function originalData(dir) {
  const files = ['desk.json','connections.json','smart-connections.json'];
  return Promise.all([readdir(join(dir,'originals')), ...files.map(name => readFile(join(dir,name)))]);
}

async function setup(dir, endpoint, parent) {
  const {desk,smart,workflow,server} = await createApp({dir,chooseFolder:async()=>parent,autoSync:false});
  try {
    const [profile] = await workflow.saveProfile({name:'fixture',model:'fixture',baseURL:endpoint,isDefault:true});
    await smart.saveConnections({jev:{baseURL:endpoint,model:'fixture'}});
    await workflow.savePreferences({completed:true,timeZone:'UTC'});
    const project = await smart.save({name:'Test',enabled:false,profileId:profile.id,spec:{interval:20,keywords:'pocket computer',feeds:[feed]}});
    Object.assign(smart.subscription(project.id), {enabled:true,status:'waiting'});
    const settings = workflow.briefingSettings({name:'Test',projectIds:[project.id],templateId:'summary',
      deltaTemplateId:'daily',days:'all',timeZone:'UTC',schedule:{frequency:'daily',time:'08:00'}}, new Date());
    desk.db.briefingTasks.push({...settings,id:'test',status:'waiting',needsBaseline:true,
      memoryRevision:1,documentIds:[],createdAt:new Date().toISOString()});
    await desk.persist();
    if (!parent) return {target:dir};

    const original = await originalData(dir);
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const url = 'http://127.0.0.1:' + server.address().port + '/api/storage';
    async function request(body) {
      const response = await fetch(url,body && {method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(body)});
      const result = await response.json();
      assert.equal(response.status,200,result.error);
      return result;
    }
    const {id} = await request();
    const {ticket,directory} = await request({id,action:'choose'});
    const target = join(await realpath(parent),'Newstrack');
    assert.equal(directory,target);
    assert.ok(ticket);
    const moved = await request({id,action:'move',ticket});
    assert.equal(moved.directory,target);
    assert.notEqual(moved.id,id);
    assert.deepEqual(await originalData(target),original);
    return {target,original};
  } finally {
    if (server.listening) {
      server.close();
      await once(server,'close');
    } else smart.close();
  }
}

async function cycle(dir, target, round) {
  // Re-open through the original settings directory, including after relocation.
  const {desk, smart, workflow} = await createApp({dir,autoSync:false});
  assert.equal(desk.dir,target);
  const [project] = desk.db.smartSubscriptions, [task] = desk.db.briefingTasks;
  assert.equal(project.profileId,workflow.activeProfile().id);
  assert.equal(desk.db.reports.length, round);
  assert.equal(project.enabled, true);
  assert.equal(task.trackingStatus, 'active');
  if (round) {
    assert.ok(project.nextRunAt && task.nextRunAt);
    assert.equal(task.baselineId, desk.db.reports[0].id);
  }
  const start = Date.now();
  // Compress just the due dates. The server polls at the production intervals.
  project.nextRunAt = new Date(start+1000).toISOString();
  task.nextRunAt = new Date(start+25000).toISOString();
  await desk.persist();
  smart.close();
  const child = fork(new URL(import.meta.url), ['--worker', String(round)], {
    env:{...process.env, NEWS_DESK_DATA:dir}
  });
  const exited = once(child, 'exit');
  try {
    let observed = false;
    for (;;) {
      await delay(250);
      assert.equal(child.exitCode, null, 'Server exited prematurely');
      const db = JSON.parse(await readFile(join(desk.dir, 'desk.json'), 'utf8'));
      const [p] = db.smartSubscriptions, [t] = db.briefingTasks;
      const elapsed = (Date.now()-start)/1000;
      if (p.status === 'failed' || t.status === 'failed' || elapsed > 48)
        throw Error(JSON.stringify({project:p.status,stats:p.lastStats,task:t.status,error:t.error}));
      const doc = db.documents.find(d => d.url === 'https://press.example/story-' + round);
      if (doc && !observed) {
        console.log(`Round ${round+1}: article persisted at ${elapsed.toFixed(1)}s`);
        observed = true;
      }
      if (db.reports.length <= round || t.status !== 'completed') continue;
      const report = db.reports.find(r => r.kind === (round ? 'delta' : 'full'));
      assert.equal(db.documents.length, round+1);
      assert.equal(db.reports.length, round+1);
      assert.equal(p.history.length, round+1);
      assert.equal(report.scheduled, true);
      assert.equal(report.taskId, task.id);
      assert.deepEqual(report.documentIds, [doc.id]);
      assert.deepEqual([...new Set(report.citations.map(c => c.docId))], [doc.id]);
      assert.ok((await readFile(join(target,'originals',doc.originalFile))).length);
      assert.ok(Date.parse(t.nextRunAt)>Date.now() && Date.parse(p.nextRunAt)>Date.now());
      console.log(`Round ${round+1}: ${report.kind} edition persisted at ${elapsed.toFixed(1)}s with only the new article. Both schedules advanced.`);
      break;
    }
  } finally {
    if (child.connected) child.disconnect();
    await exited;
  }
}

async function verify() {
  const dir = await mkdtemp(join(tmpdir(), 'newstrack-schedules-'));
  let parent;
  const mock = createServer(models);
  try {
    if (process.argv.includes('--relocate')) parent = await mkdtemp(join(tmpdir(),'newstrack-relocated-'));
    mock.listen(0, '127.0.0.1');
    await once(mock, 'listening');
    const endpoint = 'http://127.0.0.1:' + mock.address().port + '/v1';
    const {target,original} = await setup(dir,endpoint,parent);
    await cycle(dir,target,0);
    await cycle(dir,target,1);
    const {desk,smart} = await createApp({dir,autoSync:false});
    assert.equal(desk.dir,target);
    if (parent) {
      assert.deepEqual(await originalData(dir),original);
      assert.equal(JSON.parse(await readFile(join(target,'desk.json'))).reports.length,2);
      console.log('PASS: the selected folder received both editions and the original library stayed unchanged.');
    }
    assert.equal(desk.db.documents.length, 2);
    assert.equal(desk.db.reports.length, 2);
    smart.close();
    console.log('PASS: both scheduler cycles ran without a browser or API client. Both editions survived restart.');
  } finally {
    mock.close();
    if (parent) await rm(parent, {recursive:true,force:true});
    await rm(dir, {recursive:true,force:true});
  }
}

if (process.argv[2] === '--worker') await worker(Number(process.argv[3]));
else await verify();
