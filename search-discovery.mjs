import {publicURL,isPublic} from './network.mjs';
import {isIP} from 'node:net';

export function publisherURL(row){
 for(const raw of [row.original_url,row.url]){
  try{
   const url=publicURL(raw),host=url.hostname.replace(/^\[|\]$/g,'');
   if(!host.includes('.')||isIP(host)&&!isPublic(host)||/\.(?:local|internal|localhost)$/.test(host))continue;
   if(/(^|\.)search\.brave\.com$/.test(host)&&url.pathname.startsWith('/go/'))continue;
   return url.href;
  }catch{}
 }
 return '';
}
// A rerun without a successful publisher channel still uses the standard budget.
export function publisherSearchLimits(repeat,initial=!repeat){
 if(repeat)return {queries:1,pages:1};
 return initial?{queries:5,pages:10}:{queries:2,pages:3};
}
export function projectQueries(plan,spec,prompt=''){
 const focus=[spec.keywords,prompt].filter(Boolean).join(' ').toLowerCase();
 const queries=plan.queries.map(q=>q.replace(/-?site:([^\s()]+)/gi,(term,domain)=>focus.includes(domain.toLowerCase())?term:'')
  .replace(/(?:^|\s)OR\s*$/gi,'').replace(/^\s*OR\s+/i,'').replace(/\s+/g,' ').trim()).filter(Boolean);
 const literal=spec.keywords?.trim();
 if(literal&&literal.length<=100&&!/[?!？。\n]/.test(literal)&&literal.split(/\s+/).length<=9){
  queries.unshift(literal);
  if(/^(?:[A-Z][a-z'-]+ ){2,4}[A-Z][a-z'-]+$/.test(literal)){
   const names=literal.split(' ');
   if(plan.headline?.person||names.length>=4)queries.splice(1,0,'"'+names[0]+' '+names.at(-1)+'"');
   queries.push('"'+literal+'"','"'+names.slice(1).join(' ')+'"');
  }
 }
 return [...new Set(queries)];
}
export function rankCandidates(candidates,focus,queries,recent){
 const terms=[...new Set([focus,...queries].filter(Boolean).map(s=>s.toLowerCase().replace(/"/g,'').trim()))];
 const words=(focus||'').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[];
 return candidates.map(item=>{
  const title=(item.title||'').toLowerCase();
  const text=[title,item.content,item.entry?.contentSnippet,item.url].filter(Boolean).join(' ').toLowerCase();
  const score=(terms.some(t=>title.includes(t))?80:0)+(terms.some(t=>text.includes(t))?45:0)
   +(item.searchHit?25:0)+words.reduce((n,w)=>n+(text.includes(w)?2:0),0);
  return {item,score,last:recent[item.url]||0};
 }).sort((a,b)=>Number(!!a.last)-Number(!!b.last)||b.score-a.score||a.last-b.last).map(x=>x.item);
}
export async function mapLimited(items,limit,fn){
 const values=new Array(items.length);let index=0;
 await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
  while(index<items.length){const i=index++;values[i]=await fn(items[i],i);}
 }));
 return values;
}
