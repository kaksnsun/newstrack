import {parseHTML} from 'linkedom';
import {Readability} from '@mozilla/readability';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

const normalize=s=>String(s||'').replace(/\s+/g,' ').trim();
function imageURL(value,base){if(!String(value||'').trim())return '';try{const u=new URL(value,base);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:'';}catch{return '';}}
// Presentation is supplementary: paragraph text, IDs and historical citations never change.
export function extractPresentation(html,doc,originalHTML=html){
 const {document}=parseHTML('<html><body>'+html+'</body></html>');
 document.querySelectorAll('script,style,noscript,iframe,svg,nav,footer').forEach(n=>n.remove());
 const kinds={},headingLevels={},images=[],seen=new Set();let afterParagraph='';
 for(const node of document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,blockquote,img')){
  if(node.tagName==='IMG'){
   if(node.closest('header'))continue;
   let src=node.getAttribute('data-src')||node.getAttribute('data-original')||node.getAttribute('data-lazy-src')||node.getAttribute('src');
   if(!src||/^data:/i.test(src))src=(node.getAttribute('srcset')||node.getAttribute('data-srcset')||'').split(',').at(-1)?.trim().split(/\s+/)[0];
   src=imageURL(src,doc.url);if(!src||seen.has(src))continue;
   const width=Number(node.getAttribute('width')),height=Number(node.getAttribute('height'));if((width&&width<80)||(height&&height<60))continue;
   seen.add(src);images.push({src,alt:node.getAttribute('alt')||'',caption:normalize(node.closest('figure')?.querySelector('figcaption')?.textContent),afterParagraph});if(images.length>=24)break;
  }else{
   const text=normalize(node.textContent);if(!text)continue;
   const matches=doc.paragraphs.filter(p=>normalize(p.text)===text||text.includes(normalize(p.text)));
   for(const p of matches){afterParagraph=p.id;const kind=/^H[1-6]$/.test(node.tagName)?'heading':node.tagName==='LI'?'list':node.tagName==='BLOCKQUOTE'?'quote':'paragraph';if(kind!=='paragraph')kinds[p.id]=kind;if(kind==='heading')headingLevels[p.id]=Number(node.tagName.slice(1));}
  }
 }
 const original=parseHTML(originalHTML).document;
 const hero=imageURL(original.querySelector('meta[property="og:image"],meta[name="twitter:image"]')?.getAttribute('content')||'',doc.url);
 if(hero&&!seen.has(hero))images.unshift({src:hero,alt:doc.title||'',caption:'',afterParagraph:''});
 const liveblog=liveblogLayout(originalHTML,doc);if(liveblog)Object.assign(kinds,liveblog.kinds);
 return {version:4,kinds,headingLevels,images:images.slice(0,24),...(liveblog?{liveblog}: {})};
}
export async function ensurePresentation(desk,doc){
 if(doc.presentation?.version===4)return doc;
 let html='',originalHTML='';
 if(['rss','web'].includes(doc.kind)){
  try{const raw=await readFile(join(desk.dir,'originals',doc.originalFile),'utf8');originalHTML=raw;
   if(doc.kind==='rss'){const entry=JSON.parse(raw).entry||{};html=entry['content:encoded']||entry.content||entry.summary||'';}else{const parsed=parseHTML(raw);html=new Readability(parsed.document,{charThreshold:80}).parse()?.content||raw;}
  }catch{}
 }
 doc.presentation=extractPresentation(html,doc,originalHTML);await desk.persist();return doc;
}
export async function articleImage(desk,doc,index){
 await ensurePresentation(desk,doc);const item=doc.presentation.images[index];if(!item)throw new Error('图片不存在');
 return cachedImage(desk,doc,item.src);
}
export async function cachedImage(desk,doc,src){
 if(desk.checkStorage)await desk.checkStorage();
 const key=createHash('sha256').update(doc.id+':'+src).digest('hex'),folder=join(desk.dir,'images');await mkdir(folder,{recursive:true});
 try{const bytes=await readFile(join(folder,key)),type=await readFile(join(folder,key+'.type'),'utf8');return {bytes,type};}catch{}
 const result=await desk.fetcher(src);const type=result.type.split(';')[0].toLowerCase();
 if(!['image/jpeg','image/png','image/webp','image/gif','image/avif'].includes(type))throw new Error('来源未返回支持的图片');
 if(!result.bytes?.length||result.bytes.length>8_000_000)throw new Error('图片无效或超过 8 MB');
 if(desk.checkStorage)await desk.checkStorage();
 await writeFile(join(folder,key),result.bytes);await writeFile(join(folder,key+'.type'),type);return {bytes:result.bytes,type};
}

export async function readingDocument(desk,doc){
 await ensurePresentation(desk,doc);
 const parent=doc.parentId?desk.db.documents.find(d=>d.id===doc.parentId):doc;
 const full=desk.db.documents.find(d=>d.id===parent?.fullTextId);
 const savedAnalyses=Object.assign({},parent?.analyses||{},full?.analyses||{},doc.analyses||{});
 const {knowledge,...article}=doc;
 return {...article,savedAnalyses};
}

function liveblogLayout(originalHTML,doc){
 const {document}=parseHTML(originalHTML);const blocks=[...document.querySelectorAll('article.block,article[id^="block-"]')];
 if(blocks.length<2)return null;
 const indexIds=[],hiddenIds=[],bylineIds=[],captionIds=[],kinds={},entries=[],claimed=new Set();
 const keyTitles=new Set(blocks.flatMap(b=>[...b.querySelectorAll('h2,h3')].map(n=>normalize(n.textContent))));
 const start=doc.paragraphs.findIndex(p=>normalize(p.text)==='Key events');
 if(start>=0){for(let i=start;i<doc.paragraphs.length;i++){const p=doc.paragraphs[i],text=normalize(p.text);if(i===start||/^\d+\s*[mhds]\s+ago$/i.test(text)||keyTitles.has(text)||(i>start&&/^\d+\s*[mhds]\s+ago$/i.test(normalize(doc.paragraphs[i-1].text))&&text.length<240))indexIds.push(p.id);else break;}}
 for(const p of doc.paragraphs)if(normalize(p.text)==='From'||/^\d+\s*[mhds]\s+ago$/i.test(normalize(p.text)))hiddenIds.push(p.id);
 for(const block of blocks){
  const header=block.querySelector('header'),time=header?.querySelector('time');let stamp=normalize(header?.textContent).match(/\d{1,2}[.:]\d{2}\s*GMT/)?.[0]||'';
  const datetime=time?.getAttribute('datetime')||time?.getAttribute('dateTime')||'';
  if(!stamp&&datetime&&!Number.isNaN(Date.parse(datetime)))stamp=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',hour:'2-digit',minute:'2-digit'}).format(new Date(datetime))+' GMT';
  const author=header?.querySelector('img')?.getAttribute('alt')||'';
  const title=normalize(header?.querySelector('h2,h3')?.textContent);
  const ids=[];
  for(const node of block.querySelectorAll('p,h2,h3,blockquote,figcaption')){
   const text=normalize(node.textContent);if(!text)continue;
   for(const p of doc.paragraphs){if(claimed.has(p.id)||indexIds.includes(p.id)||hiddenIds.includes(p.id))continue;
    if(text===normalize(p.text)||text.includes(normalize(p.text))){ids.push(p.id);claimed.add(p.id);if(/^H[23]$/.test(node.tagName))kinds[p.id]='heading';if(node.tagName==='FIGCAPTION')captionIds.push(p.id);}
   }
  }
  if(author){for(const p of doc.paragraphs)if(normalize(p.text)===author&&!indexIds.includes(p.id)){bylineIds.push(p.id);if(!ids.includes(p.id)&&!claimed.has(p.id)){ids.push(p.id);claimed.add(p.id);}}}
  ids.sort((a,b)=>doc.paragraphs.findIndex(p=>p.id===a)-doc.paragraphs.findIndex(p=>p.id===b));
  if(ids.length)entries.push({pinned:!block.id,paragraphId:ids[0],paragraphIds:ids,time:stamp,datetime,title,author});
 }
 return {entries,indexIds,hiddenIds,bylineIds,captionIds,kinds};
}
