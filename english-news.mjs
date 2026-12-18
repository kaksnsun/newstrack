import {eld} from 'eld/medium';
import {CATALOG,isRetiredSource} from './catalog.mjs';

const feeds=new Set(CATALOG.map(c=>c.url));
const unavailable=/(^|\.)(?:msn\.com|nytimes\.com|lemonde\.fr|ft\.com|washingtonpost\.com|apnews\.com|reuters\.com|news\.sky\.com)$/i;
function language(text){
 const letters=text.match(/\p{L}/gu)||[];
 if(!letters.length)return '';
 if(letters.filter(c=>!/[\p{Script=Latin}]/u.test(c)).length>letters.length*.15)return 'other';
 const result=eld.detect(text);
 return result.language==='en'||result.isReliable()||letters.length>=22?result.language:'';
}
export function englishCandidate(row,titleOnly){
 if(isRetiredSource(row.feedURL))return false;
 let url;
 try{url=new URL(row.url);}catch{return false;}
 if(unavailable.test(url.hostname)||/^\/(?:zhongwen|zh|de|fr|es|it|ja|ar|pt|ru|ko)(?:[-_/]|$)/i.test(url.pathname))return false;
 const declared=String(row.language||row.lang||'').trim().toLowerCase();
 if(declared&&/^[a-z]{2}([-_][a-z]+)?$/.test(declared)&&!/^en(?:[-_]|$)/.test(declared))return false;
 const title=String(row.title||'').replace(/https?:\/\/\S+/g,'').trim();
 // One-word headlines are especially ambiguous. Prefer accompanying text there.
 const detected=/^[a-z]+$/i.test(title)&&row.entry?.contentSnippet?'':language(title);
 if(detected)return detected==='en';
 const snippet=String(row.content||row.snippet||row.entry?.contentSnippet||'').slice(0,600);
 const context=language(snippet);
 if(context)return context==='en';
 return !titleOnly||feeds.has(row.feedURL)||/^en(?:[-_]|$)/.test(declared);
}
export function englishBody(text){
 return language(text.slice(0,3000))==='en';
}
