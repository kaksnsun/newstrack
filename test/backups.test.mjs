import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, utimes, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createBackup, listBackups} from '../backups.mjs';

const db = JSON.stringify({sources:[],documents:[{id:'1'}],smartSubscriptions:[{profileId:'model-id'}]});
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(),'newstrack-backup-test-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  await writeFile(join(dir,'desk.json'),db);
  return {dir,root:join(dir,'backups')};
}

test('listing legacy backups only inspects file metadata and ignores unfinished and unrelated entries', async t => {
  const {dir,root} = await fixture(t);
  assert.deepEqual(await listBackups(dir),[]);
  assert.deepEqual(await readdir(dir),['desk.json']);
  await mkdir(root);
  const expected = [];
  for (const name of ['desk.before-update.20240101T0800Z.json','before-maintenance-20240102-120000.json']) {
    const path = join(root,name);
    await writeFile(path,'unparsed data',{mode:0o000});
    const time = new Date(Date.UTC(2026,11,18,7+expected.length));
    await utimes(path,time,time);
    expected.unshift({name,bytes:13,createdAt:time.toISOString(),kind:'legacy'});
  }
  for (const name of ['.temp.json','desk.json.tmp','connections.json','manifest.json']) await writeFile(join(root,name),'ignore');
  await symlink(join(dir,'desk.json'),join(root,'link.json'));
  await mkdir(join(root,'.newstrack-backup-unfinished'));
  await mkdir(join(root,'Newstrack-partial'));
  await writeFile(join(root,'Newstrack-partial','manifest.json'),'{');
  await writeFile(join(root,'Newstrack-partial','desk.json'),db);
  assert.deepEqual(await listBackups(dir),expected);
});

test('a manual snapshot includes original articles, photos and chats and excludes secrets and prior backups', async t => {
  const {dir,root} = await fixture(t);
  for (const folder of ['backups','images','candidate-evidence/run','originals','chats'])
    await mkdir(join(dir,folder),{recursive:true});
  const files = [
    ['desk.json',Buffer.from(db)],['images/photo.jpg',Buffer.from([0xff,0xd8,0,99])],
    ['originals/story.txt',Buffer.from('Original text')],['candidate-evidence/run/article.gz',Buffer.from([1,3,6])],
    ['chats/message.json',Buffer.from('{"draft":"Next question"}')]
  ];
  for (const [name,data] of files) await writeFile(join(dir,name),data);
  for (const name of ['connections.json','smart-connections.json','backups/previous.json']) await writeFile(join(dir,name),'private');
  const result = await createBackup(dir);
  assert.equal(result.kind,'manual');
  assert.equal(result.files,files.length);
  assert.equal(result.bytes,files.reduce((n,[,bytes]) => n + bytes.length,0));
  const copy = join(root,result.name);
  assert.deepEqual((await readdir(copy)).sort(),['candidate-evidence','chats','desk.json','images','manifest.json','originals']);
  for (const [name,data] of files) assert.deepEqual(await readFile(join(copy,name)),data);
  const manifest = JSON.parse(await readFile(join(copy,'manifest.json'),'utf8'));
  assert.deepEqual(manifest,{version:1,files:files.length,...result});
  if (process.platform !== 'win32') {
    assert.equal((await stat(copy)).mode & 0o077,0);
    assert.equal((await stat(join(copy,'manifest.json'))).mode & 0o077,0);
  }
  await writeFile(join(dir,'desk.json'),'{"documents":[],"sources":[]}');
  assert.equal(await readFile(join(copy,'desk.json'),'utf8'),db);
  const entries = await listBackups(dir);
  assert.equal(entries.length,2);
  assert.deepEqual(entries.find(item=>item.kind==='manual'),result);
});

test('in-flight duplicate clicks share a snapshot and automatic copies are limited to one per day', async t => {
  const {dir} = await fixture(t);
  const [first,second] = await Promise.all([createBackup(dir),createBackup(dir)]);
  assert.deepEqual(first,second);
  const auto = await createBackup(dir,'before-change');
  assert.deepEqual(await createBackup(dir,'before-change'),auto);
  assert.notEqual((await createBackup(dir)).name,first.name);
  assert.equal((await listBackups(dir)).length,3);
  await assert.rejects(createBackup(dir,'legacy'),/kind/);
});

test('incomplete snapshots are invisible and failed copies do not remove previous files', async t => {
  const {dir,root} = await fixture(t);
  await mkdir(root);
  await writeFile(join(root,'existing.json'),'old backup');
  const before = await listBackups(dir);
  let checks = 0;
  await assert.rejects(createBackup(dir,'manual',async () => {
    assert.deepEqual(await listBackups(dir),before);
    if (++checks === 3) throw new Error('Disconnected');
  }),/Disconnected/);
  assert.deepEqual(await readdir(root),['existing.json']);
  assert.equal(await readFile(join(root,'existing.json'),'utf8'),'old backup');
  assert.equal(await readFile(join(dir,'desk.json'),'utf8'),db);
  assert.equal((await createBackup(dir)).kind,'manual');
});

test('a symlink cannot redirect backup reads or writes outside the library', async t => {
  const {dir,root} = await fixture(t);
  const other = join(dir,'other');
  await mkdir(other);
  await symlink(other,root);
  await assert.rejects(listBackups(dir));
  await assert.rejects(createBackup(dir));
  assert.deepEqual(await readdir(other),[]);
});
