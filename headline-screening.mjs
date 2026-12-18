import {cleanClues} from './review-clues.mjs';
import {restrictedRegion} from './projects.mjs';
export function candidateSummary(row){
 const feed=row.entry||{};
 const raw=row.snippet||row.content||feed.contentSnippet||feed.summary||feed.description||'';
 return String(raw).slice(0,2400).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,600);
}
// Model hints may narrow the ambiguous set. Only literal user terms and
// unambiguous name variants can bypass the semantic review.
const normalize=value=>String(value||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\d]+/gu,' ').trim();
const contains=(text,phrase)=>phrase&&(' '+text+' ').includes(' '+phrase+' ');
const stop=new Set('the a an and of or as for in on is to was were by from with it at has have after about latest news update updates report reports live new says say how what why this that their will all over not watch world global today year old years city only please find track articles including other'.split(' '));
const generic=new Set('off out into through just more than when where which they them these could its him his her who she now day back first last local member family crowd rules judge case court suspect charged people public ruling reports breaking'.split(' '));
const eventTerms=text=>[...new Set(terms(text).filter(w=>!generic.has(w)).map(w=>/^(?:killing|killed|murder|death|attack|beating|assault|stabbing|shooting)$/.test(w)?'violence':w))];
const terms=text=>[...new Set(normalize(text).split(' ').filter(w=>w.length>=3&&!stop.has(w)&&!/^\d+$/.test(w)))];
export function headlineHints(value){
 const list=xs=>Array.isArray(xs)?[...new Set(xs.filter(x=>typeof x==='string'&&x.length<=70).map(normalize).filter(Boolean))].slice(0,10):[];
 const clues=cleanClues(value?.clues);
 return {person:value?.person===true,aliases:list(value?.aliases),anchors:list(value?.anchors),...(Object.keys(clues).length?{clues}:{})};
}
export function headlinePolicy(s,plan,candidates,history=[]){
 const raw=(s.spec?.keywords||s.prompt||'').trim();
 const focus=normalize(raw),words=focus.split(' ');
 const hints=headlineHints(plan.headline);
 const simple=!!focus&&!s.prompt&&!restrictedRegion(s.spec?.region)&&!s.spec?.topics?.length&&!plan.labels?.length&&words.length<=6&&
  !/[?!,，。|:：]|\b(only|except|exclude|without|not|and|or|must)\b|仅限|排除|只看|不要/i.test(raw);
 const person=!s.prompt&&words.length>=2&&words.length<=5&&(hints.person||
   (!plan.headline&&/^[A-Z][a-z]+(?: [A-Z][a-z]+){1,4}$/.test(raw)&&!/(summit|market|news|policy|energy|technology|regulation|bank|group|united|election)/i.test(raw)));
 const names=new Set([focus]);
 if(person){
  const first=words[0],last=words.at(-1),middle=words.slice(1,-1);
  names.add(first+' '+last);
  if(middle.length>=2){
   names.add(last+' '+middle.join(''));
   names.add(last+' '+middle.join(' '));
   names.add(middle.join('')+' '+last);
   names.add(middle.join(' ')+' '+last);
  }
  for(const alias of hints.aliases)if(contains(alias,first)&&contains(alias,last))names.add(alias);
 }
 const nameIn=text=>[...names].find(n=>contains(normalize(text),n));
 const exact=text=>!!nameIn(text);
 const anchors=new Set(terms(raw));
 const related=new Set(),examples=[],seeds=[];
 // Use only direct identity matches to seed the event. A review candidate
 // cannot introduce a new topic into the same round.
 if(person){
  const seen=new Set();
  for(const row of [...candidates,...history]){
   const title=normalize(row.title),summary=normalize(candidateSummary(row));
   if(!exact(title)&&!exact(summary))continue;
   const seed=(title+' '+summary).trim();
   if(seen.has(seed))continue;
   seen.add(seed);
   const sample=eventTerms(seed).filter(w=>!anchors.has(w)).slice(0,36);
   if(!sample.length)continue;
   examples.push(sample);
   for(const w of sample)related.add(w);
   seeds.push(seed.slice(0,170));
   if(examples.length>=40)break;
  }
 }
 const alternatives=[...hints.aliases,...hints.anchors].filter(x=>!stop.has(x)&&x.length>=2);
 function classify(title,summary=""){
  const text=normalize(title);
  if(simple&&exact(text))return 'exact';
  if(!focus)return 'review';
  const combined=normalize(title+' '+summary);
  if(exact(text)||exact(normalize(summary)))return 'review';
  const keys=person?eventTerms(combined):terms(combined);
  if(person){
   if(hints.aliases.some(a=>a.includes(' ')&&contains(combined,a)&&terms(a).some(w=>anchors.has(w))))return 'review';
   const hits=keys.filter(w=>related.has(w));
   if(hits.some(w=>w!=='violence')&&keys.some(w=>anchors.has(w)))return 'review';
   if(hits.length>=2&&examples.some(example=>{
    const common=hits.filter(w=>example.includes(w));
    return common.length>=3||common.length>=2&&common.some(w=>!['violence','local','people','police','court','state','york','chinese','american','public','case'].includes(w));
   }))return 'review';
   return 'reject';
  }
  if(exact(text)||keys.some(w=>anchors.has(w))||alternatives.some(a=>contains(combined,a)))return 'review';
  if(!anchors.size||/[^\x00-\x7f]/.test(raw)&&!alternatives.length)return 'review';
  return 'reject';
 }
 return {classify,context:seeds,person,simple,nameIn,reference(title,summary){
   const keys=eventTerms(title+' '+summary);
   if(exact(normalize(summary)))return '';
   let best=0,reference='';
   for(const [i,example] of examples.entries()){
    const overlap=keys.filter(w=>example.includes(w)).length;
    if(overlap>best){best=overlap;reference=seeds[i];}
   }
   return reference;
  },evidence(item){
  if(!simple||classify(item.title)!=='exact')return null;
  for(const [i,b] of item.blocks.slice(0,4).entries()){
   const text=(typeof b==='string'?b:b.text).trim();
   if(!exact(normalize(text))||text.length>1800||text.length<40)continue;
   return {summary:text.slice(0,300),reason:'标题和正文均明确匹配关注对象',labels:[],evidence:[{paragraphId:'p'+(i+1),quote:text,originURL:item.url}]};
  }
  return null;
 }};
}
