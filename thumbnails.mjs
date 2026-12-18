import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {extractPresentation,ensurePresentation,cachedImage} from './presentation.mjs';

const pending=new WeakMap(),queues=new WeakMap();
async function slot(desk,run){let q=queues.get(desk);if(!q){q={active:0,waiters:[]};queues.set(desk,q);}if(q.active>=3)await new Promise(resolve=>q.waiters.push(resolve));else q.active++;try{return await run();}finally{const next=q.waiters.shift();if(next)next();else q.active--;}}
function url(value,base){try{if(!value)return '';const u=new URL(value,base);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:'';}catch{return '';}}
async function discover(desk,doc){
 const existing=doc.thumbnail;if(existing&&Date.now()-Date.parse(existing.checkedAt)<(existing.src?86400000:900000))return existing.src;
 let src='';const full=desk.db.documents.find(d=>d.id===doc.fullTextId);
 if(full){await ensurePresentation(desk,full);src=full.presentation.images[0]?.src||'';}
 if(!src&&doc.presentation?.images?.length)src=doc.presentation.images[0].src;
 if(!src){try{const raw=await readFile(join(desk.dir,'originals',doc.originalFile),'utf8');
  if(doc.kind==='web')src=extractPresentation(raw,doc).images[0]?.src||'';
  else if(doc.kind==='rss'){const item=JSON.parse(raw).entry||{},html=item['content:encoded']||item.content||item.summary||'';src=extractPresentation(html,doc).images[0]?.src||url(item.enclosure?.type?.startsWith('image/')?item.enclosure.url:'',doc.url);}
 }catch{}}
 if(!src&&doc.kind==='rss'&&doc.url){try{const raw=await desk.fetcher(doc.url);if(/text\/html|application\/xhtml/i.test(raw.type))src=extractPresentation(raw.text,doc).images[0]?.src||'';}catch{}}
 doc.thumbnail={src,checkedAt:new Date().toISOString()};await desk.persist();return src;
}
export async function newsThumbnail(desk,doc){
 let locks=pending.get(desk);if(!locks){locks=new Map();pending.set(desk,locks);}if(locks.has(doc.id))return locks.get(doc.id);
 const work=slot(desk,async()=>{const src=await discover(desk,doc);if(!src)return null;try{return await cachedImage(desk,doc,src);}catch{doc.thumbnail={src:'',checkedAt:new Date().toISOString()};await desk.persist();return null;}}).finally(()=>locks.delete(doc.id));locks.set(doc.id,work);return work;
}
