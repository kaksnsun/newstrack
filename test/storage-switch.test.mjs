import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createApp} from '../server.mjs';

// No system dialog, live data, real models or scheduled imports in these tests.
async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(),'newstrack-folders-')));
  const local = join(root,'local'), parent = join(root,'chosen'), target = join(parent,'Newstrack');
  let app, url, choice = parent;
  async function stop() {
    if (app?.server.listening) await new Promise(resolve => app.server.close(resolve));
  }
  t.after(async () => { await stop(); await rm(root,{recursive:true,force:true}); });
  async function start() {
    await stop();
    app = await createApp({dir:local,chooseFolder:async()=>choice,autoSync:false});
    app.server.listen(0,'127.0.0.1');
    await once(app.server,'listening');
    url = 'http://127.0.0.1:' + app.server.address().port;
  }
  async function request(path, body, expected = 200, id) {
    const headers = {'content-type':'application/json'};
    if (id) headers['x-newstrack-library'] = id;
    const res = await fetch(url + '/api/' + path, {
      method:body === undefined ? 'GET' : 'POST', headers, body:JSON.stringify(body)
    });
    const data = await res.json();
    assert.equal(res.status,expected,path + ' ' + (data.error || 'unexpected response'));
    return data;
  }
  const action = (id,action,params = {},status = 200) => request('storage',{id,action,...params},status,id);
  async function move(id) {
    const {ticket,directory} = await action(id,'choose');
    assert.equal(directory,target);
    assert.ok(ticket);
    return action(id,'move',{ticket});
  }
  await mkdir(parent);
  await start();
  return {root,local,parent,target,start,request,action,move,pick(path){choice = path;},get app(){return app;}};
}

const project = {
  name:'Test project', enabled:false, spec:{keywords:'Energy',interval:20,feeds:['https://press.example/feed.xml']}
};
const article = {name:'energy.txt',text:'A coastal town approved construction of an offshore wind farm.'};
const chat = {id:'thread-1',scope:{type:'all',ids:[]},draft:'Next question',updated:42,
  turns:[{role:'user',text:'Where?'},{role:'assistant',text:'Offshore.'}]};

test('the default local library supports draft migration, updates and revision-safe removal across restarts', async t => {
  const {local,request,start} = await fixture(t);
  const initial = await request('storage');
  assert.equal(initial.mode,'local');
  assert.equal(initial.offline,false);
  assert.equal(initial.directory,local);
  assert.equal(initial.libraryId,'default');
  assert.equal((await request('state')).storage.id,initial.id);
  assert.deepEqual(await request('chats/import',{chat},200,initial.id),{imported:true});
  const [saved] = (await request('chats')).chats;
  const edited = {...saved,draft:'Updated draft'};
  const update = await request('chats/save',{chat:edited},200,initial.id);
  assert.deepEqual(await request('chats/import',{chat},200,initial.id),{imported:false});
  await start();
  const {id} = await request('storage');
  assert.deepEqual((await request('chats')).chats,[{...edited,revision:update.revision}]);
  await request('chats/delete',{id:chat.id,revision:saved.revision},400,id);
  assert.deepEqual(await request('chats/delete',{id:chat.id,revision:update.revision},200,id),{deleted:true});
  assert.deepEqual((await request('chats')).chats,[]);
});

test('changing folders preserves the original and migrates stories, model bindings, chats, reports and backup history', async t => {
  const {app,local,target,request,action,move,start} = await fixture(t);
  const {id} = await request('storage');
  const model = {baseURL:'http://127.0.0.1:9999/v1',name:'Local fixture',model:'offline'};
  const [profile] = await request('profiles/save',{...model,apiKey:'local-llm-key'});
  await request('smart/settings/save',{jev:{...model,apiKey:'local-jev-key'}});
  const p = await request('projects/save',{...project,profileId:profile.id});
  const {document} = await request('import',{...article,publishedAt:new Date().toISOString()});
  const {revision} = await request('chats/save',{chat});
  app.workflow.withModelActivity = async (_,stage) =>
    stage.stage === '正在核对简报引用' ? '{"edits":[]}' : '## Energy\n\nA wind farm was approved [1].';
  const task = await request('briefings/create',{name:'Energy',templateId:'summary',documentIds:[document.id],days:'all'});
  const job = [...app.workflow.jobs.values()].find(j => j.taskId === task.id);
  await job.promise;
  assert.equal(job.status,'completed',job.error);
  const report = (await request('state')).reports[0];
  assert.deepEqual(report.documentIds,[document.id]);
  assert.equal(report.citations[0].docId,document.id);

  assert.deepEqual((await request('backups')).backups,[]);
  const {backup} = await action(id,'backup');
  assert.equal(backup.kind,'manual');
  assert.deepEqual((await request('backups')).backups,[backup]);
  const previous = await readFile(join(local,'desk.json'));
  const next = await move(id);
  assert.equal(next.directory,target);
  assert.equal(next.mode,'local');
  assert.notEqual(next.id,id);
  assert.match(next.libraryId,/^[a-f0-9-]{36}$/);
  await start();
  const state = await request('state');
  assert.equal(state.storage.libraryId,next.libraryId);
  assert.equal((await request('storage')).directory,target);
  assert.deepEqual(state.documents.map(d => d.id),[document.id]);
  assert.deepEqual(state.smartSubscriptions.map(s => s.id),[p.id]);
  assert.equal(state.smartSubscriptions[0].profileId,profile.id);
  assert.equal(state.profiles[0].hasKey,true);
  assert.equal(state.smartSettings.jev.hasKey,true);
  assert.doesNotMatch(JSON.stringify(state),/local-(llm|jev)-key/);
  assert.deepEqual(state.reports,[report]);
  assert.deepEqual((await request('chats')).chats,[{...chat,revision}]);
  assert.deepEqual((await request('backups')).backups,[backup]);
  assert.equal(await readFile(join(target,'originals',document.originalFile),'utf8'),article.text);
  for (const name of ['connections.json','smart-connections.json']) {
    const source = await readFile(join(local,name),'utf8');
    assert.match(source,/local-(llm|jev)-key/);
    assert.equal(await readFile(join(target,name),'utf8'),source);
    await assert.rejects(readFile(join(target,'backups',backup.name,name)),{code:'ENOENT'});
  }
  await request('documents/update',{id:document.id,saved:true},200,state.storage.id);
  assert.equal(JSON.parse(await readFile(join(target,'desk.json'),'utf8')).documents[0].saved,true);
  assert.deepEqual(await readFile(join(local,'desk.json')),previous);
  assert.equal(await readFile(join(local,'originals',document.originalFile),'utf8'),article.text);
});

test('stale tabs cannot write into the new library', async t => {
  const {request,move} = await fixture(t);
  const {id} = await request('storage');
  const active = await move(id);
  assert.equal((await request('import',article,409,id)).code,'LIBRARY_CHANGED');
  await request('chats/save',{chat},409,id);
  assert.deepEqual((await request('state')).documents,[]);
  assert.deepEqual((await request('chats')).chats,[]);
  await request('import',article,200,active.id);
  assert.equal((await request('state')).documents.length,1);
});

test('a missing folder blocks reads and writes without silent fallback, even after restart', async t => {
  const {request,action,move,root,local,parent,start} = await fixture(t);
  const detached = join(root,'detached');
  await request('import',{name:'local.txt',text:'Original article.'});
  const localBefore = await readFile(join(local,'desk.json'));
  const active = await move((await request('storage')).id);
  const {document} = await request('import',article,200,active.id);
  await rename(parent,detached);
  assert.equal((await request('import',article,503,active.id)).code,'STORAGE_OFFLINE');
  await request('chats/save',{chat},503,active.id);
  await request('state',undefined,503);
  assert.equal((await request('storage')).offline,true);
  await start();
  const offline = await request('storage');
  assert.equal(offline.libraryId,active.libraryId);
  assert.equal(offline.offline,true);
  await request('state',undefined,503);
  await action(offline.id,'retry',{},400);
  await assert.rejects(readdir(parent),{code:'ENOENT'});
  await rename(detached,parent);
  const restored = await action(offline.id,'retry');
  assert.equal(restored.offline,false);
  assert.equal(restored.libraryId,active.libraryId);
  assert.equal((await request('state')).documents[0].id,document.id);
  assert.deepEqual(await readFile(join(local,'desk.json')),localBefore);
});

test('a different library at the same path cannot redirect writes or recovery', async t => {
  const {request,action,move,target,start} = await fixture(t);
  const active = await move((await request('storage')).id);
  const marker = join(target,'.newstrack-id');
  const original = await readFile(marker);
  const before = await readFile(join(target,'desk.json'));
  await writeFile(marker,'another-library');
  await request('import',article,503,active.id);
  await action(active.id,'retry',{},400);
  await start();
  const offline = await request('storage');
  assert.equal(offline.offline,true);
  assert.deepEqual(await readFile(join(target,'desk.json')),before);
  await writeFile(marker,original);
  assert.equal((await action(offline.id,'retry')).offline,false);
});

test('failure to copy the library removes staging files and leaves the original active', async t => {
  const {request,action,parent,local} = await fixture(t);
  const {id} = await request('storage');
  const {document} = await request('import',article);
  await symlink(join(local,'desk.json'),join(local,'originals','untrusted-link'));
  const {ticket} = await action(id,'choose');
  await action(id,'move',{ticket},400);
  assert.deepEqual(await readdir(parent),[]);
  const state = await request('state');
  assert.equal(state.storage.id,id);
  assert.equal(state.documents[0].id,document.id);
});

test('backups and folder changes are blocked during a running report job', async t => {
  const {app,request,action,parent,move} = await fixture(t);
  const {id} = await request('storage');
  const {ticket} = await action(id,'choose');
  const pending = Promise.withResolvers();
  const job = app.workflow.job('report','test',() => pending.promise);
  try {
    await action(id,'backup',{},400);
    await action(id,'move',{ticket},400);
    assert.deepEqual(await readdir(parent),[]);
    assert.equal((await request('storage')).id,id);
  } finally {
    pending.resolve({id:'done'});
    await job.promise;
  }
  assert.equal((await move(id)).directory,join(parent,'Newstrack'));
});

test('the picker rejects forged paths, overlaps, replaced folders and existing files without overwriting them', async t => {
  const {request,action,pick,root,target,parent,local} = await fixture(t);
  const {id} = await request('storage');
  const arbitrary = join(root,'unrelated');
  await mkdir(arbitrary);
  await action(id,'move',{ticket:'fake',directory:arbitrary},400);
  await action(id,'move',{directory:arbitrary},400);
  assert.deepEqual(await readdir(arbitrary),[]);
  pick('');
  assert.deepEqual(await action(id,'choose'),{cancelled:true});
  pick(local);
  await action(id,'choose',{},400);
  pick(parent);
  const first = await action(id,'choose');
  const second = await action(id,'choose');
  await action(id,'move',{ticket:first.ticket},400);
  await rename(parent,join(root,'replaced'));
  await mkdir(parent);
  await action(id,'move',{ticket:second.ticket},400);
  assert.deepEqual(await readdir(parent),[]);
  const {ticket} = await action(id,'choose');
  await mkdir(target);
  await writeFile(join(target,'desk.json'),'unrelated file');
  await action(id,'move',{ticket},400);
  await action(id,'choose',{},400);
  assert.equal(await readFile(join(target,'desk.json'),'utf8'),'unrelated file');
  assert.equal((await request('storage')).id,id);
});
