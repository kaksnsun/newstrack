import {parseHTML,DOMParser} from 'linkedom';

const text=node=>node?.textContent.replace(/\s+/g,' ').trim()||'';

function resolveStory(a,pageURL){
 const href=a.getAttribute('href');
 if(!href)return;
 try{
  const url=new URL(href,pageURL);
  if(/^https?:$/.test(url.protocol))return url;
 }catch{}
}

const bbc={
 url:(query,page=1)=>'https://www.bbc.com/search?'+new URLSearchParams({q:query,page}),
 parse(html,pageURL){
  const {document}=parseHTML(html);
  const results=[];
  for(const a of document.querySelectorAll('main a[href]')){
   const url=resolveStory(a,pageURL);
   if(!url)continue;
   // BBC returns audio programmes, video clips and articles together.
   if(!/^\/news\/articles\/[a-z0-9]+\/?$/i.test(url.pathname))continue;
   const title=text(a.querySelector('[data-testid="card-headline"],h2,h3'));
   if(!title)continue;
   const content=text(a.querySelector('[data-testid="card-description"],[class*="DescriptionArea"]'));
   // The displayed date can be a relative update time, not publication.
   results.push({url:url.href,title,content});
  }
  return results;
 }
};

const pbs={
 url:(query,page=1)=>'https://www.pbs.org/newshour/search-results?'+new URLSearchParams({q:query,pnb:page}),
 parse(html,pageURL){
  const {document}=parseHTML(html);
  const results=[];
  for(const card of document.querySelectorAll('li.search-result')){
   const a=card.querySelector('.search-result__title a[href]');
   const title=text(a);
   if(!title)continue;
   const url=resolveStory(a,pageURL);
   if(!url)continue;
   if(!url.pathname.startsWith('/newshour/'))continue;
   const content=text(card.querySelector('.search-result__snippet'));
   const time=Date.parse(text(card.querySelector('.search-result__date')));
   results.push({url:url.href,title,content,...(Number.isFinite(time)?{published_date:new Date(time).toISOString()}:{})});
  }
  return results;
 }
};

// Africanews currently repeats the same 30 links for page 2.
const africanews={
 url:(query,page=1)=>page===1?'https://www.africanews.com/search/'+encodeURIComponent(query):null,
 parse(html,pageURL){
  const {document}=parseHTML(html);
  const results=[];
  for(const card of document.querySelectorAll('main article')){
   const a=card.querySelector('h2 a[href]');
   const title=text(a);
   if(!title)continue;
   const url=resolveStory(a,pageURL);
   if(!url)continue;
   if(!/^\/\d{4}\/\d{2}\/\d{2}\//.test(url.pathname))continue;
   const content=text(card.querySelector('.teaser__description'));
   const date=card.querySelector('time[datetime]')?.getAttribute('datetime')?.slice(0,10);
   results.push({url:url.href,title,content,...(/^\d{4}-\d\d-\d\d$/.test(date)?{published_date:date}:{})});
  }
  return results;
 }
};

// Limit extraction to the search result list. Sidebar and “most popular” cards
// remain present on several sites even when the requested search has no hits.
function extract(html,pageURL,selector,linkSelector,pathPattern,description){
 const {document}=parseHTML(html);
 const rows=[];
 for(const card of document.querySelectorAll(selector)){
  if(card.closest('aside,.wp-block-techcrunch-most-popular-posts,.wp-block-template-part--sidebar-variation-6-most-popular'))continue;
  const link=card.querySelector(linkSelector);
  const title=text(link);
  const href=link?.getAttribute('href');
  if(!title||!href)continue;
  let url;
  try{url=new URL(href,pageURL);}catch{continue;}
  if(!pathPattern.test(url.pathname))continue;
  const content=description&&text(card.querySelector(description));
  const date=card.querySelector('time[datetime]')?.getAttribute('datetime')||text(card.querySelector('.date-time__date'));
  const published=Date.parse(date);
  rows.push({url:url.href,title,...(content?{content}:{}),...(Number.isFinite(published)?{published_date:new Date(published).toISOString()}:{})});
 }
 return rows;
}

function readCards(html,base,selector,heading,allowedPath,parseDate){
 const {document}=parseHTML(html),items=[];
 for(const card of document.querySelectorAll(selector)){
  const a=card.querySelector(heading);
  if(!a)continue;
  let url;
  try{url=new URL(a.getAttribute('href'),base);}catch{continue;}
  const title=a.textContent.trim();
  if(!title||!allowedPath.test(url.pathname))continue;
  const content=card.querySelector('.story-card__dek, .summary-item__dek')?.textContent.trim();
  const published_date=parseDate(card.querySelector('time'));
  items.push({url:url.href,title,content,published_date});
 }
 return items;
}

export const officialSites={
 bbc,pbs,africanews,
 ars:{
  // The search landing page renders on the client, but its public search RSS
  // includes titles and snippets. WordPress uses paged, not page, for feeds.
  url:(q,p=1)=>'https://arstechnica.com/search/'+encodeURIComponent(q)+'/feed/'+(p>1?'?paged='+p:''),
  parse(xml){
   const doc=new DOMParser().parseFromString(xml,'text/xml');
   if(!/^Search Results for /i.test(text(doc.querySelector('channel > title'))))return [];
   return [...doc.querySelectorAll('channel > item')].flatMap(item=>{
    const field=name=>text(item.querySelector(name));
    const url=field('link'),title=field('title'),date=Date.parse(field('pubDate'));
    if(!url||!title||!Number.isFinite(date))return [];
    return [{url,title,content:field('description').replace(/<[^>]*>/g,' '),published_date:new Date(date).toISOString()}];
   });
  }
 },
 euronews:{
  url:(q,p=1)=>'https://www.euronews.com/search?query='+encodeURIComponent(q)+(p>1?'&p='+p:''),
  parse:(html,url)=>extract(html,url,'.b-listing__main article','h2 a.the-media-object__link',/^\/(?:[a-z-]+\/)?\d{4}\/\d{2}\/\d{2}\/(?!$)/,'.the-media-object__description')
   .filter(row=>!new URL(row.url).pathname.startsWith('/video/'))
 },
 'politico-eu':{
  url:(q,p=1)=>'https://www.politico.eu/search/'+encodeURIComponent(q)+'/'+(p>1?'page/'+p+'/':''),
  parse:(html,url)=>extract(html,url,'li.search-results__item','h2.card__title a',/^\/article\/.+/,'.card__excerpt')
 },
 techcrunch:{
  url:(q,p=1)=>'https://techcrunch.com/'+(p>1?'page/'+p+'/':'')+'?s='+encodeURIComponent(q),
  parse:(html,url)=>extract(html,url,'main li.wp-block-post','h3.loop-card__title a',/^\/\d{4}\/\d{2}\/\d{2}\/.+/)
 },
 propublica:{
  url:(query,page)=>'https://www.propublica.org/'+(page>1?'page/'+page:'')+'?s='+encodeURIComponent(query),
  parse:(html,base)=>readCards(html,base,'main .story-card__description','.story-card__hed a[href]',/^\/article\//,time=>time?.getAttribute('datetime'))
 },
 wired:{
  url:(query,page)=>'https://www.wired.com/search/?q='+encodeURIComponent(query)+(page>1?'&page='+page:''),
  parse:(html,base)=>readCards(html,base,'main .summary-item__content','a.summary-item__hed-link[href]',/^\/(story|review)\//,time=>{
   const date=time?.textContent.trim().match(/^(\d\d)\.(\d\d)\.(\d{4})$/);
   return time?.getAttribute('datetime')||(date?date[3]+'-'+date[1]+'-'+date[2]:undefined);
  })
 }
};
