import assert from 'node:assert/strict';
import { chmod, link, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { copyLibrary } from '../library-copy.mjs';

const available = async () => true;
const db = {
  sources:[{id:'src'}],
  documents:[{id:'article', originalFile:'article.html', saved:true}],
  smartSubscriptions:[{id:'project', profileId:'local-model', enabled:true, spec:{interval:60}}],
  briefingTasks:[{id:'task', schedule:{time:'08:00'}}],
  reports:[{id:'report', documentIds:['article']}]
};
const original = JSON.stringify(db, null, 2);

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'newstrack-copy-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const src = join(root, 'local'), dst = join(root, 'staging');
  await mkdir(src);
  await mkdir(dst, {mode:0o700});
  await writeFile(join(src, 'desk.json'), original);
  return {root, src, dst};
}

test('copies the local library, model bindings, chats and history without debug or temporary files', async t => {
  const {src,dst} = await fixture(t);
  const files = [
    ['originals/article.html', Buffer.from('<p>新闻</p>')],
    ['candidate-evidence/run/entry.gz', Buffer.from([0, 64, 255])],
    ['connections.json', Buffer.from('[{"id":"local-model","apiKey":"fixture"}]')],
    ['smart-connections.json', Buffer.from('{"jev":{"apiKey":"fixture"}}')],
    ['chats/a.json', Buffer.from('{"draft":"draft"}')],
    ['backups/old.json', Buffer.from(original)],
    ['backups/Newstrack-snapshot/desk.json', Buffer.from(original)],
    ['backups/Newstrack-snapshot/manifest.json', Buffer.from('{"version":1}')],
    ['backups/Newstrack-snapshot/chats/a.json', Buffer.from('{"draft":"previous"}')],
    ['backups/Newstrack-snapshot/originals/article.html', Buffer.from('earlier')],
    ...Array.from({length:10}, (_,i) => ['images/' + i, Buffer.alloc(i * 33000, i)])
  ];
  for (const dir of ['originals','images','candidate-evidence/run','backups/Newstrack-snapshot/chats',
    'backups/Newstrack-snapshot/originals','backups/.newstrack-backup-temp','backups/Newstrack-snapshot/backups','chats']) {
    await mkdir(join(src,dir), {recursive:true});
  }
  for (const [name,body] of files) await writeFile(join(src,name), body);
  const oldTime = new Date('2025-01-20T12:42:00Z');
  await utimes(join(src,'backups/old.json'),oldTime,oldTime);
  for (const name of ['desk.json.tmp','connections.json.tmp','chats/.draft.tmp','chats/debug.json',
    'backups/.newstrack-backup-temp/desk.json','backups/debug.json','backups/Newstrack-snapshot/connections.json',
    'backups/Newstrack-snapshot/backups/old.json','backups/trace.log','images/.DS_Store','images/connections.json',
    '.newstrack-location.json','.newstrack-id','debug.log','unknown.json']) {
    await writeFile(join(src,name), 'private');
  }
  let checks = 0;
  const result = await copyLibrary(src,dst,async () => {
    checks++;
    if (checks === 1) assert.deepEqual(await readdir(dst), []);
    if (checks === 2) assert.deepEqual(await readFile(join(dst,'images/9')), files.at(-1)[1]);
  });
  assert.equal(checks, 2);
  const stored = await readFile(join(dst,'desk.json'),'utf8');
  assert.equal(stored, original);
  assert.deepEqual(result, {files:files.length+1, bytes:files.reduce((n,[,b]) => n+b.length, Buffer.byteLength(stored))});
  assert.deepEqual((await readdir(dst)).sort(), ['backups','candidate-evidence','chats','connections.json',
    'desk.json','images','originals','smart-connections.json']);
  assert.deepEqual((await readdir(join(dst,'backups'))).sort(),['Newstrack-snapshot','old.json']);
  assert.equal((await stat(join(dst,'backups/old.json'))).mtimeMs, oldTime.getTime());
  assert.deepEqual((await readdir(join(dst,'backups/Newstrack-snapshot'))).sort(),
    ['chats','desk.json','manifest.json','originals']);
  assert.deepEqual(await readdir(join(dst,'chats')),['a.json']);
  assert.equal((await readdir(join(dst,'images'))).length,10);
  for (const [name,body] of files) assert.deepEqual(await readFile(join(dst,name)),body);
  assert.equal(await readFile(join(src,'desk.json'),'utf8'), original);
  if (process.platform !== 'win32') {
    for (const name of ['desk.json','connections.json','smart-connections.json','chats/a.json',
      'originals/article.html','candidate-evidence/run/entry.gz','images/9']) {
      assert.equal((await stat(join(dst,name))).mode & 0o777, 0o600);
    }
  }
});

test('new snapshot inside backups keeps profiles, conversations and articles but excludes keys and history', async t => {
  const {src,dst} = await fixture(t);
  for (const dir of ['originals','images','candidate-evidence','backups','chats']) await mkdir(join(src,dir));
  for (const name of ['connections.json','smart-connections.json','backups/old.json']) {
    await writeFile(join(src,name),'private');
  }
  await writeFile(join(src,'chats/message.json'),'{"draft":"saved"}');
  await writeFile(join(src,'originals/article.html'),'story');
  const stage = await mkdtemp(join(src,'backups','.newstrack-backup-'));
  await assert.rejects(copyLibrary(src,stage,available), /separate/);
  await assert.rejects(copyLibrary(src,join(src,'backups'),available,{backup:true}), /separate/);
  await assert.rejects(copyLibrary(src,join(src,'images'),available,{backup:true}), /separate/);
  for (const target of [stage,dst]) {
    const result = await copyLibrary(src,target,available,{backup:true});
    assert.equal(result.files,3);
    assert.deepEqual((await readdir(target)).sort(),['candidate-evidence','chats','desk.json','images','originals']);
    assert.equal(await readFile(join(target,'desk.json'),'utf8'), original);
    assert.equal(await readFile(join(target,'chats/message.json'),'utf8'),'{"draft":"saved"}');
    assert.equal(await readFile(join(target,'originals/article.html'),'utf8'),'story');
  }
  assert.equal(await readFile(join(src,'connections.json'),'utf8'),'private');
  assert.equal(await readFile(join(src,'backups/old.json'),'utf8'),'private');
});

test('accepts a valid library with no archives and refuses reuse of a non-empty target', async t => {
  const {src,dst} = await fixture(t);
  const minimal = {sources:[],documents:[]};
  await writeFile(join(src,'desk.json'),JSON.stringify(minimal));
  await copyLibrary(src,dst,available);
  await writeFile(join(src,'desk.json'),original);
  await assert.rejects(copyLibrary(src,dst,available),/empty/);
  assert.deepEqual(JSON.parse(await readFile(join(dst,'desk.json'),'utf8')),minimal);
});

test('rejects malformed data and a staging path inside the source library', async t => {
  const {src,dst} = await fixture(t);
  const nested = join(src,'originals');
  await mkdir(nested);
  await assert.rejects(copyLibrary(src,nested,available),/separate/);
  for (const invalid of ['{','null','{}','{"sources":[],"documents":{}}',
    '{"sources":[],"documents":[],"smartSubscriptions":[null]}']) {
    await writeFile(join(src,'desk.json'),invalid);
    await assert.rejects(copyLibrary(src,dst,available), /Invalid desk.json/);
    assert.deepEqual(await readdir(dst),[]);
    assert.equal(await readFile(join(src,'desk.json'),'utf8'),invalid);
  }
});

test('rejects symbolic links and hard links instead of exposing files outside the allowlist', async t => {
  for (const kind of ['database','folder','nested','file','hardlink','destination','model','chat','backup']) {
    const {root,src,dst} = await fixture(t);
    const secret = join(root,'secret');
    await writeFile(secret,original);
    if (kind === 'database') {
      await rm(join(src,'desk.json'));
      await symlink(secret,join(src,'desk.json'));
    } else if (kind === 'folder') {
      await symlink(root,join(src,'images'),'dir');
    } else if (kind === 'model') {
      await symlink(secret,join(src,'connections.json'));
    } else if (kind === 'chat') {
      await mkdir(join(src,'chats'));
      await link(secret,join(src,'chats','a.json'));
    } else if (kind === 'backup') {
      await symlink(root,join(src,'backups'),'dir');
      await assert.rejects(copyLibrary(src,join(src,'backups','staging'),available,{backup:true}));
      assert.deepEqual(await readdir(dst),[]);
    } else if (kind === 'destination') {
      const alias = join(root,'alias');
      await symlink(dst,alias,'dir');
      await assert.rejects(copyLibrary(src,alias,available));
      assert.deepEqual(await readdir(dst),[]);
      continue;
    } else {
      await mkdir(join(src,'originals'));
      const path = join(src,'originals','item');
      if (kind === 'nested') await symlink(root,path,'dir');
      else if (kind === 'hardlink') await link(secret,path);
      else await symlink(secret,path);
    }
    await assert.rejects(copyLibrary(src,dst,available));
    assert.equal(await readFile(secret,'utf8'),original);
    await assert.rejects(stat(join(dst,'originals','item')), {code:'ENOENT'});
  }
});

test('refuses missing or disconnected storage without modifying the source', async t => {
  const {src,dst} = await fixture(t);
  await assert.rejects(copyLibrary(src,dst,async () => false), /unavailable/);
  assert.deepEqual(await readdir(dst), []);
  let checks = 0;
  await assert.rejects(copyLibrary(src,dst,async () => {
    if (++checks === 2) throw new Error('mount lost');
  }), /mount lost/);
  assert.equal(await readFile(join(src,'desk.json'),'utf8'), original);
});

test('write failure keeps the original library intact', {
  skip:process.platform === 'win32' || process.getuid?.() === 0
}, async t => {
  const {src,dst} = await fixture(t);
  await chmod(dst,0o500);
  try {
    await assert.rejects(copyLibrary(src,dst,available), {code:'EACCES'});
    assert.equal(await readFile(join(src,'desk.json'),'utf8'), original);
  } finally {
    await chmod(dst,0o700);
  }
});
