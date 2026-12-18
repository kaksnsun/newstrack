import { constants, createWriteStream } from 'node:fs';
import { lstat, lutimes, mkdir, open, opendir, readdir, realpath, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';

const folders = ['originals', 'candidate-evidence', 'images', 'chats'];
const connections = ['connections.json', 'smart-connections.json'];
const ignored = /^\.|^(?:logs?|private|debug|tmp|temp)(?:[._-]|$)|\.(?:log|tmp|bak|part)(?:[.-]|$)|~$/i;
const rows = value => Array.isArray(value) && value.every(row => row && typeof row === 'object' && !Array.isArray(row));

async function inspect(path) {
  try { return await lstat(path); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function directory(path) {
  if (!(await lstat(path)).isDirectory()) throw new Error('Expected a directory without symbolic links');
  return realpath(path);
}

async function withFile(path, read) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    // A hard link could expose a connection file outside the allowed folders.
    if (!stat.isFile() || stat.nlink !== 1) throw new Error('Cannot copy linked or special files');
    return await read(file, stat);
  } finally {
    await file.close();
  }
}

async function copyDatabase(source, target) {
  const path = join(source, 'desk.json');
  if (!(await lstat(path)).isFile()) throw new Error('Expected a regular desk.json file');
  const data = await withFile(path, file => file.readFile());
  let db;
  try { db = JSON.parse(data.toString('utf8')); }
  catch { throw new Error('Invalid desk.json'); }
  if (!rows(db?.sources) || !rows(db.documents) ||
      (Object.hasOwn(db, 'smartSubscriptions') && !rows(db.smartSubscriptions))) {
    throw new Error('Invalid desk.json structure');
  }
  await writeFile(join(target, 'desk.json'), data, {flag:'wx', mode:0o600, flush:true});
  return data.length;
}

async function copyFile(source, target, stats, legacy = false) {
  await withFile(source, async (file, {size,atime,mtime}) => {
    const output = createWriteStream(target, {flags:'wx', mode:0o600});
    await pipeline(file.createReadStream(), output);
    if (output.bytesWritten !== size) throw new Error('File size changed during the copy');
    // Legacy JSON backups use the file modification time as their creation date.
    if (legacy) await lutimes(target, atime, mtime);
    stats.bytes += size;
    stats.files++;
  });
}

async function copyFolder(source, target, stats, kind) {
  await mkdir(target, {mode:0o700});
  const batch = [];
  async function flush() {
    // Bound memory for large archives and finish all writes before caller cleanup.
    const results = await Promise.allSettled(batch.splice(0).map(name =>
      copyFile(join(source, name), join(target, name), stats, kind === 'backups')
    ));
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
  }
  for await (const entry of await opendir(source)) {
    const { name } = entry;
    if (entry.isSymbolicLink()) throw new Error('Cannot copy symbolic links');
    if (ignored.test(name) || connections.includes(name.toLowerCase())) continue;
    if (entry.isDirectory()) {
      if (kind === 'chats' || (kind === 'snapshot' && !folders.includes(name))) continue;
      const dir = await directory(join(source, name));
      // History holds legacy JSON files and complete, non-recursive snapshots.
      if (kind === 'backups' && !await inspect(join(dir, 'desk.json'))) continue;
      const child = kind === 'backups' ? 'snapshot' : kind === 'snapshot' ? name : kind;
      await copyFolder(dir, join(target, name), stats, child);
    } else if (entry.isFile()) {
      if ((kind === 'chats' || kind === 'backups') && !name.endsWith('.json')) continue;
      if (kind === 'snapshot' && !['desk.json','manifest.json'].includes(name)) continue;
      batch.push(name);
      if (batch.length === 8) await flush();
    } else throw new Error('Cannot copy special files');
  }
  if (batch.length) await flush();
}

async function checkPaths(source, target, backup) {
  if (source === target || source.startsWith(join(target, sep))) {
    throw new Error('Source and staging directories must be separate');
  }
  if (!target.startsWith(join(source, sep))) return;
  if (!backup || !target.startsWith(join(source, 'backups', sep))) {
    throw new Error('Source and staging directories must be separate');
  }
  // The only allowed overlap is a new snapshot in the excluded history tree.
  let parent = source;
  for (const part of relative(source, target).split(sep).slice(0, -1)) {
    parent = join(parent, part);
    await directory(parent);
  }
}

// The caller freezes source writers, creates an empty private staging directory,
// and publishes it only on success. Never update the source or an existing library.
export async function copyLibrary(sourceDir, stagingDir, checkTarget, {backup = false} = {}) {
  if (await checkTarget() === false) throw new Error('Storage is unavailable');
  const from = resolve(sourceDir), to = resolve(stagingDir);
  await checkPaths(from, to, backup);
  const source = await directory(from);
  const target = await directory(to);
  if (source !== from || target !== to) await checkPaths(source, target, backup);
  if ((await readdir(target)).length) throw new Error('Staging directory must be empty');
  const stats = {files:1, bytes:await copyDatabase(source, target)};
  if (!backup) {
    for (const name of connections) {
      const file = join(source, name);
      const info = await inspect(file);
      if (!info) continue;
      if (!info.isFile()) throw new Error('Expected a regular connection file');
      await copyFile(file, join(target, name), stats);
    }
  }
  for (const name of backup ? folders : [...folders, 'backups']) {
    const path = join(source, name);
    if (await inspect(path)) await copyFolder(await directory(path), join(target, name), stats, name);
  }
  if (await checkTarget() === false) throw new Error('Storage is unavailable');
  return stats;
}
