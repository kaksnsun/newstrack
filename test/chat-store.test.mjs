import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, readdir, rm, stat, symlink, unlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {ChatStore} from '../chat-store.mjs';

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'newstrack-chats-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  return {dir, chats:join(dir, 'chats'), store:new ChatStore(dir)};
}
const draft = {id:'legacy-1',scope:{type:'all',ids:[]},turns:[],draft:'Draft',updated:42};

test('Local store keeps drafts privately and preserves complete IndexedDB turns across restarts', async t => {
  const {store,dir,chats} = await setup(t);
  const original = {
    id:'c0ffee00-0000-4000-8000-deadbeef0000',revision:'v1',updated:50,scroll:55,draft:'What next?',
    scope:{type:'projects',ids:[],filters:{subscriptionIds:['project-1'],timeZone:'UTC'}},
    turns:[
      {role:'user',text:'Search: markets',search:true},
      {role:'assistant',search:true,results:[{text:'The market opens.',docId:'A',paragraphId:'p1'}]},
      {role:'user',text:'Where?'},
      {role:'assistant',text:'In Shanghai [1].',citations:[{number:1,docId:'A',paragraphId:'p1',text:'Shanghai'}]},
      {role:'assistant',status:true,text:'Stopped'}
    ]
  };
  const [a,b] = await Promise.all([store.save(original,{importOnly:true}),store.save(original,{importOnly:true})]);
  assert.deepEqual(a,{id:original.id,revision:'v1',saved:true});
  assert.deepEqual(b,{...a,saved:false});
  const {revision} = await store.save(draft);
  assert.ok(revision);
  assert.deepEqual(await new ChatStore(dir).list(), [original, {...draft,revision}]);
  assert.equal((await stat(chats)).mode & 0o777, 0o700);
  const files = await readdir(chats);
  assert.equal(files.length,2);
  for (const file of files) assert.equal((await stat(join(chats,file))).mode & 0o777, 0o600);
});

test('revision checks preserve concurrent branches, allow safe deletes and prevent stale imports', async t => {
  const {store,chats} = await setup(t);
  const {revision} = await store.save(draft);
  const [a,b] = await Promise.all(['first','second'].map(text => store.save({...draft,draft:text,revision})));
  assert.equal(a.id,draft.id);
  assert.notEqual(a.revision,revision);
  assert.notEqual(a.id,b.id);
  assert.equal((await store.save(draft,{importOnly:true})).saved,false);
  assert.deepEqual((await store.list()).map(c=>c.draft).sort(),['first','second']);
  assert.equal((await readdir(chats)).length,2);
  await assert.rejects(store.remove(a.id,revision),/changed/);
  assert.deepEqual(await store.remove(a.id,a.revision),{deleted:true});
  assert.deepEqual(await store.remove(a.id),{deleted:false});
  assert.deepEqual((await store.list()).map(c=>c.id),[b.id]);
  assert.deepEqual(await store.remove(b.id),{deleted:true});
  assert.deepEqual(await store.list(),[]);
});

test('a failed replacement preserves the original and removes the temporary file', async t => {
  const {store,chats} = await setup(t);
  const original = {...draft,id:'legacy:unique',revision:0};
  const result = await store.save(original,{importOnly:true});
  assert.equal(result.revision,0);
  const before = await readdir(chats);
  const invalid = {...original,draft:'Unsaved'};
  invalid.circular = invalid;
  await assert.rejects(store.save(invalid),TypeError);
  assert.deepEqual(await readdir(chats),before);
  assert.deepEqual(await store.list(),[original]);
  assert.equal((await store.save({...original,draft:'Saved'})).id,original.id);
});

test('invalid requests cannot address other files or prevent later writes', async t => {
  const {store,dir,chats} = await setup(t);
  for (const id of ['../desk.json','/secret','..','a\\b','',null,{}]) {
    await assert.rejects(store.save({...draft,id}),/Invalid/);
    await assert.rejects(store.remove(id),/Invalid/);
  }
  for (const bad of [{turns:{}},{scope:null},{scope:{type:'projects'}},{draft:5},{updated:1e25},
    {turns:[{role:'assistant',search:true,results:[{}]}]},{turns:[{role:'user',text:null}]}])
    await assert.rejects(store.save({...draft,...bad}),/Invalid/);
  await writeFile(join(chats,'other.json'),'not a conversation');
  await writeFile(join(chats,'.interrupted.tmp'),'{');
  assert.deepEqual(await store.list(),[]);
  assert.ok((await store.save(draft)).saved);
  await assert.rejects(new ChatStore(join(dir,'missing')).save(draft),{code:'ENOENT'});
  assert.deepEqual(await readdir(dir),['chats']);
});

test('symlinks cannot redirect the chat directory or a conversation file', async t => {
  const {store,dir,chats} = await setup(t);
  const other = join(dir,'other');
  await mkdir(other);
  await symlink(other,chats);
  await assert.rejects(store.save(draft));
  await assert.rejects(store.list());
  assert.deepEqual(await readdir(other),[]);
  await unlink(chats);
  await store.save(draft);
  const path = join(chats,(await readdir(chats))[0]);
  const privateFile = join(other,'other.json');
  const raw = await readFile(path,'utf8');
  await writeFile(privateFile,raw);
  await unlink(path);
  await symlink(privateFile,path);
  await assert.rejects(store.save(draft));
  await assert.rejects(store.remove(draft.id));
  await assert.rejects(store.list());
  assert.equal(await readFile(privateFile,'utf8'),raw);
});
