// Persist offsets and signals, never substitute a generated summary for a source.
import {createHash} from 'node:crypto';
import {hasReportedTime} from './briefing-evidence.mjs';
const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const segmenter=new Intl.Segmenter('en',{granularity:'sentence'});
const dates=/\b(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}\b|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b|\d{4}-\d\d-\d\d)|\d{1,2}月\d{1,2}日/gi;
const uncertain=/\b(?:alleged|allegedly|unconfirmed|unclear|denied|disputed|planned|scheduled|however|investigation|contradicted)\b|否认|尚未|存疑|计划|调查中/i;
const terms=(text='')=>new Set(text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)||[]);
export const eligible=d=>!d.deletedAt&&!d.supersededBy&&!d.fullTextId&&!d.pendingFullText&&!d.isDemo&&d.kind!=='rss'&&d.paragraphs?.length;
function signature(d){
  return fingerprint([1,d.id,d.version,d.title,d.paragraphs.map(p=>[p.id,p.text])]);
}
export function remember(d){
  const key=signature(d);
  if(d.knowledge?.key===key)return true;
  const title=terms(d.title),facts=[];
  for(const p of d.paragraphs){
    for(const {segment,index} of segmenter.segment(p.text)){
      const text=segment.trim();
      if(text.length<32||/^(?:subscribe|sign up|advertisement|copyright|all rights reserved|read more|注册|订阅)/i.test(text))continue;
      const times=text.match(dates)||[];
      const names=text.match(/\b[A-Z][a-z]+(?: [A-Z][a-z]+){1,3}\b/g)||[];
      const quantities=text.match(/(?:[$€£]\s*)?\d+(?:[.,]\d+)*(?:\s*(?:million|billion|%|-year-old))?/gi)||[];
      const caveat=uncertain.test(text);
      const overlap=[...terms(text)].filter(t=>title.has(t)).length;
      const score=Math.min(3,overlap)+2*Number(times.length>0)+Number(names.length>0)+
        Number(quantities.length>0)+4*Number(/[$€£%]|million|billion/i.test(text))+2*Number(/-year-old/.test(text))+3*Number(caveat)+2*Number(hasReportedTime(text))+2/(1+facts.length);
      facts.push({id:p.id,start:index,end:index+segment.length,times,names,quantities,caveat,score});
    }
  }
  d.knowledge={key,version:d.version,title:d.title,facts:facts.sort((a,b)=>b.score-a.score).slice(0,32)};
  return false;
}

// Index each source independently. Only combine pointers in the current scope,
// so removing a story or switching projects cannot leak another project's facts.
export function knowledgeMaterials(docs,focus){
  let hits=0;
  const events=new Map(),query=terms(focus),scope=fingerprint(focus||"");
  const stories=docs.map(d=>{
    if(remember(d))hits++;
    const paragraphs=new Map(d.paragraphs.map(p=>[p.id,p]));
    // Cache the event index as per-article contributions, not a second copy of the corpus.
    const recall=({passages,anchors})=>{
      for(const [tag,id] of anchors){
        if(!events.has(tag))events.set(tag,[]);
        events.get(tag).push([d.id,id]);
      }
      return {...d,paragraphs:passages.map(([id,start,end])=>{
        const p=paragraphs.get(id);
        return {...p,text:p.text.slice(start,end)};
      })};
    };
    const existing=d.knowledge.events?.find(e=>e.scope===scope);
    if(existing)return recall(existing);
    const ranked=d.knowledge.facts.map(f=>{
      const p=paragraphs.get(f.id),text=p.text.slice(f.start,f.end).trim();
      const match=[...terms(text)].filter(t=>query.has(t)).length;
      return {f,p,text,score:f.score+Math.min(match,4)};
    }).sort((a,b)=>b.score-a.score);
    if(!ranked.length)return d;
    const chosen=new Map(),anchors=[];
    function include(row){
      if(!row)return;
      const {p,f,text}=row;
      const previous=chosen.get(p.id);
      if(previous?.text.includes(text))return;
      chosen.set(p.id,{...p,text:p.text.length<=320||previous?p.text:text});
      for(const tag of [...f.times,...f.names]){
        if(!anchors.some(([name,id])=>name===tag&&id===p.id))anchors.push([tag,p.id]);
      }
    }
    include(ranked.find(x=>x.f.caveat));
    include(ranked.find(x=>x.f.times.length));
    include(ranked.find(x=>x.f.quantities.some(n=>/[$€£%]|-year-old/.test(n))));
    const values=new Set();
    for(const row of ranked){
      const value=row.text.match(/[$€£]\s*[\d.,]+|\d+-year-old\s+\w+|\d+\s*(?:million|billion)\b/i)?.[0];
      if(value&&!values.has(value)&&values.size<6){values.add(value);include(row);}
    }

    for(const row of ranked){if(chosen.size>=4)break;include(row);}
    const passages=[...chosen.values()].map(({id,text})=>{
      const start=paragraphs.get(id).text.indexOf(text);
      return [id,start,start+text.length];
    });
    const contribution={scope,passages,anchors};
    d.knowledge.events=[contribution,...(d.knowledge.events||[]).slice(0,3)];
    return recall(contribution);
  });
  const links=[...events].filter(([,refs])=>new Set(refs.map(([id])=>id)).size>1);
  return {stories,summaries:{},links,stats:{memory:true,cachedStories:hits,indexedStories:docs.length-hits,eventLinks:links.length}};
}

export const prepared=d=>d.knowledge?.key&&d.knowledge.version===d.version&&d.knowledge.title===d.title;

export function forgetEventGroups(db,discard){
  if(!db.reportEventMemory)return;
  db.reportEventMemory=db.reportEventMemory.filter(group=>{
    if(!discard(group))return true;
    if(db.reportNoteCache)delete db.reportNoteCache[group.key];
    return false;
  });
}

export async function prepareKnowledge(desk,limit=32){
  let count=0;
  for(const d of desk.db.documents){
    if(!eligible(d)||prepared(d))continue;
    knowledgeMaterials([d],'');
    if(++count>=limit)break;
  }
  if(count)await desk.persist();
  return count;
}

// These are comparison candidates, not inferred identities or contradictions.
// Do not merge the amounts, their effective dates or their source attribution.
export function comparisonCandidates(evidence){
  const groups=new Map();
  for(const p of evidence){
    const seen=new Set();
    for(const m of p.text.matchAll(/\b(\d{1,3})[- ]year[- ]old\s+([a-z]{3,})\b|([$€£])\s?([\d.,]+\s*(?:million|billion|thousand)?)/gi)){
      if(m[2]&&/^(?:was|had|has|who|will|said|and|the|were|did|for|from)$/i.test(m[2]))continue;
      const tag=m[2]?'age · '+m[2].toLowerCase():'amount · '+m[3];
      const value=(m[1]||m[4]).trim();
      if(seen.has(tag+value))continue;
      seen.add(tag+value);
      if(!groups.has(tag))groups.set(tag,new Map());
      const values=groups.get(tag);
      if(!values.has(value))values.set(value,[]);
      values.get(value).push(p);
    }
  }
  return [...groups].filter(([,values])=>values.size>1&&new Set([...values.values()].flat().map(p=>p.docId)).size>1)
    .slice(0,12).map(([tag,values])=>({tag,variants:[...values].slice(0,8).map(([value,refs])=>({value,refs}))}));
}
