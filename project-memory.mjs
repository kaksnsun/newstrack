// Only archived passages have citation numbers. A note is a navigation aid,
// never a substitute for source text when a claim is checked.
import {citeAnswer,hash} from './core.mjs';
import {storyContext,storyHeading} from './briefing-evidence.mjs';
import {comparisonCandidates} from './knowledge.mjs';

const limit=22000;
const instructions='Prepare reusable event notes in English. Group repeated information by event, preserving the timeline, developments, positions and differences in coverage. State one fact per line with its subject, date if known and source, followed immediately by the passage number from this group in square brackets. Preserve uncertainty. Cite conflicting claims separately without deciding by majority. Distinguish event dates, publication dates and planned dates. Prioritize facts unique to each source. Omit headings, analysis and finished prose. Aim for at most 250 words.';

// Rebuild groups in the stored order whenever every member is still present.
// Appending a new article therefore changes neither earlier groups nor their
// citation addresses, even if the inbox was sorted differently this time.
export function projectGroups(evidence,scope,stored=[],pinned,versions=new Map()){
 const remaining=new Map();
 for(const p of evidence){
  if(!remaining.has(p.docId))remaining.set(p.docId,[]);
  remaining.get(p.docId).push(p);
 }
 const groups=[],sizes=new Map();
 for(const [id,rows] of remaining){
  const length=storyHeading(rows[0],{}).length+rows.reduce((n,p)=>n+p.text.length+12,0);
  // Use the original passage splitter if one story alone crosses the budget.
  if(length>limit)return null;
  sizes.set(id,length);
 }
 function add(ids){
  const passages=ids.flatMap(id=>remaining.get(id));
  const local=passages.map((p,i)=>({...p,number:i+1}));
  const key=hash(JSON.stringify([scope,ids.map(id=>versions.get(id)),local]));
  groups.push({key,ids,passages,local});
  for(const id of ids)remaining.delete(id);
 }
 if(pinned){
  for(const ids of pinned){
   if(!ids.length||!ids.every(id=>remaining.has(id)))throw new Error('简报断点与原文不一致');
   add(ids);
  }
  if(remaining.size)throw new Error('简报断点缺少原文');
  return groups;
 }
 for(const entry of stored){
  if(entry.scope===scope&&entry.ids.every(id=>remaining.has(id))&&
     entry.ids.reduce((n,id)=>n+sizes.get(id),0)<=limit)add(entry.ids);
 }
 let ids=[],size=0;
 for(const id of remaining.keys()){
  const length=sizes.get(id);
  if(ids.length&&size+length>limit){add(ids);ids=[];size=0;}
  ids.push(id);size+=length;
 }
 if(ids.length)add(ids);
 return groups;
}

export const memoryScope=(model,projectId,focus,language,system)=>hash(JSON.stringify([
 'event-notes-v1',model,projectId,focus,language,system,instructions
]));

export function eventRequest(group,system,focus,language){
 return [{role:'system',content:system},{role:'user',content:[
  instructions,'Focus: '+(focus||'General news'),'Output language: '+language,
  'Source passages',storyContext(group.local,{})
 ].join('\n')}];
}

export function recallNote(group,raw){
 if(!raw)return null;
 const {text,warning}=citeAnswer(raw.replace(/\[\s*(\d+)\s*\]/g,'[$1]'),group.local);
 if(warning||text.includes('[引用不可用]')||/\[\s*\d+\s*[-–—~至]/.test(text))return null;
 return text.replace(/\[(\d+)\]/g,(_,n)=>'['+group.passages[Number(n)-1].number+']');
}

// Recompute the comparison index across the entire current scope, including
// newly added sources that may contradict an otherwise reusable fact.
export function projectGuide(evidence,notes){
 const comparisons=comparisonCandidates(evidence);
 const primary=new Set([...notes.join('\n').matchAll(/\[(\d+)\]/g)].map(m=>+m[1]));
 const refs=new Set(comparisons.flatMap(g=>g.variants.map(v=>v.refs[0].number)));
 const rows=[];
 let size=0;
 for(const p of evidence){
  if(!refs.has(p.number))continue;
  const source=(p.sourceName||'').slice(0,70);
  const day=(p.publishedAt||'').slice(0,10);
  const line='['+p.number+'] '+source+' '+day;
  if(size+line.length+p.text.length<3800){
   rows.push(line+' '+p.text);size+=line.length+p.text.length;
  }
 }
 const sources=new Map();
 for(const p of evidence){
  if(!primary.has(p.number))continue;
  const tag=[p.sourceName?.slice(0,60),p.publishedAt?.slice(0,10)].filter(Boolean).join(' ');
  if(!tag)continue;
  if(!sources.has(tag))sources.set(tag,[]);
  sources.get(tag).push(p.number);
 }
 for(const [source,ids] of sources){
  const row=source+' → '+ids.join(',');
  if(size+row.length>5000)break;
  rows.push(row);size+=row.length;
 }
 return rows.length?'This index lists sources and publication dates. Verify event dates separately. Use excerpts only to check details. Similar figures may refer to different subjects, so verify that the accounts concern the same subject before reporting a discrepancy.\n'+rows.join('\n'):'';
}
