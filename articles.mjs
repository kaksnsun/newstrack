import {leadEvidence} from './briefing-evidence.mjs';
import {indexGeography} from './geography.mjs';
import { parseHTML } from 'linkedom';
import { Readability } from '@mozilla/readability';
import { textBlocks } from './core.mjs';
import {extractPresentation} from './presentation.mjs';
import {communityContent} from './community-content.mjs';

const pending=new WeakMap();
export function activeDownloads(desk){
 return new Set(pending.get(desk)?.keys());
}
export async function resolveArticle(desk,id,{force=false,prepared}={}){
 const doc=desk.db.documents.find(d=>d.id===id);if(!doc)throw new Error('新闻不存在');
 const cached=desk.db.documents.find(d=>d.id===doc.fullTextId);if(cached&&!force)return {document:cached,status:'full'};
 if(doc.kind!=='rss'&&!doc.pendingFullText&&!cached)return {document:doc,status:'original'};
 let locks=pending.get(desk);if(!locks){locks=new Map();pending.set(desk,locks);}if(locks.has(id))return locks.get(id);
 const task=(async()=>{
  try{
   let raw,article,blocks;
   if(!prepared){
    raw=await desk.fetcher(doc.url);if(!/text\/html|application\/xhtml/i.test(raw.type))throw new Error('原始网址未返回可读取的网页正文');
    // Link-only saves and retries use the same original as automatic collection.
    prepared=communityContent(raw,raw.url||doc.url);
   }
   if(prepared){
    raw={url:prepared.url,bytes:prepared.raw,text:prepared.originalHTML};
    article={title:prepared.title,content:prepared.html,publishedTime:prepared.publishedAt};
    blocks=prepared.blocks;
   }else{
    const {document}=parseHTML(raw.text);article=new Readability(document,{charThreshold:120}).parse();
    if(!article?.content)throw new Error('原网页没有可提取的正文');
    blocks=textBlocks(article.content);const text=blocks.join('\n\n');
    if(text.length<200||text.length<=doc.paragraphs.reduce((n,p)=>n+p.text.length,0)+40)throw new Error('未能从原网页获取更多正文');
    if(/subscribe to (continue|read)|sign in to continue reading|订阅后阅读|付费后阅读/i.test(text.slice(0,600)))throw new Error('原文需要订阅或登录，无法直接读取');
   }
   let full=await desk.addDocument({sourceId:doc.sourceId,title:article.title||doc.title,blocks,raw:raw.bytes||Buffer.from(raw.text),extension:prepared?.extension||'html',originalName:(article.title||doc.title)+'.'+(prepared?.extension||'html'),url:raw.url,publishedAt:doc.publishedAt||article.publishedTime,kind:'web',identity:'article:'+doc.id,readerOnly:true,parentId:doc.id});
   if(!full)full=desk.db.documents.find(d=>d.identity==='article:'+doc.id&&!d.supersededBy);
   if(doc.smartMatches){full.smartMatches={...doc.smartMatches};if(!full.geography?.locations.length)full.geography=indexGeography(full);}
   if(article.content)full.presentation=extractPresentation(article.content,full,raw.text);
   full.saved=doc.saved;full.read=doc.read;full.downloadedAt=new Date().toISOString();full.parentCollectedAt=doc.collectedAt;full.collectedDay=doc.collectedDay;doc.fullTextId=full.id;
   if(doc.pendingFullText){
    full.sourceName=doc.sourceName;full.leadEvidence=leadEvidence(full);
    doc.title=full.title;doc.publishedAt=full.publishedAt;
    for(const project of desk.db.smartSubscriptions||[])for(const run of project.history||[])for(const entry of [...(run.details?.filtered||[]),...(run.details?.failed||[])])if(entry.documentId===doc.id)entry.pendingFullText=false;
   }
   doc.pendingFullText=false;delete doc.fullTextFailures;doc.fullTextError='';doc.fullTextCheckedAt=new Date().toISOString();await desk.persist();return {document:full,status:'full'};
  }catch(error){if(doc.pendingFullText)doc.fullTextFailures=(doc.fullTextFailures||0)+1;doc.fullTextError=error.message;doc.fullTextCheckedAt=new Date().toISOString();await desk.persist();return {document:doc,status:'feed',error:error.message};}
  finally{locks.delete(id);}
 })();locks.set(id,task);return task;
}

// Share the download budget across the background queue and simultaneous briefings.
// The reader also joins the same URL's in-flight resolveArticle promise by document ID.
const pools=new WeakMap();
function due(doc){
 return !doc.fullTextError||!(Date.parse(doc.fullTextCheckedAt)>Date.now()-30*60_000);
}
export async function prepareArticles(desk,docs,onProgress,{retry=false,retryFailedFeeds=false,signal}={}){
 let pool=pools.get(desk);
 if(!pool){pool=new Map();pools.set(desk,pool);}
 const needsText=d=>d.pendingFullText||(retryFailedFeeds&&d.kind==='rss'&&!d.fullTextId&&d.fullTextError);
 const missing=docs.filter(needsText);
 const counts={total:docs.length,ready:docs.length-missing.length,pending:missing.length,failed:0};
 const notify=()=>{if(!signal?.aborted)onProgress?.({...counts});};
 notify();
 let next=0;
 async function worker(){
  while(next<missing.length){
   signal?.throwIfAborted();
   const d=missing[next++];
   while(pool.size>=4&&!pool.has(d.id))await Promise.race(pool.values());
   signal?.throwIfAborted();
   if(!d.deletedAt&&!d.supersededBy&&needsText(d)&&(retry||due(d))){
    if(!pool.has(d.id))pool.set(d.id,resolveArticle(desk,d.id).finally(()=>pool.delete(d.id)));
    await pool.get(d.id);
   }
   counts.pending--;
   if(needsText(d))counts.failed++;else counts.ready++;
   notify();
  }
 }
 // Leave shared reader/background downloads intact, but detach this briefing immediately.
 const work=Promise.all(Array.from({length:Math.min(4,missing.length)},worker));
 if(!signal)await work;
 else{
  let abort;
  const cancelled=new Promise((_,reject)=>{abort=()=>reject(signal.reason);signal.addEventListener('abort',abort,{once:true});});
  try{await Promise.race([work,cancelled]);}finally{signal.removeEventListener('abort',abort);}
 }
 return counts;
}
export async function prepareHeadlines(desk){
 const docs=desk.db.documents.filter(d=>d.pendingFullText&&!d.deletedAt&&!d.supersededBy&&(d.fullTextFailures||0)<3&&due(d)
  &&Object.values(d.smartMatches||{}).some(m=>m.screeningMode==='title')).slice(0,8);
 if(docs.length)await prepareArticles(desk,docs);
}
