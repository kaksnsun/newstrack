// The old database is a read-only migration source. Do not create it on a
// fresh install, upgrade its schema or remove the original conversations.
async function readLegacyChats(){
  const database=await new Promise((resolve,reject)=>{
    const request=indexedDB.open('newstrack-chats');
    request.onupgradeneeded=()=>{request.transaction.abort();resolve(null);};
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  if(!database)return [];
  try{
    if(!database.objectStoreNames.contains('conversations'))return [];
    return await new Promise((resolve,reject)=>{
      const transaction=database.transaction('conversations','readonly');
      const request=transaction.objectStore('conversations').getAll();
      transaction.oncomplete=()=>resolve(request.result);
      transaction.onabort=()=>reject(transaction.error);
    });
  }finally{database.close();}
}

// This marker belongs to the browser origin, *not* the selected library.
// Bind the first destination before importing so a failed import cannot
// accidentally resume into another library. Keep individual receipts until
// the import completes so retrying will not resurrect a deleted conversation.
const migrationKey='newstrack-browser-chat-import-v1';

export class ChatStorage {
  constructor(api,{onBranch=()=>{},onFailureChange=()=>{}}={}){
    this.api=api;
    this.onBranch=onBranch;
    this.onFailureChange=onFailureChange;
    this.writes=new WeakMap();
    this.pending=new Set();
    this.failed=new Set();
  }
  signature(chat){
    // Turns are append-only. A change in draft text or turn count needs saving.
    return JSON.stringify([chat.draft,chat.turns.length]);
  }
  async load(){
    const {chats}=await this.api('chats');
    for(const chat of chats){
      if(chat.scope?.filters)delete chat.scope.filters.topic;
      this.writes.set(chat,{signature:this.signature(chat)});
    }
    return chats;
  }
  // A chat can change ID if another browser advanced its revision. Queue
  // writes by the object and attach its latest ID/revision at send time.
  save(chat){
    const previous=this.writes.get(chat);
    if(!previous&&!this.failed.has(chat)&&!chat.revision&&!chat.draft&&!chat.turns.length)return;
    const signature=this.signature(chat);
    if(previous?.signature===signature)return previous.write;
    const snapshot=structuredClone(chat);
    this.pending.add(chat);
    const write=(previous?.write||Promise.resolve()).then(async()=>{
      snapshot.id=chat.id;
      snapshot.revision=chat.revision;
      const {id,revision,saved}=await this.api('chats/save',{chat:snapshot});
      if(!saved||!id||!revision)throw Error('Chat was not saved');
      const oldId=chat.id;
      Object.assign(chat,{id,revision});
      if(id!==oldId)this.onBranch(chat,oldId);
      if(this.failed.delete(chat))this.onFailureChange();
    }).catch(()=>{
      if(this.writes.get(chat)?.write!==write)return;
      this.writes.delete(chat);
      this.failed.add(chat);
      this.onFailureChange();
    }).finally(()=>{
      if(this.writes.get(chat)?.write===write||!this.writes.has(chat))this.pending.delete(chat);
    });
    this.writes.set(chat,{signature,write});
    return write;
  }
  get unsaved(){return this.failed.size>0||this.pending.size>0;}
  async flush(){
    for(const chat of this.failed)this.save(chat);
    await Promise.all([...this.pending].map(chat=>this.writes.get(chat)?.write));
    return !this.unsaved;
  }
  async remove(chat){
    if(chat.revision==null||this.pending.has(chat)||this.failed.has(chat))return false;
    const {deleted}=await this.api('chats/delete',{id:chat.id,revision:chat.revision});
    return deleted;
  }
  async migrateLegacy(libraryId,{read=readLegacyChats,markers=localStorage,locks=globalThis.navigator?.locks}={}){
    const migrate=async()=>{
      const state=JSON.parse(markers.getItem(migrationKey)||'null');
      if(state&&(state.done||state.libraryId!==libraryId))return true;
      if(!state)markers.setItem(migrationKey,JSON.stringify({libraryId}));
      const chats=await read();
      let complete=true;
      for(const chat of chats){
        if(!chat.turns?.length&&!chat.draft)continue;
        const key=migrationKey+':'+chat.id;
        if(markers.getItem(key)==='1')continue;
        try{
          // Reserve space before sending. Both "imported" and "already
          // present" are durable outcomes for this ID.
          markers.setItem(key,'0');
          const result=await this.api('chats/import',{chat});
          if(typeof result.imported!=='boolean')throw Error('Missing import result');
          markers.setItem(key,'1');
        }catch{complete=false;}
      }
      if(complete){
        markers.setItem(migrationKey,JSON.stringify({libraryId,done:true}));
        for(const chat of chats)markers.removeItem(migrationKey+':'+chat.id);
      }
      return complete;
    };
    return locks?.request?locks.request(migrationKey,migrate):migrate();
  }
}
