import {CATALOG} from './catalog.mjs';
import {mapLimited,publisherURL,publisherSearchLimits} from './search-discovery.mjs';
import {canonicalURL,fetchPublic} from './network.mjs';
import {parseHTML} from 'linkedom';

const hosts=new Map(CATALOG.map(c=>[c.url,new URL(c.website).hostname.replace(/^www\./,'')]));
export function publisherDomains(spec){
 if(!spec?.keywords||spec.publisherSearch===false)return [];
 const domains=new Set(spec.feeds.map(url=>hosts.get(url)).filter(Boolean));
 if(domains.has('abcnews.go.com'))domains.add('abcnews.com');
 if(domains.has('bbc.com'))domains.add('bbc.co.uk');
 return [...domains];
}
const matches=(url,domains)=>domains.some(d=>new URL(url).hostname===d||new URL(url).hostname.endsWith('.'+d));
export function publisherQueries(plan,repeat,initial){
 const limit=publisherSearchLimits(repeat,initial).queries;
 return [...new Set(plan.queries.map(q=>q.replace(/-?site:\S+/gi,'').replace(/\s+/g,' ').trim()).filter(Boolean))].slice(0,limit);
}
// Read dated stories directly from publishers’ public archives.
export async function archiveSearch({domains,queries,now,days,read,signal,entry,metadata=fetchPublic}){
 const paths=[];
 const months=new Set([now.toISOString().slice(0,7)]);
 const previous=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),0));
 if(+now-days*86400000<=+previous+86400000)months.add(previous.toISOString().slice(0,7));
 for(const month of months){
  if(domains.includes('cbsnews.com'))paths.push('https://www.cbsnews.com/xml-sitemap/article-'+month+'.xml');
  if(domains.includes('nbcnews.com'))paths.push('https://www.nbcnews.com/sitemap/nbcnews/sitemap-'+month+'-article.xml');
 }
 if(domains.includes('abcnews.com'))paths.push('https://abcnews.go.com/xmlLatestStories');
 if(domains.includes('abc.net.au'))paths.push('https://www.abc.net.au/sitemaps/sitemap-news-0.xml.gz');
 const words=new Set(queries.join(' ').toLowerCase().match(/[a-z0-9]{3,}/g)||[]);
 for(const w of ['the','and','for','news','from','with','new','this','that','are','has','was'])words.delete(w);
 if(!words.size)return [];
 const links=new Map(),australia=new Map(),errors=new Set();
 await mapLimited(paths,3,async path=>{
  if(signal.aborted)return;
  try{
   const {text}=await read(path);
   for(const m of text.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)){
    const au=path.startsWith('https://www.abc.net.au/');
    if(au){
     const date=m[1].match(/^https:\/\/www\.abc\.net\.au\/news\/(\d{4}-\d{2}-\d{2})\//)?.[1];
     if(!date||Date.parse(date)+86400000<+now-days*86400000)continue;
    }
    const url=publisherURL({url:m[1].replaceAll('&amp;','&')});
    if(!url||!matches(url,domains))continue;
    const keys=new Set(new URL(url).pathname.toLowerCase().split(/[^a-z0-9]+/));
    const score=[...words].filter(w=>keys.has(w)).length;
    if(au){
     if(score>=Math.min(2,words.size))australia.set(url,score);
    }else if(score)links.set(url,score);
   }
  }catch(e){errors.add(e.message);}
 });
 const top=(pool,n)=>[...pool].sort((a,b)=>b[1]-a[1]).slice(0,n);
 const shortlist=[...top(links,24),...top(australia,8)];
 const items=await mapLimited(shortlist,4,async([url])=>{
  if(signal.aborted)return;
  try{
   const raw=await metadata(url,{headOnly:true,signal});
   if(!matches(raw.url,domains))return;
   const item=articleMetadata(raw);
   if(!item.title||!Number.isFinite(Date.parse(item.published_date))||Date.parse(item.published_date)<+now-days*86400000)return;
   return {...item,searchHit:true};
  }catch(e){errors.add(e.message);}
 });
 if(signal.aborted)errors.add('媒体索引检索超时');
 if(errors.size)entry.reason=[...errors].slice(0,2).join(' · ');
 return items.filter(Boolean);
}

export function articleMetadata(raw){
 const {document}=parseHTML(raw.text);
 const meta=k=>document.querySelector('meta[property="'+k+'"],meta[name="'+k+'"]')?.getAttribute('content')?.trim();
 const published_date=meta('article:published_time')||meta('datePublished')||meta('OriginalPublicationDate')||
   raw.text.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1];
 return {url:canonicalURL(raw.url),title:meta('og:title')||document.title,content:meta('og:description')||meta('description'),published_date};
}
