import { randomUUID } from 'node:crypto';
import { Desk } from './core.mjs';
import { Workflow } from './workflow.mjs';
import { SmartSubscriptions } from './smart.mjs';
import { ChatStore } from './chat-store.mjs';
import { LibraryStorage, revealFolder } from './storage.mjs';
import { createBackup, listBackups } from './backups.mjs';
import { join } from 'node:path';
import { prepareHeadlines } from './articles.mjs';
import { prepareKnowledge } from './knowledge.mjs';

const busy = '正在处理任务，请在任务完成后重试。';
const offline = '无法访问数据文件夹。请检查位置和读写权限后重试。';

// One library owns the whole runtime, including the scheduler and model queues.
// Never change the directory of a running Desk.
export class Libraries {
  constructor({dir,chooseFolder,fetcher,smartOptions}) {
    this.storage = new LibraryStorage(dir,chooseFolder);
    this.fetcher = fetcher;
    this.smartOptions = smartOptions;
    this.id = randomUUID();
    this.inFlight = 0;
    this.background = new Set();
  }
  async init() {
    await this.storage.init();
    try { this.current = await this.build(this.storage.selection); }
    catch (error) {
      if (this.storage.selection.id === 'default') throw error;
      this.offline = true;
    }
    return this;
  }
  async build(selection) {
    const {dir,checkStorage} = await this.storage.open(selection);
    const desk = await new Desk(dir,{fetcher:this.fetcher,checkStorage}).init();
    const workflow = await new Workflow(desk).init();
    const smart = await new SmartSubscriptions(desk,workflow,this.smartOptions).init();
    return {desk,workflow,smart,chats:new ChatStore(dir)};
  }
  status() {
    const {directory,id:libraryId} = this.storage.selection;
    return {id:this.id,mode:'local',libraryId,directory,offline:!!this.offline};
  }
  async options() {
    if (!this.offline) {
      try { await this.check(); } catch { /* A missing folder can be reconnected. */ }
    }
    return this.status();
  }
  async check() {
    if (this.offline || !this.current) throw Error(offline);
    if (this.current.desk.checkStorage) {
      try { await this.current.desk.checkStorage(); }
      catch { this.offline = true; throw Error(offline); }
    }
  }
  async change(input) {
    if (!input?.id || input.id !== this.id) throw Error('存储位置已变更，请刷新页面。');
    const {action,ticket}=input;
    if(this.changing)throw Error(busy);
    if (action === 'choose') {
      await this.check();
      return this.storage.choose();
    }
    if (action === 'reveal') {
      await this.check();
      const dir=this.current.desk.dir;
      if (input.name && !(await listBackups(dir)).some(item=>item.name===input.name))
        throw Error('找不到该备份。');
      await revealFolder(input.name ? join(dir,'backups') : dir,input.name);
      return {ok:true};
    }
    if (!['backup','move','retry'].includes(action)) throw Error('无效的储存操作');
    if (action==='retry'&&!this.offline) return this.status();
    if (action!=='retry'&&this.offline) throw Error(offline);
    const old = this.current;
    const {desk,workflow,smart} = old || {};
    if (this.inFlight || this.background.size || old && (
      smart.active.size || desk.syncing.size || workflow.summaryActive || workflow.geoActive ||
      workflow.modelActivities.size || workflow.downloadingIds().size ||
      [...workflow.jobs.values()].some(job=>job.status === 'running')
    )) throw Error(busy);
    this.changing = true;
    let next;
    try {
      if (old && !this.offline) {
        await this.check();
        await Promise.all([desk.queue,workflow.connectionQueue,smart.queue,smart.publications]);
      }
      if (action === 'backup') {
        const backup=await createBackup(desk.dir,'manual',()=>this.check());
        return {backup};
      }
      const choice = action==='move' ? await this.storage.move(ticket,()=>this.check()) : this.storage.selection;
      next = await this.build(choice);
      await next.desk.checkStorage?.();
      if (action==='move') await this.storage.commit(choice);
      this.current = next;
      this.id = randomUUID();
      this.offline = false;
      old?.smart.close();
      return this.status();
    } catch (error) {
      next?.smart.close();
      if (error.code === 'ENOSPC') throw Error('磁盘空间不足，请清理后重试。');
      if (error.code) throw Error(offline);
      throw error;
    } finally { this.changing = false; }
  }
  async run(key, work) {
    if (this.offline || this.changing || this.background.has(key)) return;
    this.background.add(key);
    try {
      await this.check();
      await work(this.current);
    } catch (error) {
      if (!this.offline) console.error('Background task',key,error.message);
    } finally { this.background.delete(key); }
  }
  start() {
    this.collection = setInterval(()=>{
      void this.run('collect',({smart})=>smart.tick());
      void this.run('headlines',({desk})=>prepareHeadlines(desk));
      void this.run('knowledge',({desk})=>prepareKnowledge(desk));
      void this.run('summaries',async ({workflow})=>{
        await workflow.summarizeNext();
        await workflow.reviewNextLocation();
      });
    },15000).unref();
    this.briefings = setInterval(()=>void this.run('briefings',({workflow})=>workflow.tick()),30000).unref();
  }
  close() {
    clearInterval(this.collection);
    clearInterval(this.briefings);
    this.current?.smart.close();
  }
}
