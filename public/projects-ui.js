import {escapeHTML as e} from './citations.js';
import {t,getLanguage} from './i18n.js';
import {smartHistoryBody} from './smart-ui.js';

const icon=name=>`<img class="icon" src="/icons/${name}.svg" alt="">`;
export function options(projects,id){
 return '<option value="">全部项目</option>'+projects.map(p=>`<option data-content value="${e(p.id)}" ${p.id===id?'selected':''}>${e(p.name)}</option>`).join('');

}
export function specOf(p){
 return {topics:[],keywords:'',region:'',interval:p?.interval||60,feeds:[],sites:[],...p?.spec};
}
export function nextCollection(project, timeZone = 'Asia/Shanghai') {
 if (!project || project.collectionMode==='once') return '';
 let value;
 if (!project.enabled) {
  value = '<span>无后续安排</span>';
 } else if (['running', 'preparing'].includes(project.status)) {
  value = '<span>本轮结束后安排</span>';
 } else if (Number.isFinite(Date.parse(project.nextRunAt))) {
  const start = new Date(project.nextRunAt);
  const display = new Intl.DateTimeFormat('sv-SE', {
   timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
   hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'shortOffset'
  }).format(start);
  value = `<time datetime="${start.toISOString()}" data-content>${e(display)}</time>`;
 } else {
  value = '<span>等待调度</span>';
 }
 return `<span class="project-next-collection"><span>下次采集</span> ${value}</span>`;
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
   rows.push({label:'采集中',name:collectionOnly?'':project?.name,progress:job.progress,timing:job.collectionTiming||{startedAt:job.createdAt}});
  }else if(!collectionOnly&&job.kind==='report'){
   const task=db.briefingTasks?.find(t=>t.id===job.taskId);
   if(projectId&&job.projectId!==projectId&&!task?.projectIds?.includes(projectId))continue;
   const template=db.templates?.find(t=>t.id===job.templateId);
   rows.push({label:'生成简报',name:task?.name||template?.name,progress:job.progress});
  }else if(!collectionOnly&&job.kind==='analysis'){
   const story=db.documents?.find(d=>d.id===job.documentId);
   if(projectId&&!story?.smartMatches?.[projectId])continue;
   rows.push({label:'阅读分析',name:story?.title,progress:job.progress});
  }
 }
 for(const project of db.smartSubscriptions||[]){
  if(!project.enabled||!project.queuedForScreening||collecting.has(project.id)||(projectId&&projectId!==project.id))continue;
  const run=project.history?.find(r=>r.id===project.screeningRunId);
  const timing=run&&{startedAt:run.startedAt,total:run.candidates,completed:run.candidates-project.queuedForScreening,
   msPerStory:run.error?null:run.msPerStory,resumeAt:project.screeningResumeAt};
  rows.push({label:'等待续筛',name:collectionOnly?'':project.name,pending:project.queuedForScreening,timing});
 }
 return rows;
}
export function duration(ms,estimate=false){
 const seconds=Math.max(0,Math.floor(ms/1000)),en=getLanguage()==='en';
 const minutes=estimate?Math.ceil(ms/60000):Math.floor(seconds/60);
 if(estimate&&seconds<60)return en?'<1 min':'不足 1 分钟';
 if(minutes>=60)return en?`${Math.floor(minutes/60)}h ${minutes%60}m`:`${Math.floor(minutes/60)}小时${minutes%60}分`;
 if(estimate)return en?`${minutes} min`:`${minutes} 分钟`;
 if(minutes)return en?`${minutes}m ${seconds%60}s`:`${minutes}分${seconds%60}秒`;
 return en?`${seconds}s`:`${seconds}秒`;
}
function collectionClock(timing,now){
 if(!timing||!Number.isFinite(Date.parse(timing.startedAt)))return '';
 const elapsed=Math.max(0,now-Date.parse(timing.startedAt));
 const remaining=timing.total-timing.completed;
 const ready=Number.isFinite(timing.msPerStory)&&timing.msPerStory>0&&remaining>=0;
 const wait=Math.max(0,(timing.resumeAt||0)-now);
 const end=timing.estimatedEnd;
 const estimate=end==null?elapsed+remaining*timing.msPerStory+wait:end-Date.parse(timing.startedAt);
 const total=ready&&estimate>elapsed?duration(estimate,true):t('估算中');
 return `<span class="task-timing" role="timer" aria-live="off"><span>${t('已耗时')} ${duration(elapsed)}</span><span>${t('预计总耗时')} ${e(total)}</span></span>`;
}
export function taskStatus(db,projectId,collectionOnly=false,now=Date.now()){
 const rows=taskRows(db,projectId,collectionOnly);
 return rows.map(row=>{
  const phase=row.pending?`<span>待筛选</span> ${e(row.pending)}`:e(row.progress||'准备材料');
  return `<div class="task-line"><i class="${row.pending?'task-queued':'task-spinner'}" aria-hidden="true"></i><strong>${e(row.label)}</strong>${row.name?`<span class="task-subject" data-content>${e(row.name)}</span>`:''}${phase?`<span class="task-phase">${phase}</span>`:''}${collectionClock(row.timing,now)}</div>`;
 }).join('');
}
const minutesPerUnit={minutes:1,hours:60,days:1440};
const maxIntervalMinutes=30*minutesPerUnit.days;
function dayLabel(n){
 return n+' '+(getLanguage()==='en'?(n===1?'day':'days'):'天');
}
function intervalLabel(minutes,unit='minutes'){
 const value=minutes/minutesPerUnit[unit];
 if(!Number.isInteger(value)||value<1||minutes>maxIntervalMinutes)return '';
 if(unit==='days')return dayLabel(value);
 return value+' '+t(unit==='hours'?'小时':'分钟');
}
function rules(p,db){
 const s=specOf(p);
 const channels=[...s.feeds.map(url=>db.catalog?.find(c=>c.url===url)?.name||url),...s.sites];
 const lines=[['关注主题',s.topics.join(' · ')],['关键词或具体需求',s.keywords],['原有筛选规则',p.prompt],['限定区域',s.region||'全球'],['报道时间',s.lookbackDays?dayLabel(s.lookbackDays):t('自动')],['筛选方式',t(s.screeningMode==='title'?'快速采集':'精准采集')],['采集方式',t(p.collectionMode==='once'?'单次采集':'定时采集')],['采集间隔',p.collectionMode==='once'?'':intervalLabel(s.interval,p.intervalUnit)],...(s.feeds.some(url=>db.catalog?.some(c=>c.url===url))?[['媒体检索',t(s.publisherSearch===false?'只看最新':'搜索更多')]]:[]),['采集渠道',channels.join('\n')]];
 const revisions=(p.ruleHistory||[]).map(r=>`<li data-content>${e(r.previous||'—')} → ${e(r.next)}</li>`).join('');
 return `<dl class="project-rules">${lines.filter(([,value])=>value).map(([label,value])=>`<div><dt>${label}</dt><dd ${value==='全球'?'':'data-content'}>${e(value)}</dd></div>`).join('')}</dl>${revisions?`<details><summary>规则历史</summary><ol>${revisions}</ol></details>`:''}`;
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
 const metric=(label,value,max,bar=true)=>`<span class="coverage-metric"><span>${label}</span> <strong>${value} / ${max} 篇</strong>${bar&&max?`<progress aria-label="${label}" value="${value}" max="${max}"></progress>`:''}</span>`;
 return `<div class="text-coverage caption-5">
  ${metric(pending&&!summary?'获取正文中...':'已下载正文',ready,total)}
  ${summary&&usable?metric('已生成摘要',summary.ready,usable):''}
  ${usable?metric('知识已就绪',indexed,usable,!!summary):''}
  ${pending?`<span><span>待下载</span> ${pending} 篇</span>`:''}
  ${feed?`<span><span>仅订阅内容</span> ${feed} 篇</span>`:''}
  ${failed?`<button class="text-btn" data-failed-articles="${e(project)}"><span>正文下载失败</span> ${failed} 篇 ›</button>`:''}
  ${summary?.failed?`<span class="text-failure"><span>摘要生成失败</span> ${summary.failed} 篇</span>`:''}
  ${retryCount?`<button type="button" class="text-btn" data-retry-incomplete title="只重试当前范围内未完成的任务">${icon('arrow-clockwise')}<span>重试 ${retryCount} 篇</span></button>`:''}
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
 if(summary.queued||summary.running)return status('生成摘要中',`${current}/${current+summary.queued}`,'active');
 if(failed)return status('正文下载失败',failed+' 篇','failed');
 if(summary.failed)return status('摘要生成失败',summary.failed+' 篇','failed');
 if(pending)return status('获取正文中...',`${ready}/${total}`,'active');
 if(summary.ready<usable)return status('已生成摘要',`${summary.ready}/${usable}`);
 if(indexed<usable)return status('知识已就绪',`${indexed}/${usable}`);
 if(feed)return status('仅订阅内容',feed+' 篇');
 return status('全部就绪','','ready');
}
function runActions(p,running,timeZone){
 if(!p.spec?.feeds?.length&&!p.spec?.sites?.length)return '<span class="caption-5 muted">请先为项目添加采集渠道</span>';
 const id=e(p.id),toggle=p.collectionMode!=='once'||running||p.queuedForScreening||!p.enabled;
 return `${toggle?`<button class="btn secondary" data-project-toggle="${id}">${p.enabled?'暂停采集':'恢复采集'}</button>`:''}
 <button class="btn secondary" data-project-run="${id}" ${!p.enabled||running?'disabled':''}>${running?'采集进行中':p.queuedForScreening?'继续筛选':'立即采集'}</button>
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
  <h1 class="project-index-title">项目 <small>${list.length}</small></h1>
  <button type="button" class="btn primary" data-project-new>${icon('plus')}新建项目</button>
 </header>
 <div class="project-index-items">${list.map(item=>`<div class="project-index-row"><button data-project-select="${e(item.id)}" aria-pressed="${p?.id===item.id}"><span class="project-dot ${item.enabled?'on':''}"></span><strong data-content>${e(item.name)}</strong><small>${counts.get(item.id)||0}</small></button><button class="icon-btn project-delete" type="button" data-project-delete="${e(item.id)}" title="删除项目" aria-label="${e(t('删除项目'))} ${e(item.name)}">${icon('trash')}</button></div>`).join('')}</div></aside>
 <article class="project-detail" ${p?`data-project-detail="${d}"`:''}>${!p?`<div class="project-empty"><h2>创建第一个项目</h2><button class="btn secondary" data-project-new>新建项目</button></div>`:`<header class="project-mast">
 <h2 data-content>${e(p.name)}</h2><div class="project-controls"><button class="icon-btn" data-project-view="earth" aria-label="新闻地图" title="新闻地图">${icon('globe')}</button><button class="icon-btn" data-project-view="report" aria-label="简报" title="简报">${icon('article')}</button><button class="btn secondary" data-project-edit="${d}" ${running?'disabled':''}>${icon('pencil-simple')}编辑项目</button></div>${fullTextSummary(docs.filter(doc=>doc.smartMatches?.[p.id]),p.id)}</header>
 <nav class="project-sections" aria-label="项目详情">${[['history','采集记录'],['rules','规则与渠道']].map(([key,label])=>`<button data-project-tab="${key}" aria-pressed="${tab===key}">${label}</button>`).join('')}</nav>
 <div class="project-pane" data-pane="${e(tab)}">${tab==='rules'?rules(p,db):`<div class="project-run-actions">${runActions(p,running,db.preferences?.timeZone)}</div><div class="project-task-status" role="status" data-task-status="collection" data-task-project="${d}">${taskStatus(db,p.id,true)}</div>${smartHistoryBody(db,p)}`}</div>`}</article></div></section>`;
}
function customSource(url,kind){
 return `<div class="custom-source"><input type="hidden" name="${kind==='rss'?'feeds':'sites'}" value="${e(url)}"><small>${kind==='rss'?'RSS':'网站'}</small><span data-content>${e(url)}</span><button type="button" class="icon-btn" data-remove-url aria-label="移除来源" title="移除来源">${icon('x')}</button></div>`;
}
const regionNames={'United Kingdom':'英国','United States':'美国',Germany:'德国',France:'法国',Qatar:'卡塔尔',Australia:'澳大利亚',Singapore:'新加坡',Japan:'日本',Canada:'加拿大',Ireland:'爱尔兰',India:'印度',Africa:'非洲',Belgium:'比利时'};
export function wizard(db,p){
 const s=specOf(p),catalog=db.catalog||[],checked=v=>v?'checked':'';
 const once=p?p.collectionMode==='once':true;
 const unit=p?.intervalUnit||'minutes';
 const fast=!p||s.screeningMode==='title';
 const media=catalog.map(m=>{
  const rss=m.type==='rss',url=rss?m.url:m.website,region=m.country||m.region;
  return `<label class="source-option"><input type="checkbox" name="${rss?'feeds':'sites'}" value="${e(url)}" ${checked((rss?s.feeds:s.sites).includes(url))}><span data-source-name data-content>${e(m.name)}</span><small>${e(regionNames[region]||region||'')}</small></label>`;
 });
 const scope=`<div class="publisher-scope" data-publisher-scope hidden>
  <div><strong id="publisher-scope-label">采集范围</strong>
   <div class="segmented" role="radiogroup" aria-labelledby="publisher-scope-label" aria-describedby="publisher-scope-hint">
    <label><input type="radio" name="publisherSearch" value="latest" ${checked(s.publisherSearch===false)}><span>只看最新</span></label>
    <label><input type="radio" name="publisherSearch" value="more" ${checked(s.publisherSearch!==false)}><span>搜索更多</span></label>
   </div>
  </div>
  <p class="caption-5 muted" id="publisher-scope-hint"></p>
 </div>`;
 const custom=[...s.feeds.filter(v=>!catalog.some(m=>m.url===v)).map(v=>customSource(v,'rss')),...s.sites.filter(v=>!catalog.some(m=>m.type==='website'&&m.website===v)).map(v=>customSource(v,'site'))];
 const customOnly=custom.length>0&&custom.length===s.feeds.length+s.sites.length;
 return `<form id="project-form" data-id="${e(p?.id||'')}" data-enabled="${p?.enabled!==false}" data-mode="${p?.collectionMode||'scheduled'}" data-profile="${e(p?.profileId||'')}" data-step="0" novalidate>
 <ol class="project-steps">${['命名','来源','需求'].map((label,i)=>`<li ${i===0?'aria-current="step"':''}><small>0${i+1}</small> <span>${label}</span></li>`).join('')}</ol>
 <fieldset><legend>项目名称</legend><input class="project-name" aria-label="项目名称" name="name" maxlength="100" value="${e(p?.name||'')}" placeholder="例如：欧洲能源政策" required></fieldset>
 <fieldset hidden><legend>选择采集来源</legend>
 <div class="segmented project-source-tabs"><button type="button" data-source-tab="builtin" class="${customOnly?'':'active'}" aria-pressed="${!customOnly}"><span>内置</span><small></small></button><button type="button" data-source-tab="custom" class="${customOnly?'active':''}" aria-pressed="${customOnly}"><span>自定义</span><small></small></button></div>
 <section data-source-panel="builtin" ${customOnly?'hidden':''}>
 <section class="project-source-group" data-picker="media" aria-label="媒体来源">
  <div class="source-picker-head">
   <button type="button" data-toggle-sources aria-expanded="true" aria-controls="source-list-media">${icon('caret-down')}<strong>媒体来源</strong><small data-group-count></small></button>
   <button type="button" class="text-btn" data-pick-group aria-controls="source-list-media">选择全部</button>
  </div>
  <div class="source-choices" id="source-list-media">${media.join('')}</div>
  ${scope}
 </section>
 </section>
 <section data-source-panel="custom" ${customOnly?'':'hidden'}><label class="field">网站或 RSS 地址<textarea rows="3" data-url-input placeholder="每行一个网址"></textarea></label><button type="button" class="btn secondary small" data-check-urls>识别并添加</button>
 <p class="caption-5 muted">自定义来源可与内置来源一起采集。网站按页面链接采集，RSS 读取最新推送。</p>
 <div role="status" data-url-status></div><div data-custom-list>${custom.join('')}</div></section>
 </fieldset>
 <fieldset hidden><legend>你想关注什么？<span class="required-mark" aria-hidden="true">*</span></legend>
 <div class="field"><textarea name="keywords" required rows="2" maxlength="500" aria-label="关键词或具体需求" placeholder="关键词或具体需求">${e(s.keywords)}</textarea></div>
 ${s.topics.map(topic=>`<input type="hidden" name="topics" value="${e(topic)}">`).join('')}
 <div class="screening-choice" role="radiogroup" aria-labelledby="screening-label">
 <strong id="screening-label">筛选方式</strong>
 <label><input type="radio" name="screeningMode" value="title" ${checked(fast)}><span><b>快速采集</b><span class="screening-tag">标题与摘要</span><small>默认按标题和摘要筛选。命中关键线索但相关性不明时，先读正文再决定是否入箱。</small></span></label>
 <label><input type="radio" name="screeningMode" value="full" ${checked(!fast)}><span><b>精准采集</b><span class="screening-tag">标题与正文</span><small>先下载正文，结合标题和正文判断是否加入收件箱，耗时较长。</small></span></label>
 </div>
 <details class="source-group" open><summary>时间、地点与频率</summary>
 <label class="field">报道时间<select name="lookbackDays">${[['','自动'],['1','近 1 天'],['7','近 7 天'],['14','近 14 天'],['30','近 30 天'],['90','近 90 天'],['365','近 1 年']].map(([v,t])=>`<option value="${v}" ${String(s.lookbackDays||'')===v?'selected':''}>${t}</option>`).join('')}</select></label>
 <label class="field">限定区域<input name="region" maxlength="300" placeholder="全球" value="${e(s.region)}"></label>
 <label class="field">采集方式<select name="collectionMode"><option value="once" ${once?'selected':''}>单次采集</option><option value="scheduled" ${once?'':'selected'}>定时采集</option></select></label>
 <div class="field" data-interval-field ${once?'hidden':''}><label for="project-interval">采集间隔</label>
 <div class="project-interval">
 <select aria-label="间隔单位" name="intervalUnit" ${once?'disabled':''}>${[['minutes','分钟'],['hours','小时'],['days','天']].map(([key,label])=>`<option value="${key}" ${unit===key?'selected':''}>${label}</option>`).join('')}</select>
 <input id="project-interval" name="interval" type="number" min="1" step="1" max="${maxIntervalMinutes/minutesPerUnit[unit]}" data-unit="${e(unit)}" value="${s.interval/minutesPerUnit[unit]}" required ${once?'disabled':''}>
 </div></div></details>
 <p class="project-review caption-5 muted" data-project-review></p></fieldset>
 <p class="form-error" role="alert"></p><footer class="dialog-footer"><button class="btn secondary" type="button" data-project-back hidden>上一步</button><button class="btn primary" type="submit" data-step-submit>下一步</button></footer></form>`;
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
 toggle.textContent=total&&count===total?'取消全选':'选择全部';
 toggle.disabled=!total;
 builtin.querySelector('[data-group-count]').textContent=count+' / '+total;
 const media=!!builtin.querySelector('[name=feeds]:checked');
 f.querySelector('[data-source-tab="builtin"] small').textContent=count||'';
 f.querySelector('[data-source-tab="custom"] small').textContent=f.querySelectorAll('.custom-source').length||'';
 f.querySelector('[data-publisher-scope]').hidden=!media;
 f.querySelector('#publisher-scope-hint').textContent=f.elements.publisherSearch.value==='more'?
  '保留最新报道，并通过所选媒体的官网搜索和新闻索引补充往期报道。':'只从所选媒体最近推送的新闻中筛选。';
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
  const criteria=[media?`<span>${s.publisherSearch?'搜索更多':'只看最新'}</span>`:'',f.querySelector('.custom-source')?'<span>自定义</span>':'',`<span>${t(s.screeningMode==='title'?'快速采集':'精准采集')}</span>`,...s.topics.map(t=>`<span>${e(t)}</span>`),s.keywords?`<span data-content>${e(s.keywords)}</span>`:'',s.region?`<span data-content>${e(s.region)}</span>`:'<span>全球</span>',s.lookbackDays?`<span>报道时间</span> ${dayLabel(s.lookbackDays)}`:'',t(once?'单次采集':'定时采集'),once?'':intervalLabel(s.interval,unit),enabled?'':`<span>${t('已暂停')}</span>`].filter(Boolean);
  f.querySelector('[data-project-review]').innerHTML=`<span>已选来源</span> ${s.feeds.length+s.sites.length} · `+criteria.join(' · ');
 }
}
export function step(f,n){
 f.dataset.step=n;f.querySelectorAll('fieldset').forEach((el,i)=>el.hidden=i!==n);
 f.querySelectorAll('.project-steps li').forEach((el,i)=>i===n?el.setAttribute('aria-current','step'):el.removeAttribute('aria-current'));
 f.querySelector('[data-project-back]').hidden=n===0;f.querySelector('[data-step-submit]').textContent=n===2?'保存项目':'下一步';
 f.querySelector('.form-error').textContent='';refreshSources(f);
 f.querySelector('fieldset:not([hidden]) :is(button,textarea,input):not(:disabled)')?.focus();
}
export async function checkURLs(f,api){
 const box=f.querySelector('[data-url-input]'),status=f.querySelector('[data-url-status]'),button=f.querySelector('[data-check-urls]');
 const values=[...new Set(box.value.trim().split(/\s+/).filter(Boolean))];
 if(!values.length)return;
 if(values.length>40){status.textContent=t('每次最多添加 40 个网址');return;}
 const next=f.querySelector('[data-step-submit]');
 next.disabled=true;button.disabled=true;box.readOnly=true;status.textContent=t('正在验证来源…');
 const failed=[],matched=[];
 try{
  for(const value of values){
   try{
    // Accept a publisher domain pasted directly from the address bar.
    const bareDomain=/^(?:[\p{L}\p{N}-]+\.)+[\p{L}\p{N}-]+(?::\d+)?(?:[/?#]|$)/u.test(value);
    let url;
    try{url=new URL(bareDomain?'https://'+value:value);}
    catch{throw new Error('请输入完整的 HTTP 或 HTTPS 网址');}
    if(!['http:','https:'].includes(url.protocol))throw new Error('请输入完整的 HTTP 或 HTTPS 网址');
    const source=await api('projects/inspect-url',{url:url.href});
    const existing=[...f.querySelectorAll('input[name=feeds],input[name=sites]')].find(input=>input.value===source.url);
    if(existing?.type==='checkbox'){
     existing.checked=true;
     matched.push(existing.closest('label').querySelector('[data-source-name]').textContent);
    }
    else if(!existing)f.querySelector('[data-custom-list]').insertAdjacentHTML('beforeend',customSource(source.url,source.type));
   }catch(error){failed.push({value,reason:t(error.message)});}
  }
  box.value=failed.map(x=>x.value).join('\n');
  status.textContent=[...failed.map(x=>x.value+' · '+x.reason),...(matched.length?[t('已选中对应的内置媒体')+' · '+matched.join(' / ')]:[])].join('\n');
 }finally{next.disabled=false;button.disabled=false;box.readOnly=false;refreshSources(f);}
}
