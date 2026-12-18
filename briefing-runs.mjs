import { nextBriefingAt } from './public/briefing-time.js';

function calendarDate(value) {
  return typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
}

export function materialRange(input, task) {
  const value=input.days===undefined ? (task?.days??7) : input.days;
  if(value==='custom'){
    const rangeStart=input.rangeStart??task?.rangeStart,rangeEnd=input.rangeEnd??task?.rangeEnd;
    if(!calendarDate(rangeStart)||!calendarDate(rangeEnd)||rangeStart>rangeEnd)throw new Error('请选择有效的材料起止日期');
    return {days:'custom',rangeStart,rangeEnd};
  }
  if(![1,7,14,30,'1','7','14','30','all'].includes(value))throw new Error('请选择材料范围');
  return {days:value==='all'?value:Number(value),rangeStart:null,rangeEnd:null};
}

export function trackingDefaults(task) {
  const before=task.trackingStatus;
  task.trackingStatus??=task.schedule?'active':'off';
  task.focus??='';
  task.memoryRevision??=1;
  // A legacy clock has no trustworthy ingestion cursor. Its next run establishes one.
  if(task.schedule&&task.trackingStatus==='active'&&!task.lastDeltaAt)task.needsBaseline=true;
  return !before;
}

// The downloaded body can arrive much later than its inbox entry. A project can
// also acquire a story that was already present in a different project.
export function arrivalTime(doc,projectIds){
  const collected=Date.parse(doc.parentCollectedAt||doc.collectedAt);
  if(!projectIds.length)return collected;
  const times=projectIds.filter(id=>doc.smartMatches?.[id]).map(id=>{
    const match=doc.smartMatches[id];
    return Date.parse(match.firstCollectedAt||match.createdAt)||collected;
  });
  return times.length?Math.min(...times):collected;
}

export function checkCollection(db,projectIds,from,to) {
  for(const project of db.smartSubscriptions||[]){
    if(projectIds.length&&!projectIds.includes(project.id))continue;
    const last=project.lastStats||project.history?.[0];
    const end=Date.parse(last?.finishedAt||project.lastRunAt);
    if(end<=Date.parse(from)||end>Date.parse(to))continue;
    const failed=last?.status==='failed'||project.status==='failed'||
      last?.channels?.length&&last.channels.every(c=>['failed','limited'].includes(c.status));
    if(failed)throw new Error('新闻采集失败，请先重试项目采集 · '+project.name);
  }
}

export function planRun(db,task,options,now,localDate){
  const {scheduled=false,retry=false,resume=false,editionId}=options;
  if((resume||retry&&['failed','interrupted'].includes(task.status))&&task.pendingRun){
    return structuredClone(task.pendingRun);
  }
  if(options.kind&&!['delta','full'].includes(options.kind))throw new Error('无效的总结类型');
  if(scheduled&&(!task.schedule||!task.nextRunAt||['paused','ended'].includes(task.trackingStatus)))throw new Error('追踪未开启');
  const replay=editionId&&db.reports.find(r=>r.id===editionId&&r.taskId===task.id&&r.kind==='delta');
  if(editionId&&(!replay||options.kind!=='delta'))throw new Error('所选增量版本不可用');
  if(replay&&!db.briefingSnapshots?.[replay.snapshotId])throw new Error('找不到当日材料快照，无法重新生成');
  if(options.kind==='delta'&&!scheduled&&!replay)throw new Error('请选择需要重新生成的增量版本');
  const baseline=!replay&&task.trackingStatus==='active'&&(!task.lastDeltaAt||task.needsBaseline);
  const kind=replay||scheduled&&!baseline&&task.lastDeltaAt?'delta':'full';
  const cutoffAt=replay?.cutoffAt||(scheduled&&!baseline?task.nextRunAt:now.toISOString());
  const date=replay?.date||localDate(new Date(cutoffAt),task.timeZone);
  const templateId=options.templateId||replay?.templateId||(kind==='delta'?task.deltaTemplateId:task.templateId);
  const template=db.templates.find(t=>t.id===templateId);
  if(!(replay&&replay.templateId===templateId)&&(!template||(template.kind||'full')!==kind))throw new Error('请选择对应类型的总结模板');
  const window=kind==='full'?materialRange(options,task):{};
  if(task.documentIds?.length&&options.days!==undefined&&window.days!==task.days)throw new Error('不能修改已选报道');
  return {kind,templateId,scheduled,baseline,date,cutoffAt,fromAt:replay?.fromAt||task.lastDeltaAt,
    ...window,...(replay?{editionId:replay.id,snapshotId:replay.snapshotId}:{})};
}

export function publishTracking(task,run,report){
  if(!run||run.snapshotId||(!run.baseline&&run.kind!=='delta'))return;
  task.lastDeltaAt=run.cutoffAt;
  if(run.baseline){
    task.baselineId=report.id;
    task.needsBaseline=false;
    delete task.lastDeltaDate;
  }else task.lastDeltaDate=run.date;
  task.nextRunAt=nextBriefingAt(task.schedule,new Date(run.cutoffAt));
  delete task.retryAt;
}

export function nextDayVersion(db,taskId,date){
  const key=taskId+':'+date;
  const counters=db.deltaCounters??={};
  counters[key]??=Math.max(0,...db.reports.filter(r=>r.taskId===taskId&&r.date===date&&r.kind==='delta').map(r=>r.dayVersion||1));
  return ++counters[key];
}

// Store the passages actually used on this date, once across its versions.
// Never reselect from today's mutable inbox when regenerating a previous day.
export function dailySnapshot({evidence,history,docs,stats,summaries,focus,projectIds,projectName,timeZone,coverage,memoryRevision}){
  const byDoc=new Map(docs.map(d=>[d.id,{id:d.id,title:d.title,sourceId:d.sourceId,sourceName:d.sourceName,
    kind:d.kind,url:d.url,version:d.version,collectedAt:d.collectedAt,parentCollectedAt:d.parentCollectedAt,
    publishedAt:d.publishedAt,paragraphs:[]}]));
  for(const e of evidence)byDoc.get(e.docId)?.paragraphs.push({id:e.paragraphId,text:e.text,page:e.page});
  return {history,docs:[...byDoc.values()],stats,summaries,focus,projectIds,projectName,timeZone,coverage,memoryRevision,
    evidence:evidence.map(({text,...metadata})=>metadata)};
}

export function restoreEvidence(saved){
  const paragraphs=new Map(saved.docs.map(d=>[d.id,new Map(d.paragraphs.map(p=>[p.id,p.text]))]));
  return saved.evidence.map(e=>({...e,text:paragraphs.get(e.docId).get(e.paragraphId)}));
}
