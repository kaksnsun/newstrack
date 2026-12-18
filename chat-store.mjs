import {createHash, randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {mkdir, open, readdir, rename, unlink} from 'node:fs/promises';
import {join} from 'node:path';

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const strings = value => Array.isArray(value) && value.every(item => typeof item === 'string');
const revision = value => Number.isSafeInteger(value) || (typeof value === 'string' && value.length <= 128);

// Hash IDs so legacy IDs are safe on both case-sensitive and case-insensitive volumes.
function filename(id) {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-][a-zA-Z0-9_:.-]{0,127}$/.test(id))
    throw new Error('Invalid conversation ID');
  return createHash('sha256').update(id).digest('hex') + '.json';
}

function validTurn(turn) {
  if (!record(turn) || !['user', 'assistant'].includes(turn.role)) return false;
  if (turn.role === 'assistant' && turn.search && !turn.status)
    return Array.isArray(turn.results) && turn.results.every(hit => record(hit) && typeof hit.text === 'string');
  return typeof turn.text === 'string' &&
    (turn.citations == null || (Array.isArray(turn.citations) && turn.citations.every(record)));
}

function validate(chat) {
  const scope = chat?.scope;
  if (!record(chat) || !record(scope) || typeof scope.type !== 'string' || !scope.type ||
      !strings(scope.ids ?? []) || (scope.filters != null && !record(scope.filters)) ||
      (scope.type === 'inbox' && !record(scope.filters)) ||
      ((scope.type === 'projects' || scope.filters?.subscriptionIds != null) && !strings(scope.filters?.subscriptionIds)) ||
      !Array.isArray(chat.turns) || !chat.turns.every(validTurn) ||
      (chat.draft != null && typeof chat.draft !== 'string') ||
      (chat.revision != null && !revision(chat.revision)) ||
      (chat.updated != null && (!Number.isFinite(chat.updated) || !Number.isFinite(+new Date(chat.updated)))))
    throw new Error('Invalid conversation');
  return {...chat, scope:{...scope, ids:scope.ids ?? []}, draft:chat.draft ?? '', updated:chat.updated ?? 0};
}

async function readChat(dir, name) {
  let file;
  try {
    file = await open(join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.nlink !== 1) throw new Error('Invalid conversation file');
    const chat = validate(JSON.parse(await file.readFile('utf8')));
    if (filename(chat.id) !== name) throw new Error('Conversation ID mismatch');
    return chat;
  } finally {
    await file.close();
  }
}

async function writeChat(dir, chat) {
  const temp = join(dir, '.' + randomUUID() + '.tmp');
  const file = await open(temp, 'wx', 0o600);
  try {
    try {
      await file.writeFile(JSON.stringify(chat));
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temp, join(dir, filename(chat.id)));
  } catch (err) {
    await unlink(temp).catch(() => {});
    throw err;
  }
}

// One writer per desk, like Desk.persist(). Serialize the revision check with
// the rename, including when two browser tabs save the same chat concurrently.
export class ChatStore {
  #queue = Promise.resolve();
  #dir;
  constructor(dataDir) {
    this.#dir = join(dataDir, 'chats');
  }
  #run(action) {
    const task = this.#queue.then(async () => {
      // Never create a missing data root when a volume is unavailable.
      try { await mkdir(this.#dir, {mode:0o700}); }
      catch (err) { if (err.code !== 'EEXIST') throw err; }
      const dir = await open(this.#dir, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
      try {
        if ((await dir.stat()).mode & 0o077) await dir.chmod(0o700);
        return await action(this.#dir);
      } finally {
        await dir.close();
      }
    });
    this.#queue = task.catch(() => {});
    return task;
  }
  list() {
    return this.#run(async dir => {
      const chats = [];
      for (const name of await readdir(dir)) {
        if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
        const chat = await readChat(dir, name);
        if (chat) chats.push(chat);
      }
      return chats.sort((a,b) => b.updated - a.updated);
    });
  }
  save(input, {importOnly = false} = {}) {
    return this.#run(async dir => {
      const chat = validate(input);
      const existing = await readChat(dir, filename(chat.id));
      if (existing && importOnly) return {id:existing.id, revision:existing.revision, saved:false};
      if (existing && existing.revision !== chat.revision) chat.id = randomUUID();
      if (!importOnly || chat.revision == null) chat.revision = randomUUID();
      await writeChat(dir, chat);
      return {id:chat.id, revision:chat.revision, saved:true};
    });
  }
  remove(id, expectedRevision) {
    return this.#run(async dir => {
      const name = filename(id);
      const chat = await readChat(dir, name);
      if (!chat) return {deleted:false};
      if (expectedRevision !== undefined && expectedRevision !== chat.revision)
        throw new Error('Conversation changed. Refresh before deleting.');
      await unlink(join(dir, name));
      return {deleted:true};
    });
  }
}
