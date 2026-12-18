import {hash,textBlocks} from './core.mjs';

// A short teaser can help order the queue, but cannot establish irrelevance.
function feedSummary(entry){
 const plain=entry.contentSnippet||entry['content:encodedSnippet'];
 const summary=plain||textBlocks(String(entry.summary||entry.content||entry['content:encoded']||'').slice(0,6000)).join(' ');
 return summary.replace(/\s+/g,' ').trim().slice(0,1600);
}

export async function screenFeedPreview(candidate,context,judge){
 if(!candidate.entry)return;
 const summary=feedSummary(candidate.entry),title=candidate.title||'';
 const key=hash(JSON.stringify([context.key,title,summary,candidate.searchHit||false]));
 if(candidate.preview?.key===key)return true;
 const answer=await judge({title,content:summary,url:candidate.url});
 const scores=answer.answers;
 const relevance=scores.relevant?.noul,other=scores.other?.noul,specific=scores.specific?.noul;
 const focus=context.focus?.trim().toLowerCase();
 const literal=focus&&(title+' '+summary).toLowerCase().includes(focus);
 const informative=summary.length>=100&&summary.toLowerCase()!==title.toLowerCase()&&!/(?:…|\.\.\.)$/.test(summary);
 const valid=[relevance,other,specific].every(score=>Number.isFinite(score)&&score>=0&&score<=1);
 const skip=valid&&informative&&!literal&&!candidate.searchHit&&relevance<=0.02&&other>=0.88&&specific>=0.5;
 candidate.preview={key,priority:literal||relevance>=0.7?'high':skip?'unrelated':'uncertain'};
 return false;
}

export function orderPreviewWindow(window){
 // Return quick, conclusive exclusions before spending time on ambiguous originals.
 const priority=c=>c.searchHit||c.preview?.priority==='high'?0:c.preview?.priority==='unrelated'?1:2;
 return window.sort((a,b)=>priority(a)-priority(b));
}
