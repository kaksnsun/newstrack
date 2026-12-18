import {decodeXML} from 'entities';
import {CATALOG} from './catalog.mjs';
import {officialSites} from './publisher-sites.mjs';
import {mapLimited,publisherURL,publisherSearchLimits} from './search-discovery.mjs';
import {canonicalURL} from './network.mjs';
import {englishCandidate} from './english-news.mjs';

const newsMaps={
 bbc:'https://www.bbc.com/sitemaps/https-sitemap-com-news-1.xml',
 guardian:'https://www.theguardian.com/sitemaps/news.xml',
 npr:'https://googlecrawl.npr.org/news/sitemap_news.xml',
 dw:'https://www.dw.com/en/news-sitemap.xml',
 france24:'https://www.france24.com/sitemaps/en/news.xml',
 aljazeera:'https://www.aljazeera.com/news-sitemap.xml',
 cna:'https://www.channelnewsasia.com/api/v1/sitemap-news-feed?_format=xml',
 thehindu:'https://www.thehindu.com/sitemap/googlenews/all/all.xml',
 cbs:'https://www.cbsnews.com/xml-sitemap/news.xml',
 nbc:'https://www.nbcnews.com/sitemap/nbcnews/sitemap-news',
 'abc-us':'https://abcnews.go.com/xmlLatestStories',
 cnbc:'https://www.cnbc.com/sitemap_news.xml',
 independent:'https://www.independent.co.uk/sitemaps/googlenews',
 euronews:'https://www.euronews.com/news.xml',
 'politico-eu':'https://www.politico.eu/news-sitemap.xml',
 verge:'https://www.theverge.com/sitemaps/google_news',
 techcrunch:'https://techcrunch.com/news-sitemap.xml',
 vox:'https://www.vox.com/sitemaps/google_news',
 fortune:'https://fortune.com/feed/googlenews/articles.xml',
 politico:'https://www.politico.com/news-sitemap-content.xml',
 newsweek:'https://www.newsweek.com/googlenews.xml',
 wired:'https://www.wired.com/feed/google-latest-news/sitemap-google-news',
 axios:'https://www.axios.com/sitemaps/news.xml'
};
const aliases={'guardian-env':'guardian','bbc-tech':'bbc'};
export function officialSources(spec){
 if(!spec?.keywords?.trim()||spec.publisherSearch===false||!spec.feeds?.length)return [];
 const selected=new Map();
 for(const c of CATALOG){
  if(!spec.feeds.includes(c.url))continue;
  const id=aliases[c.id]||c.id,domain=new URL(c.website).hostname.replace(/^www\./,'');
  const domains=[domain];
  if(id==='bbc')domains.push('bbc.co.uk');
  if(id==='abc-us')domains.push('abcnews.com');
  selected.set(id,{id,domain,domains,site:officialSites[id],index:newsMaps[id]});
 }
 return [...selected.values()];
}
const terms=value=>[...new Set(String(value).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[])];
const noise=new Set('the and for with from his her how why who this that news report reports latest new about are was when have more than what after before into over only search today'.split(' '));
export function siteQueries(queries,limit=publisherSearchLimits().queries){
 const clean=queries.map(q=>q.trim().slice(0,180)).filter(Boolean);
 // A long quoted name plus qualifiers is often too restrictive for an internal search.
 const name=clean[0]?.match(/^"([A-Z][a-z'-]+) (?:[A-Z][a-z'-]+ ){2,3}([A-Z][a-z'-]+)"$/);
 if(name&&clean[1]?.includes(clean[0]))clean[1]=name[1]+' '+name[2];
 return [...new Set(clean)].slice(0,limit);
}
function scoreFor(queries){
 const significant=q=>terms(q).filter(k=>!noise.has(k)&&(k.length>1||/\p{Script=Han}/u.test(k)));
 const keys=significant(queries.join(' '));
 // Publisher results are already query-scoped. A rolling index lists all topics.
 const minimum=Math.min(2,...queries.map(q=>significant(q).length).filter(Boolean));
 return row=>{
  const tokens=new Set(terms([row.title,row.content,new URL(row.url).pathname].join(' ')));
  const hits=keys.filter(k=>tokens.has(k)).length;
  return row.via==='index'&&hits<minimum?0:hits;
 };
}
function inside(link,domains){
 if(!URL.canParse(link))return false;
 const h=new URL(link).hostname;
 return domains.some(d=>h===d||h.endsWith('.'+d));
}
export function newsRows(xml){
 const rows=[];
 for(const m of xml.matchAll(/<url(?:\s[^>]*)?>([\s\S]*?)<\/url>/gi)){
  const value=re=>decodeXML(m[1].match(re)?.[1]?.trim().replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/,'$1')||'');
  const title=value(/<(?:news|n):title>([\s\S]*?)<\/(?:news|n):title>/i);
  const published_date=value(/<(?:news|n):publication_date>([^<]+)</i);
  const url=value(/<loc>([\s\S]*?)<\/loc>/i);
  if(title&&url&&published_date)rows.push({title,url,published_date});
 }
 return rows;
}
export function articleKey(url){
 const u=new URL(url);
 if(/(^|\.)bbc\.(com|co\.uk)$/.test(u.hostname)&&/^\/news\/articles\/[a-z0-9]+\/?$/i.test(u.pathname))return 'bbc/'+u.pathname.split('/')[3];
 return canonicalURL(url);
}

export async function officialSearch({sources,queries,now,days,repeat,initial=!repeat,signal,read,metadata,entry}){
 const cutoff=+now-days*86400000,score=scoreFor(queries);
 const total=new Map(),issues=new Set();
 entry.publishers=[];
 const tasks=sources.filter(x=>x.site||x.index);
 const limits=publisherSearchLimits(repeat,initial);
 const plans=siteQueries(queries,limits.queries);
 const result=await mapLimited(tasks,6,async source=>{
  const {domains,domain,site,index}=source;
  const log={domain,site:site?0:null,index:index?0:null,pages:0};
  entry.publishers.push(log);
  const found=new Map();
  const problem=(kind,e)=>{
   const reason=signal.aborted?'超时':e.message?.match(/HTTP \d+/)?.[0]||'读取失败';
   log[kind+'Error']=reason;
   issues.add(domain+' '+reason);
  };
  const add=(row,via)=>{
   const url=publisherURL(row);
   if(!url||!inside(url,domains)||!row.title||/\/(?:videos?|audio|podcasts?|live)\//i.test(new URL(url).pathname))return;
   const item={url:canonicalURL(url),title:row.title.trim().slice(0,500),content:row.content?.slice(0,1000),published_date:row.published_date,searchHit:true,via};
   const date=Date.parse(item.published_date);
   if(date<cutoff||date>+now+86400000)return;
   const key=articleKey(url),existing=found.get(key);
   if(existing){
    existing.published_date||=item.published_date;
    existing.content||=item.content;
    return;
   }
   const weight=score(item);
   if(!weight||!englishCandidate(item,false))return;
   found.set(key,{...item,weight});
  };
  if(site)try{
   for(const q of plans){
    // On the first run count only eligible, distinct stories across all queries
    // for this publisher. Reruns keep their existing per-query URL stopping rule.
    const seen=initial?null:new Set();
    const progress=seen??found;
    let emptyPages=0;
    for(let page=1;page<=limits.pages;page++){
     signal.throwIfAborted();
     const pageURL=site.url(q,page);
     if(!pageURL)break;
     const raw=await read(pageURL);
     const rows=site.parse(raw.text,pageURL);
     log.pages++;
     const before=progress.size;
     for(const row of rows){seen?.add(row.url);add(row,'site');}
     // A BBC page may contain only non-article results (e.g. podcasts).
     if(!initial&&!repeat&&!rows.length&&page===1&&source.id==='bbc')continue;
     emptyPages=progress.size===before?emptyPages+1:0;
     if(emptyPages>=(initial?2:1))break;
     if(rows.length&&rows.every(r=>Date.parse(r.published_date)<cutoff))break;
    }
   }
  }catch(e){problem('site',e);}
  if(index)try{
   signal.throwIfAborted();
   const raw=await read(index);
   if(!/<urlset[\s>]/i.test(raw.text))throw Error('Invalid sitemap');
   for(const row of newsRows(raw.text))add(row,'index');
  }catch(e){problem('index',e);}
  // Resolve missing publication dates using page metadata, never the update date.
  const ranked=[...found.values()].sort((a,b)=>b.weight-a.weight).slice(0,40);
  const enrich=new Set(ranked.filter(r=>r.via==='index'&&!r.content).slice(0,repeat?2:6));
  const checked=await mapLimited(ranked,2,async row=>{
   if(!Number.isFinite(Date.parse(row.published_date))){
    if(signal.aborted){problem('date',signal.reason);return;}
    try{
     const meta=await metadata(row.url);
     if(!meta||!inside(meta.url,domains))return;
     row.published_date=meta.published_date;
     row.content||=meta.content;
     const time=Date.parse(row.published_date);
     if(!Number.isFinite(time)||time<cutoff||time>+now+86400000)return;
    }catch(e){problem('date',e);return;}
   }
   else if(enrich.has(row)&&!signal.aborted){
    // The news XML has a verified date and title. A missing description is optional.
    try{
     const meta=await metadata(row.url);
     if(meta&&inside(meta.url,domains))row.content=meta.content?.slice(0,1000);
    }catch{}
   }
   log[row.via]++;
   const {weight,...item}=row;return item;
  });
  log.count=(log.site||0)+(log.index||0);
  return checked.filter(Boolean);
 });
 for(const item of result.flat())total.set(articleKey(item.url),item);
 if(issues.size)entry.reason=[...issues].join(' · ');
 return [...total.values()];
}
