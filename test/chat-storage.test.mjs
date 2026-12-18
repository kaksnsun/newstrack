import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ChatStorage} from '../public/chat-storage.js';
import {ChatStore} from '../chat-store.mjs';

function draft(id='draft'){
  return {id,scope:{type:'all',ids:[]},draft:'In progress',turns:[],updated:1};
}

async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'newstrack-chat-client-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=new ChatStore(dir);
  return async (path,input)=>{
    if(path==='chats')return {chats:await store.list()};
    if(path==='chats/save')return store.save(input.chat);
    if(path==='chats/import')return {imported:(await store.save(input.chat,{importOnly:true})).saved};
    if(path==='chats/delete')return store.remove(input.id,input.revision);
    throw Error(path);
  };
}

test('The local library saves drafts and turns for a separate browser and handles clearing a pending draft',async t=>{
  const api=await fixture(t), a=new ChatStorage(api), b=new ChatStorage(api);
  const chat=draft();
  a.save(chat);
  chat.draft='';
  a.save(chat);
  assert.equal(a.unsaved,true);
  assert.equal(await a.flush(),true);
  assert.equal(a.unsaved,false);
  const [loaded]=await b.load();
  assert.equal(loaded.draft,'');
  loaded.turns.push({role:'user',text:'Hello'});
  b.save(loaded);
  loaded.turns.push({role:'assistant',text:'Reply'});
  await b.save(loaded);
  assert.deepEqual(await a.load(),[loaded]);
});

test('queued writes follow the new branch after another client changes a revision',async t=>{
  const api=await fixture(t);
  const branches=[];
  const a=new ChatStorage(api), b=new ChatStorage(api,{onBranch:(c,id)=>branches.push([c.id,id])});
  const chat=draft();
  await a.save(chat);
  const [copy]=await b.load();
  chat.draft='Newer in first browser';
  await a.save(chat);
  await assert.rejects(b.remove(copy),/changed/);
  copy.draft='First edit';
  b.save(copy);
  copy.draft='Second edit';
  b.save(copy);
  assert.equal(await b.remove(copy),false);
  assert.equal(await b.flush(),true);
  assert.notEqual(copy.id,chat.id);
  assert.deepEqual(branches,[[copy.id,chat.id]]);
  const history=await b.load();
  assert.equal(history.length,2);
  assert.deepEqual(history.find(c=>c.id===chat.id),chat);
  assert.deepEqual(history.find(c=>c.id===copy.id),copy);
  assert.equal(await b.remove(copy),true);
  assert.deepEqual(await a.load(),[chat]);
});

function browser(chats){
  const values=new Map();
  const markers={getItem:key=>values.get(key)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  return {markers,read:async()=>chats,locks:null};
}

test('first launch reads IndexedDB without upgrading it and saves future drafts only to the server',async t=>{
  const storage=new ChatStorage(await fixture(t)), {markers}=browser([]);
  const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');
  t.after(()=>{
    if(previous)Object.defineProperty(globalThis,'indexedDB',previous);
    else delete globalThis.indexedDB;
  });
  const transactions=[];
  const old=draft('from-browser');
  let closed=false;
  const database={
    objectStoreNames:{contains:key=>key==='conversations'},
    transaction(...args){
      transactions.push(args);
      const transaction={objectStore:()=>({getAll:()=>({result:[old]})})};
      queueMicrotask(()=>transaction.oncomplete());
      return transaction;
    },
    close(){closed=true;}
  };
  Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:{open(...args){
    assert.deepEqual(args,['newstrack-chats']);
    const request={result:database};
    queueMicrotask(()=>request.onsuccess());
    return request;
  }}});
  assert.equal(await storage.migrateLegacy('default',{markers}),true);
  assert.equal(closed,true);
  const [migrated]=await storage.load();
  migrated.draft='Revised';
  await storage.save(migrated);
  assert.equal((await storage.load())[0].draft,'Revised');
  assert.deepEqual(old,draft('from-browser'));
  assert.deepEqual(transactions,[['conversations','readonly']]);
});

test('legacy chats migrate once to the first library without modifying originals or replacing existing records',async t=>{
  const api=await fixture(t), storage=new ChatStorage(api);
  const old=draft(), sameId=draft('existing');
  const legacy=browser([old,sameId]);
  await storage.save({...sameId,draft:'Newer library copy'});
  assert.equal(await storage.migrateLegacy('first',legacy),true);
  assert.deepEqual(old,draft());
  const chats=await storage.load();
  assert.equal(chats.length,2);
  assert.equal(chats.find(c=>c.id===sameId.id).draft,'Newer library copy');
  await storage.remove(chats.find(c=>c.id===old.id));
  const reopened=new ChatStorage(api);
  assert.equal(await reopened.migrateLegacy('first',legacy),true);
  assert.equal((await reopened.load()).length,1);
  const other=new ChatStorage(await fixture(t));
  assert.equal(await other.migrateLegacy('second',legacy),true);
  assert.deepEqual(await other.load(),[]);
});

test('partial migration preserves individual receipts and cannot resume in a different library',async t=>{
  const api=await fixture(t),legacy=browser([draft('a'),draft('b')]);
  const partial=new ChatStorage(async(path,input)=>{
    if(input?.chat?.id==='b')throw Error('Interrupted');
    return api(path,input);
  });
  assert.equal(await partial.migrateLegacy('first',legacy),false);
  const [saved]=await partial.load();
  assert.equal(saved.id,'a');
  await partial.remove(saved);
  const other=new ChatStorage(await fixture(t));
  await other.migrateLegacy('second',legacy);
  assert.deepEqual(await other.load(),[]);
  const retry=new ChatStorage(api);
  assert.equal(await retry.migrateLegacy('first',legacy),true);
  assert.deepEqual((await retry.load()).map(c=>c.id),['b']);
  assert.deepEqual(await legacy.read(),[draft('a'),draft('b')]);
});

test('legacy read errors can retry without overwriting the first migration destination',async t=>{
  const storage=new ChatStorage(await fixture(t)),legacy=browser([draft()]);
  await assert.rejects(storage.migrateLegacy('first',{...legacy,read:async()=>{throw Error('Blocked');}}),/Blocked/);
  assert.equal(await storage.migrateLegacy('first',legacy),true);
  assert.equal((await storage.load()).length,1);
  assert.equal(await storage.migrateLegacy('first',{...legacy,read:async()=>{throw Error('Already done');}}),true);
});

test('failed writes stay in memory, block storage changes, and retry with the latest local text',async t=>{
  const api=await fixture(t), reports=[];
  let failing=true;
  const storage=new ChatStorage((path,input)=>{
    if(failing)throw Error('Library offline');
    return api(path,input);
  },{onFailureChange:()=>reports.push(storage.failed.size)});
  const chat=draft();
  await storage.save(chat);
  assert.equal(storage.unsaved,true);
  assert.equal(await storage.flush(),false);
  assert.equal(await storage.remove(chat),false);
  chat.draft='Latest';
  failing=false;
  assert.equal(await storage.flush(),true);
  assert.equal(storage.unsaved,false);
  assert.deepEqual(await storage.load(),[chat]);
  assert.deepEqual(reports,[1,1,0]);
});
