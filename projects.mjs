import {CATALOG,isRetiredSource} from './catalog.mjs';
import Parser from 'rss-parser';
import {parseHTML} from 'linkedom';
import {publicURL} from './network.mjs';
import {textBlocks} from './core.mjs';
import {communityList,knownCommunity} from './community.mjs';

const list=(input,limit)=>[...new Set((Array.isArray(input)?input:[]).map(x=>String(x).trim()).filter(Boolean))].slice(0,limit);
const builtInFeeds=new Set(CATALOG.filter(m=>m.type==='rss').map(m=>m.url));
function urls(input,builtIns){
 const result=new Set();
 let custom=0;
 for(const value of Array.isArray(input)?input:[]){
  const address=String(value).trim();
  if(!address)continue;
  const url=publicURL(address).href;
  if(result.has(url)||isRetiredSource(url))continue;
  if(!builtIns?.has(url))custom++;
  if(custom>40)throw new Error('每个项目最多添加 40 个自定义 RSS 和 40 个自定义网站');
  result.add(url);
 }
 return [...result];
}
const feedParser=new Parser();
export function hasProjectSources(spec){
 return !!(spec?.feeds?.length||spec?.sites?.length);
}
export function projectSpec(value){
 const interval=Number(value.interval);
 if(!Number.isInteger(interval)||interval<1||interval>43200)throw new Error('采集间隔须为 1 至 43200 分钟');
 const spec={topics:list(value.topics,12),keywords:String(value.keywords||'').trim().slice(0,500),region:String(value.region||'').trim().slice(0,300),interval,feeds:urls(value.feeds,builtInFeeds),sites:urls(value.sites)};
 if(value.screeningMode!=null&&!['title','full'].includes(value.screeningMode))throw new Error('Invalid screening mode');
 // Omission keeps pre-existing full screening projects and their checkpoints intact.
 if(value.publisherSearch===false)spec.publisherSearch=false;
 if(value.screeningMode==='title')spec.screeningMode='title';
 if(value.lookbackDays){
  spec.lookbackDays=Number(value.lookbackDays);
  if(!Number.isInteger(spec.lookbackDays)||spec.lookbackDays<1||spec.lookbackDays>365)throw new Error('Invalid publication window');
 }
 if(!hasProjectSources(spec))throw new Error('请至少选择一种采集渠道');
 return spec;
}
export const restrictedRegion=region=>!!region&&!/^(?:全球|全世界|worldwide|global|anywhere)$/i.test(region.trim());
export function projectCriteria(spec){
 if(!spec)return {};
 const criteria={};
 if(spec.topics.length)criteria.topic='内容符合以下任一阅读大类：'+spec.topics.join('、');
 if(spec.keywords)criteria.subject='判断原文是否满足以下关注需求。关键词可匹配同义表达；自然语言按语义判断，遵守包含和排除条件。分类和输出格式不作为入选门槛。用户输入：'+spec.keywords;
 if(restrictedRegion(spec.region))criteria.region='原文支持以下地域条件（区分事件、使用者与媒体所在地，不按语言猜测）：'+spec.region;
 return criteria;
}
export function sourceProject(db,source){
 const id='legacy-'+source.id;
 const previous=db.smartSubscriptions.find(p=>p.sourceId===source.id);
 if(previous)return previous;
 const feeds=source.type==='rss'?[source.url]:[],sites=source.type==='web'?[source.url]:[];
 const enabled=!!(feeds.length||sites.length)&&!!source.enabled&&!source.deletedAt;
 const spec={topics:[],keywords:'',region:'',interval:source.interval||60,feeds,sites};
 const project={id,sourceId:source.id,name:source.name,prompt:'',spec,legacy:true,enabled,status:enabled?'waiting':'paused',revision:1,createdAt:source.createdAt,seen:{},history:[],nextRunAt:enabled?new Date(Date.now()+spec.interval*60000).toISOString():''};
 db.smartSubscriptions.push(project);source.enabled=false;
 for(const doc of db.documents.filter(x=>x.sourceId===source.id)){
  doc.smartMatches||={};
  doc.smartMatches[id]={subscriptionId:id,subscriptionName:project.name,legacy:true,labels:[],reason:'原来源迁移',evidence:[]};
 }
 return project;
}
export async function migrateProjects(desk){
 const db=desk.db;if(db.projectSchema>=5)return;
 if(!db.projectSchema){
  for(const source of db.sources.filter(x=>x.type!=='smart'&&!x.deletedAt))sourceProject(db,source);
 }
 for(const project of db.smartSubscriptions){
  if(project.archived)Object.assign(project,{enabled:false,status:'paused',nextRunAt:''});
  delete project.archived;
  const spec=project.spec;
  const hadSearch=spec?.webSearch||spec?.engines?.length;
  if(spec){
   delete spec.webSearch;
   delete spec.engines;
   spec.feeds=(spec.feeds||[]).filter(url=>!isRetiredSource(url));
   spec.sites=(spec.sites||[]).filter(url=>!isRetiredSource(url));
  }
  const hasSources=hasProjectSources(spec);
  if(!hasSources)Object.assign(project,{enabled:false,status:'paused',nextRunAt:''});
  if(hadSearch||!hasSources){
   // Old discovery batches could mix search hits with source items. Rebuild
   // from the remaining sources without changing history or accepted stories.
   project.plan=null;
   delete project.screeningQueue;
   delete project.candidateChecks;
   delete project.previewCache;
  }else if(project.screeningQueue?.items){
   // Media-only projects could previously also receive fallback search hits.
   const queue=project.screeningQueue,offset=queue.offset||0;
   queue.items=queue.items.filter((item,i)=>i<offset||!item.searchQueries?.length||item.entry||item.via||item.projectChannel);
   if(queue.items.length<=offset)delete project.screeningQueue;
  }
 }
 db.projectSchema=5;await desk.persist();
}
export class ChannelReader {
 constructor(fetcher){this.fetcher=fetcher;this.cache=new Map();}
 async read(url){
  const key=publicURL(url).href,now=Date.now();
  for(const [k,v] of this.cache)if(v.until<=now)this.cache.delete(k);
  if(!this.cache.has(key)){
   const result=Promise.resolve().then(()=>this.fetcher(key)).catch(error=>{this.cache.delete(key);throw error;});
   if(this.cache.size>=32)this.cache.delete(this.cache.keys().next().value);
   this.cache.set(key,{result,until:now+30000});
  }
  return this.cache.get(key).result;
 }
 async inspect(url){
  const raw=await this.read(url);
  if(/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[^]*?-->\s*)*<(rss|feed|rdf:RDF)\b/i.test(raw.text)||/application\/(rss|atom)\+xml/i.test(raw.type)){
   const feed=await feedParser.parseString(raw.text);
   if(!feed.items.length)throw new Error('The feed contains no entries.');
   return {type:'rss',url:publicURL(url).href,title:feed.title};
  }
  if(!/text\/html|application\/xhtml/.test(raw.type)&&!/<html[\s>]/i.test(raw.text))throw new Error('Expected a website, RSS or Atom feed.');
  return {type:'site',url:publicURL(url).href,title:parseHTML(raw.text).document.title};
 }
 async feed(url){
  const raw=await this.read(url),feed=await feedParser.parseString(raw.text);
  return feed.items.filter(x=>x.link).map(entry=>({url:new URL(entry.link,raw.url||url).href,title:entry.title,published_date:entry.isoDate||entry.pubDate,publisher:feed.title,language:entry.language||feed.language,entry,feedURL:url}));
 }
 async site(url,options){
  if(knownCommunity(url))return communityList(url,this.fetcher,options);
  const raw=await this.read(url),base=new URL(raw.url||url);
  const {document}=parseHTML(raw.text);
  const posts=await communityList(base.href,this.fetcher,options,document);
  if(posts)return posts;
  if(document.querySelector('meta[property="og:type"][content="article"],article h1'))return [{url:base.href,title:document.title}];
  const links=new Map();
  for(const a of document.querySelectorAll('article a[href],main a[href],h2 a[href],h3 a[href],a[href]')){
   try{const link=new URL(a.getAttribute('href'),base);link.hash='';const title=a.textContent.trim();
    if(link.origin===base.origin&&link.pathname!==base.pathname&&title.length>=5&&!/\.(jpg|png|svg|pdf|mp4)$/i.test(link.pathname))links.set(link.href,{url:link.href,title,projectChannel:true});
   }catch{}
   if(links.size>=40)break;
  }
  return links.size?[...links.values()]:[{url:base.href,title:document.title||base.hostname}];
 }
}
export function feedContent(candidate){
 const entry=candidate.entry,html=entry['content:encoded']||entry.content||entry.contentSnippet||entry.summary||'';
 const blocks=textBlocks(html);if(!blocks.length)throw new Error('RSS 条目没有可核验的原文');
 return {url:candidate.url,title:candidate.title,blocks,raw:Buffer.from(JSON.stringify({feedURL:candidate.feedURL,entry},null,2)),extension:'json',publishedAt:candidate.published_date,publisher:candidate.publisher,kind:'rss'};
}
