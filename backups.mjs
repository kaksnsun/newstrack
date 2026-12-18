import {randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat, mkdir, mkdtemp, open, readdir, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {copyLibrary} from './library-copy.mjs';

const inProgress = new Map();
const kinds = ['manual', 'before-change'];
const folderPrefix = (createdAt, kind) => 'Newstrack-' + createdAt.replaceAll(':','-') + '-' + kind + '-';

async function inspect(path) {
  try { return await lstat(path); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function directory(path) {
  const info = await lstat(path);
  if (!info.isDirectory()) throw new Error('Expected a backup directory without symbolic links');
  return info;
}

// Published snapshots are immutable. Read only the small manifest when opening
// the history panel, rather than traversing the archive of every news project.
async function snapshotInfo(path, name) {
  const manifest = join(path, 'manifest.json');
  const stat = await inspect(manifest);
  const db = await inspect(join(path, 'desk.json'));
  if (!stat?.isFile() || stat.nlink !== 1 || stat.size > 4096 || !db?.isFile() || !db.size) return;
  const file = await open(manifest, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const data = JSON.parse(await file.readFile('utf8'));
    if (!data || data.version !== 1 || data.name !== name || !kinds.includes(data.kind)) return;
    const {createdAt,bytes,kind,files} = data;
    if (!Number.isSafeInteger(files) || files < 1 || !Number.isSafeInteger(bytes) || bytes < db.size || typeof createdAt !== 'string' ||
        !Number.isFinite(Date.parse(createdAt)) || new Date(createdAt).toISOString() !== createdAt ||
        !name.startsWith(folderPrefix(createdAt,kind))) return;
    return {name,createdAt,bytes,kind,files};
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  } finally { await file.close(); }
}

export async function listBackups(dir) {
  await directory(dir);
  const root = join(dir,'backups');
  if (!await inspect(root)) return [];
  await directory(root);
  const items = [];
  for (const entry of await readdir(root,{withFileTypes:true})) {
    const {name} = entry;
    if (name.startsWith('.')) continue;
    const path = join(root,name);
    if (entry.isFile() && name.endsWith('.json') && !['connections.json','smart-connections.json','manifest.json'].includes(name)) {
      // Old .json backups contain a full database. Never parse them for the list.
      const stat = await inspect(path);
      if (stat?.isFile() && stat.nlink === 1) items.push({name,createdAt:stat.mtime.toISOString(),bytes:stat.size,kind:'legacy'});
    } else if (entry.isDirectory() && name.startsWith('Newstrack-')) {
      const info = await snapshotInfo(path,name);
      if (info) items.push(info);
    }
  }
  return items.sort((a,b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name));
}

async function snapshot(dir, kind, checkTarget) {
  if (kind === 'before-change') {
    const today = new Date().toDateString();
    const recent = (await listBackups(dir)).find(b => b.kind === kind && new Date(b.createdAt).toDateString() === today);
    if (recent) return recent;
  }
  const root = join(dir,'backups');
  if (!await inspect(root)) await mkdir(root,{mode:0o700});
  const initial = await directory(root);
  const check = async () => {
    if (await checkTarget() === false) throw new Error('Storage is unavailable');
    const current = await directory(root);
    if (current.dev !== initial.dev || current.ino !== initial.ino) throw new Error('Backup directory changed');
  };
  const temp = await mkdtemp(join(root,'.newstrack-backup-'));
  try {
    const {files,bytes} = await copyLibrary(dir,temp,check,{backup:true});
    const createdAt = new Date().toISOString();
    const name = folderPrefix(createdAt,kind) + randomUUID();
    const info = {name,createdAt,bytes,kind,files};
    await writeFile(join(temp,'manifest.json'),JSON.stringify({version:1,...info}),
      {flag:'wx',mode:0o600,flush:true});
    await check();
    await rename(temp,join(root,name));
    return info;
  } catch (error) {
    // Do not remove a directory on a different volume after a disconnect.
    const current = await inspect(root).catch(() => null);
    if (current?.dev === initial.dev && current.ino === initial.ino)
      await rm(temp,{recursive:true,force:true}).catch(() => {});
    throw error;
  }
}

// The caller pauses writers for the entire operation. Multiple clicks while
// the same backup is running should not create duplicate multi-GB snapshots.
export async function createBackup(dir, kind = 'manual', checkTarget = async () => {}) {
  if (!kinds.includes(kind)) throw new Error('Unknown backup kind');
  if (await checkTarget() === false) throw new Error('Storage is unavailable');
  await directory(dir);
  const source = await realpath(dir);
  const key = kind + ':' + source;
  if (!inProgress.has(key)) {
    inProgress.set(key,snapshot(source,kind,checkTarget).finally(() => inProgress.delete(key)));
  }
  return inProgress.get(key);
}
