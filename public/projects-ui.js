import {escapeHTML as e} from './citations.js';
import {sourceLabel,uiMessage,storyCount,projectLabel} from './i18n.js';
import {smartHistoryBody} from './smart-ui.js';

const icon=name=>`<img class="icon" src="/icons/${name}.svg" alt="">`;
export function options(projects,id){
 return '<option value="">All projects</option>'+projects.map(p=>`<option data-content value="${e(p.id)}" ${p.id===id?'selected':''}>${e(projectLabel(p))}</option>`).join('');

}
export function specOf(p){
 return {topics:[],keywords:'',region:'',interval:p?.interval||60,feeds:[],sites:[],...p?.spec};
}
export function nextCollection(project, timeZone = 'Asia/Shanghai') {
 if (!project || project.collectionMode==='once') return '';
 let value;
 if (!project.enabled) {
  value = '<span>Not scheduled</span>';
 } else if (['running', 'preparing'].includes(project.status)) {
  value = '<span>Scheduled after this run</span>';
 } else if (Number.isFinite(Date.parse(project.nextRunAt))) {
  const start = new Date(project.nextRunAt);
  const display = new Intl.DateTimeFormat('sv-SE', {
   timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
   hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'shortOffset'
  }).format(start);
  value = `<time datetime="${start.toISOString()}" data-content>${e(display)}</time>`;
 } else {
  value = '<span>Awaiting scheduling</span>';
 }
 return `<span class="project-next-collection"><span>Next collection</span> ${value}</span>`;
}
function taskRows(db,projectId,collectionOnly){
 const rows=[],collecting=new Set();
 for(const job of db.jobs||[]){
  if(job.status!=='running')continue;
  if(job.kind==='smart'){
   const id=job.subscriptionId||job.key;
   if(projectId&&id!==projectId)continue;
   const project=db.smartSubscriptions?.find(p=>p.id===id);
   collecting.add(id);
   rows.push({label:'Collecting',name:collectionOnly?'':projectLabel(project),progress:job.progress,timing:job.collectionTiming||{startedAt:job.createdAt}});
  }else if(!collectionOnly&&job.kind==='report'){
   const task=db.briefingTasks?.find(t=>t.id===job.taskId);
   if(projectId&&job.projectId!==projectId&&!task?.projectIds?.includes(projectId))continue;
   const template=db.templates?.find(t=>t.id===job.templateId);
   const templateName=template?.builtIn?uiMessage(template.name,'Briefing'):template?.name;
   rows.push({label:'Generating briefing',name:task?.name||templateName,progress:job.progress});
  }else if(!collectionOnly&&job.kind==='analysis'){
   const story=db.documents?.find(d=>d.id===job.documentId);
   if(projectId&&!story?.smartMatches?.[projectId])continue;
   rows.push({label:'Analyzing story',name:story?.title,progress:job.progress});
  }
 }
 for(const project of db.smartSubscriptions||[]){
  if(!project.enabled||!project.queuedForScreening||collecting.has(project.id)||(projectId&&projectId!==project.id))continue;
  const run=project.history?.find(r=>r.id===project.screeningRunId);
  const timing=run&&{startedAt:run.startedAt,total:run.candidates,completed:run.candidates-project.queuedForScreening,
   msPerStory:run.error?null:run.msPerStory,resumeAt:project.screeningResumeAt};
  rows.push({label:'Queued for screening',name:collectionOnly?'':projectLabel(project),pending:project.queuedForScreening,timing});
 }
 return rows;
}
export function duration(ms,estimate=false){
 const seconds=Math.max(0,Math.floor(ms/1000));
 const minutes=estimate?Math.ceil(ms/60000):Math.floor(seconds/60);
 if(estimate&&seconds<60)return '<1 min';
 if(minutes>=60)return `${Math.floor(minutes/60)}h ${minutes%60}m`;
 if(estimate)return `${minutes} min`;
 if(minutes)return `${minutes}m ${seconds%60}s`;
 return `${seconds}s`;
}
function collectionClock(timing,now){
 if(!timing||!Number.isFinite(Date.parse(timing.startedAt)))return '';
 const elapsed=Math.max(0,now-Date.parse(timing.startedAt));
 const remaining=timing.total-timing.completed;
 const ready=Number.isFinite(timing.msPerStory)&&timing.msPerStory>0&&remaining>=0;
 const wait=Math.max(0,(timing.resumeAt||0)-now);
 const end=timing.estimatedEnd;
 const estimate=end==null?elapsed+remaining*timing.msPerStory+wait:end-Date.parse(timing.startedAt);
 const total=ready&&estimate>elapsed?duration(estimate,true):'Estimating…';
 return `<span class="task-timing" role="timer" aria-live="off"><span>Elapsed ${duration(elapsed)}</span><span>Estimated total ${e(total)}</span></span>`;
}
export function taskStatus(db,projectId,collectionOnly=false,now=Date.now()){
 const rows=taskRows(db,projectId,collectionOnly);
 return rows.map(row=>{
  const phase=row.pending?`<span>Pending screening</span> ${e(row.pending)}`:e(uiMessage(row.progress||'Preparing materials','In progress'));
  return `<div class="task-line"><i class="${row.pending?'task-queued':'task-spinner'}" aria-hidden="true"></i><strong>${e(row.label)}</strong>${row.name?`<span class="task-subject" data-content>${e(row.name)}</span>`:''}${phase?`<span class="task-phase">${phase}</span>`:''}${collectionClock(row.timing,now)}</div>`;
 }).join('');
}
const minutesPerUnit={minutes:1,hours:60,days:1440};
const maxIntervalMinutes=30*minutesPerUnit.days;
function dayLabel(n){
 return n+' '+(n===1?'day':'days');
}
function intervalLabel(minutes,unit='minutes'){
 const value=minutes/minutesPerUnit[unit];
 if(!Number.isInteger(value)||value<1||minutes>maxIntervalMinutes)return '';
 return value+' '+(value===1?unit.slice(0,-1):unit);
}
function rules(p,db){
 const s=specOf(p);
 const channels=[...s.feeds.map(url=>sourceLabel(db.catalog?.find(c=>c.url===url)?.name||url,url)),...s.sites];
 const lines=[['Topics',s.topics.join(' · ')],['Keywords or specific requirements',s.keywords],['Existing filter rules',p.prompt],['Region',s.region||'Worldwide'],['Publication window',s.lookbackDays?dayLabel(s.lookbackDays):'Automatic'],['Screening mode',s.screeningMode==='title'?'Quick collection':'Precise collection'],['Collection mode',p.collectionMode==='once'?'Run once':'Scheduled collection'],['Collection interval',p.collectionMode==='once'?'':intervalLabel(s.interval,p.intervalUnit)],...(s.feeds.some(url=>db.catalog?.some(c=>c.url===url))?[['Coverage',s.publisherSearch===false?'Latest only':'Search more']]:[]),['Sources',channels.join('\n')]];
 const revisions=(p.ruleHistory||[]).map(r=>`<li data-content>${e(r.previous||'—')} → ${e(r.next)}</li>`).join('');
 return `<dl class="project-rules">${lines.filter(([,value])=>value).map(([label,value])=>`<div><dt>${label}</dt><dd data-content>${e(value)}</dd></div>`).join('')}</dl>${revisions?`<details><summary>Rule history</summary><ol>${revisions}</ol></details>`:''}`;
}
export function articleStatus(d){
 return d.fullTextState||(d.fullTextId?'ready':d.pendingFullText||d.kind==='rss'?
  (d.fullTextError?'failed':d.pendingFullText?'pending':'feed'):'ready');
}
// One retry per inbox row, even when both the summary and the index are missing.
export function inboxRetryStories(stories){
 const retry=[];
 for(const d of stories){
  if(d.isDemo||d.deletedAt||d.readerOnly||d.supersededBy)continue;
  const status=articleStatus(d);
  if(status==='pending'||d.summaryState==='running'||d.summaryState==='queued')return [];
  if(status==='failed'&&d.url||status==='ready'&&(d.summaryState!=='ready'||!d.knowledgeReady))retry.push(d);
 }
 return retry;
}
function coverageCounts(stories,processed){
 const counts={total:stories.length,ready:0,pending:0,failed:0,feed:0,usable:0,indexed:0};
 const summary=processed?{ready:0,failed:0,queued:0,running:0,finished:0}:null;
 for(const story of stories){
  const status=articleStatus(story);
  counts[status]++;
  if(story.isDemo)continue;
  if(summary){
   if(story.summaryState==='queued')summary.queued++;
   else if(story.summaryState==='running')summary.running++;
   else if(processed.has(story.fullTextId||story.id))summary.finished++;
  }
  if(status!=='ready')continue;
  counts.usable++;
  if(story.knowledgeReady)counts.indexed++;
  if(summary&&story.summaryState==='ready')summary.ready++;
  if(summary&&story.summaryState==='failed')summary.failed++;
 }
 return {...counts,summary};
}
function coverageDetails({total,ready,pending,failed,feed,usable,indexed,summary},project='',retryCount=0){
 const metric=(label,value,max,bar=true)=>`<span class="coverage-metric"><span>${label}</span> <strong>${value} / ${storyCount(max)}</strong>${bar&&max?`<progress aria-label="${label}" value="${value}" max="${max}"></progress>`:''}</span>`;
 return `<div class="text-coverage caption-5">
  ${metric(pending&&!summary?'Fetching full text…':'Full text available',ready,total)}
  ${summary&&usable?metric('Summaries ready',summary.ready,usable):''}
  ${usable?metric('Indexed',indexed,usable,!!summary):''}
  ${pending?`<span><span>Pending download</span> ${storyCount(pending)}</span>`:''}
  ${feed?`<span><span>Feed only</span> ${storyCount(feed)}</span>`:''}
  ${failed?`<button class="text-btn" data-failed-articles="${e(project)}"><span>Full text unavailable</span> ${storyCount(failed)} ›</button>`:''}
  ${summary?.failed?`<span class="text-failure"><span>Summary failed</span> ${storyCount(summary.failed)}</span>`:''}
  ${retryCount?`<button type="button" class="text-btn" data-retry-incomplete title="Retry only unfinished tasks in the current results">${icon('arrow-clockwise')}<span>Retry ${storyCount(retryCount)}</span></button>`:''}
 </div>`;
}
export function fullTextSummary(stories,project=''){
 return coverageDetails(coverageCounts(stories),project);
}

// Count the visible stories once, using the downloaded copy's ID for batch progress.
export function inboxProgress(stories,processedIds){
 if(!stories.length)return null;
 const counts=coverageCounts(stories,new Set(processedIds));
 const {ready,total,failed,pending,feed,usable,indexed,summary}=counts;
 const current=summary.running+summary.finished;
 const details=coverageDetails(counts,'',inboxRetryStories(stories).length);
 const status=(label,value='',tone='')=>({label,value,tone,details});
 if(summary.queued||summary.running)return status('Summarizing',`${current}/${current+summary.queued}`,'active');
 if(failed)return status('Full text unavailable',storyCount(failed),'failed');
 if(summary.failed)return status('Summary failed',storyCount(summary.failed),'failed');
 if(pending)return status('Fetching full text…',`${ready}/${total}`,'active');
 if(summary.ready<usable)return status('Summaries ready',`${summary.ready}/${usable}`);
 if(indexed<usable)return status('Indexed',`${indexed}/${usable}`);
 if(feed)return status('Feed only',storyCount(feed));
 return status('All ready','','ready');
}
function runActions(p,running,timeZone){
 if(!p.spec?.feeds?.length&&!p.spec?.sites?.length)return '<span class="caption-5 muted">Add a source to this project first.</span>';
 const id=e(p.id),toggle=p.collectionMode!=='once'||running||p.queuedForScreening||!p.enabled;
 return `${toggle?`<button class="btn secondary" data-project-toggle="${id}">${p.enabled?'Pause collection':'Resume collection'}</button>`:''}
 <button class="btn secondary" data-project-run="${id}" ${!p.enabled||running?'disabled':''}>${running?'Collection in progress':p.queuedForScreening?'Resume screening':'Collect now'}</button>
 ${p.collectionMode==='scheduled'?nextCollection(p,timeZone):''}`;
}
export function workspace(db,{id,tab}){
 const list=db.smartSubscriptions||[];
 const p=list.find(p=>p.id===id)||list[0];
 const docs=(db.documents||[]).filter(d=>!d.deletedAt&&!d.readerOnly&&!d.supersededBy);
 const counts=new Map();for(const d of docs)for(const key of Object.keys(d.smartMatches||{}))counts.set(key,(counts.get(key)||0)+1);
 const d=p?e(p.id):'';
 const running=!!p&&(db.jobs||[]).some(j=>j.kind==='smart'&&j.status==='running'&&(j.subscriptionId||j.key)===p.id);
 return `<section class="projects"><div class="project-layout"><aside class="project-index">
 <header class="project-index-head">
  <h1 class="project-index-title">Projects <small>${list.length}</small></h1>
  <button type="button" class="btn primary" data-project-new>${icon('plus')}New project</button>
 </header>
 <div class="project-index-items">${list.map(item=>`<div class="project-index-row"><button data-project-select="${e(item.id)}" aria-pressed="${p?.id===item.id}"><span class="project-dot ${item.enabled?'on':''}"></span><strong data-content>${e(projectLabel(item))}</strong><small>${counts.get(item.id)||0}</small></button><button class="icon-btn project-delete" type="button" data-project-delete="${e(item.id)}" title="Delete project" aria-label="Delete project ${e(projectLabel(item))}">${icon('trash')}</button></div>`).join('')}</div></aside>
 <article class="project-detail" ${p?`data-project-detail="${d}"`:''}>${!p?`<div class="project-empty"><h2>No projects yet</h2><button class="btn secondary" data-project-new>New project</button></div>`:`<header class="project-mast">
 <h2 data-content>${e(projectLabel(p))}</h2><div class="project-controls"><button class="icon-btn" data-project-view="earth" aria-label="News Map" title="News Map">${icon('globe')}</button><button class="icon-btn" data-project-view="report" aria-label="Briefing" title="Briefing">${icon('article')}</button><button class="btn secondary" data-project-edit="${d}" ${running?'disabled':''}>${icon('pencil-simple')}Edit project</button></div>${fullTextSummary(docs.filter(doc=>doc.smartMatches?.[p.id]),p.id)}</header>
 <nav class="project-sections" aria-label="Project details">${[['history','Collection history'],['rules','Rules and sources']].map(([key,label])=>`<button data-project-tab="${key}" aria-pressed="${tab===key}">${label}</button>`).join('')}</nav>
 <div class="project-pane" data-pane="${e(tab)}">${tab==='rules'?rules(p,db):`<div class="project-run-actions">${runActions(p,running,db.preferences?.timeZone)}</div><div class="project-task-status" role="status" data-task-status="collection" data-task-project="${d}">${taskStatus(db,p.id,true)}</div>${smartHistoryBody(db,p)}`}</div>`}</article></div></section>`;
}
function customSource(url,kind){
 return `<div class="custom-source"><input type="hidden" name="${kind==='rss'?'feeds':'sites'}" value="${e(url)}"><small>${kind==='rss'?'RSS':'Website'}</small><span data-content>${e(url)}</span><button type="button" class="icon-btn" data-remove-url aria-label="Remove source" title="Remove source">${icon('x')}</button></div>`;
}
export function wizard(db,p){
 const s=specOf(p),catalog=db.catalog||[],checked=v=>v?'checked':'';
 const once=p?p.collectionMode==='once':true;
 const unit=p?.intervalUnit||'minutes';
 const fast=!p||s.screeningMode==='title';
 const media=catalog.map(m=>{
  const rss=m.type==='rss',url=rss?m.url:m.website,region=m.country||m.region;
  return `<label class="source-option"><input type="checkbox" name="${rss?'feeds':'sites'}" value="${e(url)}" ${checked((rss?s.feeds:s.sites).includes(url))}><span data-source-name data-content>${e(sourceLabel(m.name,url))}</span><small>${e(uiMessage(region||'',''))}</small></label>`;
 });
 const scope=`<div class="publisher-scope" data-publisher-scope hidden>
  <div><strong id="publisher-scope-label">Coverage</strong>
   <div class="segmented" role="radiogroup" aria-labelledby="publisher-scope-label" aria-describedby="publisher-scope-hint">
    <label><input type="radio" name="publisherSearch" value="latest" ${checked(s.publisherSearch===false)}><span>Latest only</span></label>
    <label><input type="radio" name="publisherSearch" value="more" ${checked(s.publisherSearch!==false)}><span>Search more</span></label>
   </div>
  </div>
  <p class="caption-5 muted" id="publisher-scope-hint"></p>
 </div>`;
 const custom=[...s.feeds.filter(v=>!catalog.some(m=>m.url===v)).map(v=>customSource(v,'rss')),...s.sites.filter(v=>!catalog.some(m=>m.type==='website'&&m.website===v)).map(v=>customSource(v,'site'))];
 const customOnly=custom.length>0&&custom.length===s.feeds.length+s.sites.length;
 return `<form id="project-form" data-id="${e(p?.id||'')}" data-enabled="${p?.enabled!==false}" data-mode="${p?.collectionMode||'scheduled'}" data-profile="${e(p?.profileId||'')}" data-step="0" novalidate>
 <ol class="project-steps">${['Name','Sources','Focus'].map((label,i)=>`<li ${i===0?'aria-current="step"':''}><small>0${i+1}</small> <span>${label}</span></li>`).join('')}</ol>
 <fieldset><legend>Project name</legend><input class="project-name" aria-label="Project name" name="name" maxlength="100" value="${e(p?.name||'')}" placeholder="e.g. European energy policy" required></fieldset>
 <fieldset hidden><legend>Choose sources</legend>
 <div class="segmented project-source-tabs"><button type="button" data-source-tab="builtin" class="${customOnly?'':'active'}" aria-pressed="${!customOnly}"><span>Built-in</span><small></small></button><button type="button" data-source-tab="custom" class="${customOnly?'active':''}" aria-pressed="${customOnly}"><span>Custom</span><small></small></button></div>
 <section data-source-panel="builtin" ${customOnly?'hidden':''}>
 <section class="project-source-group" data-picker="media" aria-label="Publisher feeds">
  <div class="source-picker-head">
   <button type="button" data-toggle-sources aria-expanded="true" aria-controls="source-list-media">${icon('caret-down')}<strong>Publisher feeds</strong><small data-group-count></small></button>
   <button type="button" class="text-btn" data-pick-group aria-controls="source-list-media">Select all</button>
  </div>
  <div class="source-choices" id="source-list-media">${media.join('')}</div>
  ${scope}
 </section>
 </section>
 <section data-source-panel="custom" ${customOnly?'':'hidden'}><label class="field">Website or RSS URLs<textarea rows="3" data-url-input placeholder="One URL per line"></textarea></label><button type="button" class="btn secondary small" data-check-urls>Check and add</button>
 <p class="caption-5 muted">Combine custom and built-in sources. Newstrack follows links on websites and reads the latest RSS entries.</p>
 <div role="status" data-url-status></div><div data-custom-list>${custom.join('')}</div></section>
 </fieldset>
 <fieldset hidden><legend>What should we follow?<span class="required-mark" aria-hidden="true">*</span></legend>
 <div class="field"><textarea name="keywords" required rows="2" maxlength="500" aria-label="Keywords or specific requirements" placeholder="Keywords or specific requirements">${e(s.keywords)}</textarea></div>
 ${s.topics.map(topic=>`<input type="hidden" name="topics" value="${e(topic)}">`).join('')}
 <div class="screening-choice" role="radiogroup" aria-labelledby="screening-label">
 <strong id="screening-label">Screening mode</strong>
 <label><input type="radio" name="screeningMode" value="title" ${checked(fast)}><span><b>Quick collection</b><span class="screening-tag">Headline and snippet</span><small>Check headlines and snippets. Read the full text when a potential match is unclear.</small></span></label>
 <label><input type="radio" name="screeningMode" value="full" ${checked(!fast)}><span><b>Precise collection</b><span class="screening-tag">Headline and full text</span><small>Download and check the full text of each story before adding it to the inbox. This takes longer.</small></span></label>
 </div>
 <details class="source-group" open><summary>Dates, region and frequency</summary>
 <label class="field">Publication window<select name="lookbackDays">${[['','Automatic'],['1','Past day'],['7','Past 7 days'],['14','Past 14 days'],['30','Past 30 days'],['90','Past 90 days'],['365','Past year']].map(([v,t])=>`<option value="${v}" ${String(s.lookbackDays||'')===v?'selected':''}>${t}</option>`).join('')}</select></label>
 <label class="field">Region<input name="region" maxlength="300" placeholder="Worldwide" value="${e(s.region)}"></label>
 <label class="field">Collection mode<select name="collectionMode"><option value="once" ${once?'selected':''}>Run once</option><option value="scheduled" ${once?'':'selected'}>Scheduled collection</option></select></label>
 <div class="field" data-interval-field ${once?'hidden':''}><label for="project-interval">Collection interval</label>
 <div class="project-interval">
 <select aria-label="Interval unit" name="intervalUnit" ${once?'disabled':''}>${[['minutes','Minutes'],['hours','Hours'],['days','Days']].map(([key,label])=>`<option value="${key}" ${unit===key?'selected':''}>${label}</option>`).join('')}</select>
 <input id="project-interval" name="interval" type="number" min="1" step="1" max="${maxIntervalMinutes/minutesPerUnit[unit]}" data-unit="${e(unit)}" value="${s.interval/minutesPerUnit[unit]}" required ${once?'disabled':''}>
 </div></div></details>
 <p class="project-review caption-5 muted" data-project-review></p></fieldset>
 <p class="form-error" role="alert"></p><footer class="dialog-footer"><button class="btn secondary" type="button" data-project-back hidden>Back</button><button class="btn primary" type="submit" data-step-submit>Next</button></footer></form>`;
}
export function readDraft(f){
 const data=new FormData(f);
 const intervalUnit=data.get('intervalUnit')||'minutes';
 const interval=Number(data.get('interval'))*minutesPerUnit[intervalUnit];
 return {id:f.dataset.id||undefined,name:data.get('name').trim(),collectionMode:data.get('collectionMode'),intervalUnit,enabled:f.dataset.enabled!=='false'||data.get('collectionMode')!==f.dataset.mode,spec:{
  publisherSearch:data.get('publisherSearch')==='more',screeningMode:data.get('screeningMode'),topics:data.getAll('topics'),keywords:data.get('keywords').trim(),region:data.get('region').trim(),interval,
  ...(data.get('lookbackDays')?{lookbackDays:Number(data.get('lookbackDays'))}:{}),
  feeds:[...new Set(data.getAll('feeds'))],sites:[...new Set(data.getAll('sites'))]
 }};
}
export function creationDraft(form){
 const {spec}=readDraft(form);
 return {spec,name:form.elements.name.value,keywords:form.elements.keywords.value,region:form.elements.region.value,
  interval:form.elements.interval.value,intervalUnit:form.elements.intervalUnit.value,mode:form.elements.collectionMode.value,step:Number(form.dataset.step),
  pending:form.querySelector('[data-url-input]').value,custom:!form.querySelector('[data-source-panel="custom"]').hidden};
}
export function restoreCreationDraft(form,draft){
 const {spec}=draft,fields=form.elements;
 fields.name.value=draft.name;fields.keywords.value=draft.keywords;fields.region.value=draft.region;
 fields.publisherSearch.value=spec.publisherSearch===false?'latest':'more';
 fields.screeningMode.value=spec.screeningMode||'full';
 fields.intervalUnit.value=fields.interval.dataset.unit=draft.intervalUnit||'minutes';
 fields.interval.value=draft.interval;fields.collectionMode.value=draft.mode;fields.lookbackDays.value=spec.lookbackDays||'';
 for(const name of ['feeds','sites']){
  const choices=[...form.querySelectorAll('input[name="'+name+'"]')];
  for(const value of spec[name]||[]){
   const input=choices.find(c=>c.value===value);
   if(input)input.checked=true;
   else form.querySelector('[data-custom-list]').insertAdjacentHTML('beforeend',customSource(value,name==='feeds'?'rss':'site'));
  }
 }
 form.querySelector('[data-url-input]').value=draft.pending;
 if(draft.custom)form.querySelector('[data-source-tab="custom"]').click();
 // A restored project without a remaining source must pass the source step again.
 step(form,draft.step===2&&!spec.feeds?.length&&!spec.sites?.length?1:draft.step);
}
export function refreshSources(f){
 const builtin=f.querySelector('[data-source-panel="builtin"]');
 const toggle=builtin.querySelector('[data-pick-group]');
 const total=builtin.querySelectorAll('.source-option input').length;
 const count=builtin.querySelectorAll('.source-option input:checked').length;
 toggle.textContent=total&&count===total?'Deselect all':'Select all';
 toggle.disabled=!total;
 builtin.querySelector('[data-group-count]').textContent=count+' / '+total;
 const media=!!builtin.querySelector('[name=feeds]:checked');
 f.querySelector('[data-source-tab="builtin"] small').textContent=count||'';
 f.querySelector('[data-source-tab="custom"] small').textContent=f.querySelectorAll('.custom-source').length||'';
 f.querySelector('[data-publisher-scope]').hidden=!media;
 f.querySelector('#publisher-scope-hint').textContent=f.elements.publisherSearch.value==='more'?
  'Include the latest stories and search publisher websites and news indexes for earlier coverage.':'Only check the latest stories from the selected publishers.';
 if(f.dataset.step==='2'){
  const {interval,intervalUnit,collectionMode}=f.elements,once=collectionMode.value==='once';
  const unit=intervalUnit.value;
  f.querySelector('[data-interval-field]').hidden=once;
  interval.disabled=intervalUnit.disabled=once;
  if(interval.dataset.unit!==unit){
   // Each unit keeps its own draft so the default 60 minutes never becomes 60 hours or days.
   interval.dataset[interval.dataset.unit]=interval.value;
   interval.dataset.unit=unit;
   interval.value=interval.dataset[unit]??(unit==='minutes'?'60':'1');
  }
  interval.max=String(maxIntervalMinutes/minutesPerUnit[unit]);
  const {spec:s,enabled}=readDraft(f);
  const criteria=[media?`<span>${s.publisherSearch?'Search more':'Latest only'}</span>`:'',f.querySelector('.custom-source')?'<span>Custom</span>':'',`<span>${s.screeningMode==='title'?'Quick collection':'Precise collection'}</span>`,...s.topics.map(t=>`<span data-content>${e(t)}</span>`),s.keywords?`<span data-content>${e(s.keywords)}</span>`:'',s.region?`<span data-content>${e(s.region)}</span>`:'<span>Worldwide</span>',s.lookbackDays?`<span>Publication window</span> ${dayLabel(s.lookbackDays)}`:'',once?'Run once':'Scheduled collection',once?'':intervalLabel(s.interval,unit),enabled?'':`<span>Paused</span>`].filter(Boolean);
  f.querySelector('[data-project-review]').innerHTML=`<span>Selected sources</span> ${s.feeds.length+s.sites.length} · `+criteria.join(' · ');
 }
}
export function step(f,n){
 f.dataset.step=n;f.querySelectorAll('fieldset').forEach((el,i)=>el.hidden=i!==n);
 f.querySelectorAll('.project-steps li').forEach((el,i)=>i===n?el.setAttribute('aria-current','step'):el.removeAttribute('aria-current'));
 f.querySelector('[data-project-back]').hidden=n===0;f.querySelector('[data-step-submit]').textContent=n===2?'Save project':'Next';
 f.querySelector('.form-error').textContent='';refreshSources(f);
 f.querySelector('fieldset:not([hidden]) :is(button,textarea,input):not(:disabled)')?.focus();
}
export async function checkURLs(f,api){
 const box=f.querySelector('[data-url-input]'),status=f.querySelector('[data-url-status]'),button=f.querySelector('[data-check-urls]');
 const values=[...new Set(box.value.trim().split(/\s+/).filter(Boolean))];
 if(!values.length)return;
 if(values.length>40){status.textContent='Add up to 40 URLs at once.';return;}
 const next=f.querySelector('[data-step-submit]');
 next.disabled=true;button.disabled=true;box.readOnly=true;status.textContent='Checking sources…';
 const failed=[],matched=[];
 try{
  for(const value of values){
   try{
    // Accept a publisher domain pasted directly from the address bar.
    const bareDomain=/^(?:[\p{L}\p{N}-]+\.)+[\p{L}\p{N}-]+(?::\d+)?(?:[/?#]|$)/u.test(value);
    let url;
    try{url=new URL(bareDomain?'https://'+value:value);}
    catch{throw new Error('Enter a complete HTTP or HTTPS URL.');}
    if(!['http:','https:'].includes(url.protocol))throw new Error('Enter a complete HTTP or HTTPS URL.');
    const source=await api('projects/inspect-url',{url:url.href});
    const existing=[...f.querySelectorAll('input[name=feeds],input[name=sites]')].find(input=>input.value===source.url);
    if(existing?.type==='checkbox'){
     existing.checked=true;
     matched.push(sourceLabel(existing.closest('label').querySelector('[data-source-name]').textContent,source.url));
    }
    else if(!existing)f.querySelector('[data-custom-list]').insertAdjacentHTML('beforeend',customSource(source.url,source.type));
   }catch(error){failed.push({value,reason:uiMessage(error.message,'Could not verify the source.')});}
  }
  box.value=failed.map(x=>x.value).join('\n');
  status.textContent=[...failed.map(x=>x.value+' · '+x.reason),...(matched.length?['Matching built-in publishers selected'+' · '+matched.join(' / ')]:[])].join('\n');
 }finally{next.disabled=false;button.disabled=false;box.readOnly=false;refreshSources(f);}
}
