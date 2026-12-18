// The inbox and the reader must agree even for older stories whose original
// project was deleted or whose summary predates background generation.
export function summarySource(doc){
 if(!doc||doc.pendingFullText)return null;
 const snippet=doc.kind==='rss';
 if(doc.shortSummary?.text?.trim())return {summary:doc.shortSummary,snippet};
 const saved=Object.values(doc.analyses||{}).concat(Object.values(doc.savedAnalyses||{}))
  .find(a=>a.mode==='summary'&&a.text?.trim()&&(!a.docId||a.docId===doc.id)&&(!a.version||a.version===doc.version));
 if(saved)return {summary:saved,snippet};
 const matches=Object.values(doc.smartMatches||{}).filter(m=>m.llmModel&&m.summary?.trim());
 const match=matches.find(m=>!m.documentId||m.documentId===doc.id);
 if(match)return {match,snippet};
 if(matches.length)return {match:matches[0],snippet:true};
 return null;
}

export function summaryStatus(doc,activeId,source=summarySource(doc)){
 if(!doc||doc.pendingFullText)return 'missing';
 if(activeId&&activeId===doc.id)return 'running';
 if(source&&!source.snippet)return 'ready';
 if(doc.summaryState==='queued'||doc.summaryState==='failed')return doc.summaryState;
 return source?'snippet':'missing';
}

// The reader keeps the original markup and clickable citation targets.
export function summaryPreview(source){
 const text=source?.summary?.text||source?.match?.summary||'';
 return text.replace(/\[(?:\d+|引用不可用)\]/g,'')
  .replace(/^\s*(?:#{1,6}|[-*]|\d+[.)])\s+/gm,'')
  .replace(/\*\*([^*]+)\*\*/g,'$1')
  .replace(/\s+/g,' ').replace(/ +([.,;:!?，。；：！？])/g,'$1').trim();
}
