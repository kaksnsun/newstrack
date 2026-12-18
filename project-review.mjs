import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {extractPresentation} from './presentation.mjs';
import {hash} from './core.mjs';

export async function cacheCandidate(dir,run,item){
 const key=hash(item.url);
 const folder=join(dir,'candidate-evidence',run.id);
 await mkdir(folder,{recursive:true});
 const {originalHTML,raw,...data}=item;
 const packed={...data,raw:Buffer.from(raw).toString('base64')};
 await writeFile(join(folder,key+'.gz'),gzipSync(JSON.stringify(packed)),{mode:0o600});
 return key;
}
export function findOutcome(project,input,activeRun){
 const run=activeRun&&activeRun.id===input.runId?activeRun:
  project.history?.find(r=>r.id===input.runId||r.sliceIds?.includes(input.runId));
 const type=input.type;
 if(!run||!['failed','filtered'].includes(type))throw new Error('This run is no longer available.');
 const entry=run.details?.[type]?.find(x=>x.url===input.url&&(!input.sliceId||input.sliceId===(x.sliceId||run.id))&&(input.runId===run.id||input.runId===x.sliceId));
 if(!entry)throw new Error('This item is no longer available.');
 return {entry,run};
}
export async function restoreCandidate(smart,s,input){
 const {entry,run}=findOutcome(s,input,smart.active.get(s.id)?.run);
 if(!['include','link','retry'].includes(input.action))throw new Error('Unknown review action');
 let item;
 if(input.action!=='link'){
  if(entry.archiveKey&&input.action!=='retry'){
   const file=join(smart.desk.dir,'candidate-evidence',entry.sliceId||run.id,entry.archiveKey+'.gz');
   const saved=JSON.parse(gunzipSync(await readFile(file)).toString());
   item={...saved,raw:Buffer.from(saved.raw,'base64')};
  }else item=await smart.content(entry,{includeDomains:[],excludeDomains:[]});
 }
 const publish=async()=>{
  const desk=smart.desk;
  if(desk.articleExcluded(entry.url)||desk.articleExcluded(item?.url))throw new Error('该报道已移出收件箱并设为自动过滤');
  let doc=desk.db.documents.find(d=>!d.readerOnly&&!d.supersededBy&&(d.id===entry.documentId||d.url===entry.url||d.url===item?.url));
  const manual={subscriptionId:s.id,subscriptionName:s.name,revision:s.revision,manual:true,reason:'Manually included',labels:[],evidence:[],createdAt:new Date().toISOString()};
  if(!doc){
   const extension=item?.extension||'json';
   doc=await desk.addDocument({sourceId:s.sourceId,identity:'smart-entry',title:item?.title||entry.title,url:item?.url||entry.url,blocks:item?.blocks||[],raw:item?.raw||Buffer.from(JSON.stringify({title:entry.title,url:entry.url})),extension,originalName:(entry.title||'Story')+'.'+extension,kind:item?.kind||'web',publisher:item?.publisher||new URL(entry.url).hostname,publishedAt:item?.publishedAt,pendingFullText:!item,smartMatches:{[s.id]:manual}});
   if(item?.html)doc.presentation=extractPresentation(item.html,doc,item.originalHTML||item.raw.toString());
  }else if(doc.pendingFullText&&item){
   let full=await desk.addDocument({sourceId:doc.sourceId,identity:'article:'+doc.id,parentId:doc.id,readerOnly:true,title:item.title||doc.title,url:item.url,blocks:item.blocks,raw:item.raw,extension:item.extension,kind:item.kind||'web',publisher:item.publisher||doc.sourceName,publishedAt:item.publishedAt||doc.publishedAt});
   full||=desk.db.documents.find(d=>d.parentId===doc.id&&!d.supersededBy);
   if(item.html)full.presentation=extractPresentation(item.html,full,item.originalHTML||item.raw.toString());
   full.read=doc.read;full.saved=doc.saved;full.parentCollectedAt=doc.collectedAt;
   doc.fullTextId=full.id;doc.pendingFullText=false;doc.title=full.title;doc.publishedAt=full.publishedAt;
  }
  delete doc.deletedAt;
  doc.smartMatches||={};doc.smartMatches[s.id]||=manual;
  const full=desk.db.documents.find(d=>d.id===doc.fullTextId);
  if(full){delete full.deletedAt;full.smartMatches={...doc.smartMatches};}
  entry.documentId=doc.id;entry.pendingFullText=!!doc.pendingFullText;
  await desk.persist();return {id:doc.id,pendingFullText:!!doc.pendingFullText};
 };
 const result=smart.publications.then(publish);smart.publications=result.catch(()=>{});return result;
}
