import {prepared,forgetEventGroups} from './knowledge.mjs';
import {cleanupStories} from './public/inbox-cleanup.js';
import {inboxPattern,matchPriority} from './public/search-match.js';
import {summarySource,summaryStatus,summaryPreview} from './public/story-summary.js';
import {indexGeography,needsGeoIndex} from './geography.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { parseHTML } from 'linkedom';
import { Readability } from '@mozilla/readability';
import Parser from 'rss-parser';
import { fetchPublic, canonicalURL } from './network.mjs';
import { parseModelResponse, decodeModelBody, qwenCanDisableThinking, directAnswerMessages } from './model-response.mjs';
import { postModel } from './model-transport.mjs';
import {readModelStream} from './model-stream.mjs';
import { setTimeout as delay } from 'node:timers/promises';

export const hash=text=>createHash('sha256').update(text).digest('hex');
export const day=value=>value ? new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value)) : '';
export function textBlocks(html) {
  const {document}=parseHTML(`<html><body>${html}</body></html>`);
  document.querySelectorAll('script,style,noscript,iframe,svg').forEach(n=>n.remove());
  document.querySelectorAll('p,div,section,h1,h2,h3,h4,li,br,blockquote').forEach(n=>n.appendChild(document.createTextNode('\n\n')));
  return document.body.textContent.replace(/[ \t]+/g,' ').split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean);
}
export function terms(text='') {
  const clean=text.toLowerCase();
  const en=clean.match(/[a-z0-9][a-z0-9._-]*/g)||[];
  const zh=clean.match(/[\u3400-\u9fff]+/g)||[];
  return [...new Set([...en,...zh.flatMap(s=>s.length===1?[s]:Array.from({length:s.length-1},(_,i)=>s.slice(i,i+2)))])].filter(x=>!['的','了','有哪些','关于','帮我','什么','一下','新闻','梳理','检索','总结','时间','线','这个','哪些','通过','请帮','按时','间线','近期','最近'].includes(x));
}
const dayFormatters=new Map();
function documentDay(doc,timeZone){
  if(!timeZone)return doc.publishedDay||doc.collectedDay;
  if(!dayFormatters.has(timeZone)){
    dayFormatters.set(timeZone,new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}));
  }
  return dayFormatters.get(timeZone).format(new Date(doc.publishedAt||doc.parentCollectedAt||doc.collectedAt));
}
export function validSubscriptionIds(ids){
  return Array.isArray(ids)&&ids.length>0&&ids.every(id=>typeof id==='string'&&id.trim().length>0);
}
export function eligible(doc,filters={}) {
  if(doc.deletedAt&&!filters.documentIds?.includes(doc.id))return false;
  const {subscriptionId,subscriptionIds,smartLabel}=filters;
  if(subscriptionIds!==undefined&&!validSubscriptionIds(subscriptionIds))return false;
  if(subscriptionId||subscriptionIds||smartLabel){
    // A shared story must carry the requested label in one of the selected projects.
    const matches=doc.smartMatches||{};
    if(!Object.keys(matches).some(id=>matches[id]&&(!subscriptionId||id===subscriptionId)
      &&(!subscriptionIds||subscriptionIds.includes(id))&&(!smartLabel||matches[id].labels?.includes(smartLabel))))return false;
  }
  const inScope=(!doc.supersededBy||filters.documentIds?.includes(doc.id)) && (!doc.fullTextId||filters.documentIds?.includes(doc.id)) && (!filters.documentIds||filters.documentIds.includes(doc.id)) && (!filters.saved||doc.saved) && (!filters.unread||!doc.read) && (!filters.read||doc.read) && (!filters.source||doc.sourceId===filters.source) && (!filters.sourceKind||(filters.sourceKind==='smart'?Object.keys(doc.smartMatches||{}).length>0:doc.kind===filters.sourceKind)) && (!filters.publisher||doc.sourceName===filters.publisher);
  if(!inScope||!(filters.from||filters.to||filters.date))return inScope;
  const d=documentDay(doc,filters.timeZone);
  return (!filters.date||d===filters.date)&&(!filters.from||d>=filters.from)&&(!filters.to||d<=filters.to);
}
export function inboxTerms(query){
  const words=query.toLowerCase().split(/\s+/u).flatMap(part=>{
    // Keep numeric groups and literals like C++ intact. Still allow overlapping
    // Chinese bigrams and partial English words as a lower-priority fallback.
    if(/^\d+(?:[.,]\d+)*$/.test(part))return [part];
    const tokens=terms(part);
    if(tokens.length===1&&tokens[0].length===1&&/^[a-z]$/.test(tokens[0]))return [part];
    return tokens.map(token=>token.replace(/^(\d+)\.$/,'$1'));
  });
  return [...new Set(words)];
}

// Inbox results rank stories, while retrieve() ranks evidence for model prompts.
export function searchInbox(docs,query,filters={},limit=80){
  const phrase=query.trim();
  if(!phrase)return [];
  const exact=new RegExp(inboxPattern(phrase,true),'iu');
  const parts=inboxTerms(phrase).map(word=>new RegExp(inboxPattern(word),'iu'));
  const count=text=>parts.reduce((n,pattern)=>n+Number(pattern.test(text)),0);
  // The inbox may show a feed headline that a publisher changed on its site.
  const feedTitles=new Map();
  for(const d of docs)if(d.fullTextId&&!d.deletedAt&&!d.supersededBy)feedTitles.set(d.fullTextId,d.title);
  const stories=[];
  for(const doc of docs){
    if(!eligible(doc,filters))continue;
    const feed=feedTitles.get(doc.id);
    const title=feed&&feed!==doc.title&&(exact.test(feed)||(!exact.test(doc.title)&&count(feed)>count(doc.title)))?feed:doc.title;
    const titleExact=exact.test(title),titleCount=count(title);
    const passages=[];
    for(const p of doc.paragraphs){
      const bodyExact=exact.test(p.text),hits=count(p.text);
      if(bodyExact||hits)passages.push({p,bodyExact,hits});
    }
    if(!titleExact&&!titleCount&&!passages.length)continue;
    passages.sort((a,b)=>Number(b.bodyExact)-Number(a.bodyExact)||b.hits-a.hits);
    const matchType=titleExact?'title':passages[0]?.bodyExact?'body':'related';
    const date=doc.publishedDay||doc.collectedDay||'';
    const base={docId:doc.id,title,date,url:doc.url,sourceName:doc.sourceName,matchType};
    // A headline can match even before the download. Never label unrelated
    // paragraphs as evidence just because the headline matched.
    const hits=passages.length?passages.slice(0,3).map(({p})=>({...base,paragraphId:p.id,page:p.page,text:p.text}))
      :[{...base,titleOnly:true,text:''}];
    stories.push({matchType,at:doc.publishedAt||doc.parentCollectedAt||doc.collectedAt||date,
      score:titleCount*2+(passages[0]?.hits||0)*3,hits});
  }
  stories.sort((a,b)=>matchPriority[b.matchType]-matchPriority[a.matchType]||
    (a.matchType==='related'?b.score-a.score:0)||b.at.localeCompare(a.at));
  // Spend the result budget on distinct stories before extra excerpts.
  const found=[];
  for(let i=0;i<3&&found.length<limit;i++){
    for(const {hits} of stories){
      if(hits[i])found.push({...hits[i],number:found.length+1});
      if(found.length===limit)break;
    }
  }
  return found;
}
export function retrieve(docs,query,filters={},limit=22) {
  const words=terms(query); const pool=docs.filter(d=>eligible(d,filters));
  const counts=new Map(words.map(w=>[w,0]));
  for(const doc of pool){
    if(!words.length)break;
    const full=(doc.title+' '+doc.paragraphs.map(p=>p.text).join(' ')).toLowerCase();
    for(const word of words)if(full.includes(word))counts.set(word,counts.get(word)+1);
  }
  const weights=words.map(w=>1+Math.log(1+pool.length/(1+counts.get(w))));
  const found=[];
  for(const doc of pool){
    const title=doc.title.toLowerCase(),titleMatches=words.map(w=>title.includes(w));
    for(const p of doc.paragraphs){
      const body=p.text.toLowerCase();let score=0;
      for(let i=0;i<words.length;i++)score+=(titleMatches[i]?2:0)*weights[i]+(body.includes(words[i])?3:0)*weights[i];
      if(!words.length||score>0)found.push({docId:doc.id,paragraphId:p.id,page:p.page,title:doc.title,text:p.text,date:doc.publishedDay||doc.collectedDay,url:doc.url,sourceName:doc.sourceName,score});
    }
  }
  // Keep several documents in view rather than allowing one long article to fill the context.
  found.sort((a,b)=>b.score-a.score||b.date.localeCompare(a.date));const perDoc=new Map();
  return found.filter(x=>{const n=perDoc.get(x.docId)||0;perDoc.set(x.docId,n+1);return n<3;}).slice(0,limit).map((x,i)=>({...x,number:i+1}));
}
export function citeAnswer(content,evidence) {
  const known=new Set(evidence.map(e=>e.number));let invalid=0;
  const normalized=content.replace(/\[\s*(\d+(?:\s*[,，、]\s*\d+)+)\s*\]/g,(_,group)=>group.split(/[,，、]/).map(n=>'['+n.trim()+']').join(''));
  const text=normalized.replace(/\[(\d+)\]/g,(all,n)=>{if(known.has(Number(n)))return all;invalid++;return '[引用不可用]';});
  const used=new Set([...text.matchAll(/\[(\d+)\]/g)].map(m=>Number(m[1])));
  return {text,citations:evidence.filter(e=>used.has(e.number)),warning:invalid?'模型输出了无效引用，已标记，请核对原文。':!used.size?'模型未提供可定位引用，此回答尚未核实。':''};
}
export function modelURL(base,path) {
  const u=new URL(base);
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw new Error('模型接口需为 HTTP(S) 地址');
  u.pathname=u.pathname.replace(/\/+$/,'')+'/'+path;u.search='';u.hash='';return u;
}
export async function modelCall(config,messages,{signal,onText,timeoutMs=240000,direct=false}={}) {
  if(!config?.baseURL||!config.model)throw new Error('请先在模型设置中填写接口地址和模型名称');
  const budget=config.maxTokens===null||config.maxTokens===''?null:Number(config.maxTokens)||2048,qwen=qwenCanDisableThinking(config.model)||(direct&&/qwen4[.\-_]/i.test(config.model)&&!/thinking/i.test(config.model));
  const requestSignal=signal?AbortSignal.any([signal,AbortSignal.timeout(timeoutMs)]):AbortSignal.timeout(timeoutMs);
  let streaming=!!onText,useThinkingHints=qwen,requestMessages=messages,retriedEmpty=false,methodRetries=0;
  for(let attempt=0;attempt<6;attempt++){
    const payload={model:config.model,messages:requestMessages,stream:streaming,temperature:0.2,...(budget===null?{}:{max_tokens:budget}),...(useThinkingHints?{enable_thinking:false,chat_template_kwargs:{enable_thinking:false}}:{})};
    let res;try{res=await postModel(modelURL(config.baseURL,'chat/completions'),payload,{'Content-Type':'application/json',...(config.apiKey?{Authorization:`Bearer ${config.apiKey}`}:{})},requestSignal);}catch(error){if(requestSignal.aborted)throw error;if(!(error instanceof TypeError))throw error;throw new Error('无法连接模型服务，请确认模型已加载且 API 地址可达');}
    if(onText)onText('');
    const raw=streaming&&res.ok?await readModelStream(res,onText):await res.text();let data;
    // Some local gateways incorrectly return plain-text 405 for an extended
    // Qwen payload. Retry with bounded backoff and standard fields, retaining POST.
    if(res.status===405){
      if(methodRetries<3){methodRetries++;useThinkingHints=false;requestMessages=directAnswerMessages(messages,qwen);await delay(500*2**(methodRetries-1),undefined,{signal:requestSignal});continue;}
      const error=new Error(`模型接口拒绝 POST 请求（HTTP 405${res.headers.get('allow')?'，允许 '+res.headers.get('allow'):''}），标准请求重试后仍失败。请检查模型服务的 API 路由或代理`);error.httpStatus=405;throw error;
    }
    if(res.status===401||res.status===403)throw new Error(`模型 HTTP ${res.status} · 请在模型连接中检查 API Key 和模型访问权限`);
    try{data=decodeModelBody(raw);}catch(error){if(!res.ok)throw new Error(`模型 HTTP ${res.status}：服务未返回有效的错误信息`);throw error;}
    if(!res.ok||data.error){
      const detail=String(data.error?.message||data.error||'请求失败').slice(0,250);
      if(streaming&&[400,422].includes(res.status)&&/stream/i.test(detail)&&/unsupported|unknown|unrecognized|extra inputs|not support/i.test(detail)){streaming=false;continue;}
      if(useThinkingHints&&[400,422].includes(res.status)&&/enable_thinking|chat_template_kwargs|extra inputs|unknown (field|parameter)|unrecognized|unsupported (field|parameter)/i.test(detail)){
        useThinkingHints=false;requestMessages=directAnswerMessages(messages,true);continue;
      }
      throw new Error(`模型 HTTP ${res.status}: ${detail}`);
    }
    const parsed=parseModelResponse(data);
    if(parsed.refusal)throw new Error('模型拒绝回答：'+parsed.refusal.slice(0,200));
    if(parsed.finishReason==='content_filter')throw new Error('模型服务拦截了本次回答，请调整问题或检查服务策略');
    if(parsed.finishReason==='length'&&budget===null&&(parsed.text||retriedEmpty)){
      const error=new Error('模型服务截断了回答。当前使用服务默认长度，请检查模型服务的输出限制和上下文窗口');
      error.partialText=parsed.text;
      throw error;
    }
    if(parsed.text){
      if(parsed.finishReason==='length'){
        const error=new Error(`模型回答达到输出上限（${budget} tokens），内容未完成。请在模型设置中提高最大输出 tokens 后重试`);
        error.code='MODEL_OUTPUT_TRUNCATED';
        throw error;
      }
      if(onText)onText(parsed.text);
      return parsed.text;
    }
    if(parsed.toolCalls)throw new Error('模型返回了工具调用而非回答正文，请使用普通对话模式重试');
    if(!retriedEmpty&&(parsed.reasoning||parsed.finishReason==='length')){retriedEmpty=true;requestMessages=directAnswerMessages(messages,qwen);continue;}
    if(parsed.reasoning||parsed.finishReason==='length')throw new Error(`模型仅返回思考过程，未生成回答正文${parsed.finishReason==='length'?`，已达到 ${budget} tokens 输出上限`:''}。已尝试直接回答，请提高最大输出 tokens 或在模型服务中关闭思考模式后重试`);
    throw new Error(parsed.hasChoice?'模型服务返回了空回答，请检查模型是否已加载并重试':'模型接口没有返回 choices 对话结果，请检查接口地址和响应格式');
  }
  throw new Error('模型未能生成完整回答，请检查模型服务的输出与思考设置后重试');
}

function articleKey(url){
  try{return hash(canonicalURL(url));}catch{return null;}
}
function fullTextState(d,paragraphs=d.paragraphs){
  if(d.fullTextId)return 'ready';
  if(d.pendingFullText||d.kind==='rss'){
    if(d.fullTextError)return 'failed';
    return d.pendingFullText?'pending':'feed';
  }
  return paragraphs?.length?'ready':'pending';
}

export class Desk {
  constructor(dir,{fetcher=fetchPublic,checkStorage}={}){this.dir=dir;this.checkStorage=checkStorage;this.fetcher=fetcher;this.instanceId=randomUUID();this.revision=0;this.db={sources:[],documents:[],research:[]};this.queue=Promise.resolve();this.syncing=new Set();}
  async init(){
    if(this.checkStorage)await this.checkStorage();
    await mkdir(join(this.dir,'originals'),{recursive:true});
    try{this.db=JSON.parse(await readFile(join(this.dir,'desk.json'),'utf8'));}
    catch(e){if(e.code!=='ENOENT'||this.checkStorage)throw e;}
    let migrated=false;
    for(const d of this.db.documents){
      if(!d.supersededBy&&!d.deletedAt&&!d.isDemo&&needsGeoIndex(d)){d.geography=indexGeography(d);migrated=true;}
      if(Object.hasOwn(d,'topic')){delete d.topic;migrated=true;}
      if(d.readerOnly&&d.downloadedAt&&!d.parentCollectedAt){
        d.parentCollectedAt=d.collectedAt;d.collectedAt=d.downloadedAt;migrated=true;
      }
    }
    if(migrated)await this.persist();
    return this;
  }
  async persist(){this.revision++;const data=JSON.stringify(this.db);this.queue=this.queue.catch(()=>{}).then(async()=>{if(this.checkStorage)await this.checkStorage();await writeFile(join(this.dir,'desk.json.tmp'),data,{mode:0o600});await rename(join(this.dir,'desk.json.tmp'),join(this.dir,'desk.json'));});await this.queue;}
  state(activeSummaryId,downloads){
    const ready=new Set(this.db.documents.filter(d=>prepared(d)&&!d.deletedAt&&!d.supersededBy).map(d=>d.id));
    // A feed item and its downloaded article occupy one row in the inbox.
    const summaries=new Map(this.db.documents.map(d=>{
      const source=summarySource(d);
      return [d.id,{state:summaryStatus(d,activeSummaryId,source),source,publishedAt:d.publishedAt}];
    }));
    const {briefingFacts,briefingSnapshots,deltaCounters,verifiedFacts,reportDrafts,reportNoteCache,reportEventMemory,smartSubscriptions,excludedArticleKeys,...publicData}=this.db;
    const documents=this.db.documents.map(({knowledge,paragraphs,analyses,presentation,shortSummary,geography,thumbnail,...d})=>{
      const articleId=d.fullTextId||d.id,article=summaries.get(articleId);
      const preview=!d.readerOnly&&!d.deletedAt&&!d.supersededBy&&summaryPreview(article?.source);
      return {
        ...d,knowledgeReady:ready.has(articleId),fullTextState:!d.fullTextId&&downloads?.has(d.id)?'pending':fullTextState(d,paragraphs),
        publishedAt:d.publishedAt||article?.publishedAt||'',
        summaryState:article?.state||'missing',
        ...(preview?{summaryPreview:preview}:{}),
        ...(thumbnail?{thumbnail:{available:!!thumbnail.src,checkedAt:thumbnail.checkedAt}}:{}),
        paragraphCount:paragraphs.length
      };
    });
    return {...publicData,sources:this.db.sources.filter(s=>!s.deletedAt),documents,research:this.db.research.map(r=>({...r}))};
  }
  articleExcluded(url){
    const keys=this.db.excludedArticleKeys;
    if(!keys||!url)return false;
    const key=articleKey(url);
    return !!key&&keys[key]===true;
  }
  async excludeFailedArticles(ids){
    if(!Array.isArray(ids)||!ids.length)throw new Error('请选择正文获取失败的报道');
    const index=new Map(this.db.documents.map(d=>[d.id,d]));
    const targets=[...new Set(ids)].map(id=>index.get(id));
    // Validate the entire request again in case a background retry has succeeded.
    if(targets.some(d=>!d||d.deletedAt||d.readerOnly||d.supersededBy||fullTextState(d)!=='failed'||!articleKey(d.url)))
      throw new Error('报道状态已变化，请刷新后重试');
    const keys=this.db.excludedArticleKeys||={};
    for(const doc of targets)keys[articleKey(doc.url)]=true;
    await this.deleteDocuments(targets.map(d=>d.id));
    return {removed:targets.length};
  }
  planInboxCleanup(allowedProjectIds,selection){
    if(selection===undefined)return ()=>0;
    const {projectIds,storyIds,includeShared}=selection||{};
    const allowed=new Set(allowedProjectIds);
    if(!Array.isArray(projectIds)||!projectIds.length||!projectIds.every(id=>allowed.has(id)&&this.db.smartSubscriptions.some(p=>p.id===id))
      ||typeof includeShared!=='boolean'||!Array.isArray(storyIds)||!storyIds.length){
      throw new Error('请选择关联项目中的新闻');
    }
    const confirmed=new Set(storyIds);
    const eligible=()=>{
      const {exclusive,shared}=cleanupStories(this.db.documents,projectIds);
      return (includeShared?exclusive.concat(shared):exclusive).filter(d=>confirmed.has(d.id)).map(d=>d.id);
    };
    if(eligible().length!==confirmed.size)throw new Error('新闻归属已变化，请重新确认删除范围');
    // Stopping a running job can yield to other collectors. Never add new
    // arrivals, follow a replacement, or delete a newly shared story by mistake.
    return ()=>{
      const ids=eligible();
      if(ids.length)this.markDocumentsDeleted(ids);
      return ids.length;
    };
  }
  markDocumentsDeleted(ids){
    if(!Array.isArray(ids)||!ids.length)throw new Error('请选择要删除的新闻');
    const byId=new Map(this.db.documents.map(doc=>[doc.id,doc]));
    const owners=new Set();
    for(const id of ids){
      let doc=byId.get(id);
      if(!doc)throw new Error('新闻不存在');
      if(doc.parentId)doc=byId.get(doc.parentId);
      while(doc && !owners.has(doc.id)){
        owners.add(doc.id);
        doc=byId.get(doc.supersededBy);
      }
    }
    const now=new Date().toISOString();
    for(const doc of this.db.documents){
      if(owners.has(doc.id)||owners.has(doc.parentId))doc.deletedAt||=now;
    }
    forgetEventGroups(this.db,group=>group.ids?.some(id=>byId.get(id)?.deletedAt));
  }
  async deleteDocuments(ids){
    this.markDocumentsDeleted(ids);
    await this.persist();
    return {ok:true};
  }
  async removeSource(id){
    const source=this.db.sources.find(s=>s.id===id&&!s.deletedAt);if(!source)throw new Error('来源不存在');
    if(source.type==='smart')throw new Error('请在智能订阅中管理此来源');
    if(this.syncing.has(id))throw new Error('该来源正在采集，请完成后再删除');
    source.enabled=false;source.deletedAt=new Date().toISOString();await this.persist();return {ok:true};
  }
  async addSource(input){
    if(!['rss','web','file'].includes(input.type))throw new Error('不支持的来源类型');
    if(input.type!=='file'){const u=new URL(input.url);if(!['http:','https:'].includes(u.protocol))throw new Error('来源地址无效');}
    const archived=input.url&&this.db.sources.find(s=>s.deletedAt&&s.url===input.url&&s.type===input.type);if(archived){delete archived.deletedAt;archived.enabled=true;await this.persist();return archived;}
    const s={id:randomUUID(),type:input.type,name:String(input.name||new URL(input.url).hostname).slice(0,160),url:input.url||'',tags:input.tags||'',notes:input.notes||'',interval:Math.max(15,Number(input.interval)||60),enabled:true,createdAt:new Date().toISOString(),status:'尚未采集'};
    this.db.sources.unshift(s);await this.persist();return s;
  }
  async addDocument({sourceId,title,text,blocks,raw,extension='txt',originalName,url='',publishedAt='',kind='file',isDemo=false,identity='entry',readerOnly=false,parentId=null,publisher='',smartMatches,smartContentHash,pendingFullText=false}) {
    const source=this.db.sources.find(s=>s.id===sourceId);if(!source)throw new Error('来源不存在');
    const paragraphs=(blocks||String(text).split(/\n\s*\n/)).flatMap(p=>{
      const item=typeof p==='string'?{text:p}:p;
      const chunks=[];const value=item.text.trim();for(let i=0;i<value.length;i+=1800)chunks.push({...item,text:value.slice(i,i+1800)});return chunks;
    }).filter(p=>p.text);
    if(!paragraphs.length&&!pendingFullText)throw new Error('未能提取正文，请导入包含文字的文件');
    const version=hash(raw||paragraphs.map(p=>p.text).join('\n\n'));
    const old=this.db.documents.find(d=>!d.supersededBy&&(d.identity||'entry')===identity&&d.sourceId===sourceId&&(url?d.url===url:d.originalName===originalName));
    if(old?.version===version)return null;
    const id=randomUUID(),now=new Date().toISOString();let date='';
    if(publishedAt&&!Number.isNaN(Date.parse(publishedAt)))date=new Date(publishedAt).toISOString();
    const doc={id,sourceId,identity,readerOnly,parentId,...(!pendingFullText?{summaryState:'queued'}:{}),...(pendingFullText?{pendingFullText:true}:{}),title:String(title||originalName||'未命名新闻').slice(0,500),sourceName:publisher||source.name,...(smartMatches?{smartMatches,smartContentHash}:{}),url,publishedAt:date,publishedDay:day(date),collectedAt:now,collectedDay:day(now),originalName:originalName||`${id}.${extension}`,originalFile:`${id}.${extension}`,version,kind,isDemo,saved:old?.saved||false,read:false,paragraphs:paragraphs.map((p,i)=>({...p,id:`p${i+1}`})),previousVersion:old?.id||null};
    doc.geography=indexGeography(doc);
    if(this.checkStorage)await this.checkStorage();
    await writeFile(join(this.dir,'originals',doc.originalFile),raw||paragraphs.map(p=>p.text).join('\n\n'));
    const deletedAt=old?.deletedAt||(parentId&&this.db.documents.find(d=>d.id===parentId)?.deletedAt);
    if(deletedAt)doc.deletedAt=deletedAt;
    if(old){old.supersededBy=id;const companion=this.db.documents.find(d=>d.id===old.fullTextId);if(companion)companion.supersededBy=id;}this.db.documents.unshift(doc);await this.persist();return doc;
  }
  async sync(id) {
    const s=this.db.sources.find(s=>s.id===id);if(!s||s.deletedAt)throw new Error('来源不存在');if(this.syncing.has(id))throw new Error('该来源正在采集');if(s.type==='file')return {count:0};
    this.syncing.add(id);s.status='采集中';let count=0;
    try{
      const raw=await this.fetcher(s.url);
      if(s.type==='rss'){
        const feed=await new Parser().parseString(raw.text);if(!feed.items)throw new Error('无法识别 RSS / Atom 订阅');
        if(s.name===new URL(s.url).hostname&&feed.title)s.name=feed.title;
        for(const item of feed.items.slice(0,40)){
          const html=item['content:encoded']||item.content||item.summary||item.contentSnippet||'';
          const blocks=textBlocks(html);if(!blocks.length)continue;
          let url='';try{const u=new URL(item.link,raw.url);if(['http:','https:'].includes(u.protocol))url=u.href;}catch{}
          if(this.articleExcluded(url))continue;
          const doc=await this.addDocument({sourceId:id,title:item.title,blocks,raw:Buffer.from(JSON.stringify({feedURL:raw.url,entry:item},null,2)),extension:'json',originalName:`${item.title||'RSS 条目'}.json`,url:url||raw.url+'#'+encodeURIComponent(item.guid||item.id||item.title||hash(html)),publishedAt:item.isoDate||item.pubDate,kind:'rss'});if(doc)count++;
        }
        if(this.checkStorage)await this.checkStorage();
        s.feedSnapshot=`feed-${id}.xml`;await writeFile(join(this.dir,'originals',s.feedSnapshot),raw.bytes||raw.text);
      }else{
        if(!/text\/html|application\/xhtml/i.test(raw.type))throw new Error('网页来源需为 HTML 页面，文件请使用导入');
        const {document}=parseHTML(raw.text);const article=new Readability(document,{charThreshold:80}).parse();
        if(!article?.content)throw new Error('网页正文无法提取，请尝试导入文本');
        const doc=this.articleExcluded(s.url)||this.articleExcluded(raw.url)?null:await this.addDocument({sourceId:id,title:article.title,blocks:textBlocks(article.content),raw:raw.bytes||Buffer.from(raw.text),extension:'html',url:raw.url,publishedAt:article.publishedTime,kind:'web'});if(doc)count++;
      }
      s.lastSync=new Date().toISOString();s.status='已更新';s.error='';s.lastCount=count;await this.persist();return {count};
    }catch(e){s.status='采集失败';s.error=e.message;s.lastAttempt=new Date().toISOString();await this.persist();throw e;}finally{this.syncing.delete(id);}
  }
}
