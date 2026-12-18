import {storageRow,storageAction,loadHistory,recoveryPage} from './storage-ui.js';
import {openModelEditor} from './model-editor.js';
import {summarySource} from './story-summary.js';
import {ChatStorage} from './chat-storage.js';
import {cleanupStories} from './inbox-cleanup.js';
import {inboxPattern,matchPriority} from './search-match.js';
import {nextBriefingAt,briefingProjectIds} from './briefing-time.js';
import * as briefUI from './briefing-ui.js';
import * as projectUI from './projects-ui.js';
import {runStories,refreshLiveRun,smartBadges,smartInboxFilters,smartReaderPanel} from './smart-ui.js';
import {earthPage,mountEarth,destroyEarth} from './earth-page.js';
import {initLanguage, localize, translateUI, sourceLabel, uiMessage, storyCount, projectLabel} from './i18n.js';
import {escapeHTML as e, markdown} from './citations.js';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const ic=n=>`<img class="icon" src="/icons/${n}.svg" alt="" aria-hidden="true">`;
const wordmark='<svg class="press-wordmark" aria-hidden="true" focusable="false" viewBox="0 0 496 69"><use href="#newstrack-lettering"/></svg>';
const iconButton=(name,label,attributes)=>`<button type="button" class="icon-btn" ${attributes} aria-label="${e(label)}" title="${e(label)}">${ic(name)}</button>`;
const displayDateFormats=new Map();
const fmt=(s,full=false,timeZone)=>{
 if(!s)return 'Not updated yet';
 const lang=document.documentElement.lang,zone=timeZone||db.preferences?.timeZone||'Asia/Shanghai';
 const key=[lang,zone,full].join('|');
 if(!displayDateFormats.has(key))displayDateFormats.set(key,new Intl.DateTimeFormat(lang,{timeZone:zone,month:'2-digit',day:'2-digit',...(full?{hour:'2-digit',minute:'2-digit'}:{})}));
 return displayDateFormats.get(key).format(new Date(s));
};
const today=(timeZone=db.preferences?.timeZone||'Asia/Shanghai')=>new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
let db={},page=new URLSearchParams(location.hash.slice(1)).get('view')==='report'?'report':'earth',reportTemplate='',citationsOn=localStorage.getItem('news-desk-citations')!=='off';
let activeBriefing='',activeEdition='',activeKind='full',activeDay='';
let filtersOpen=false,activeProject='',projectTab='history',reportProject='';
// Keep choices across map redraws, but start each visit with all news visible.
let radarProjects=[],radarFilters={},refreshMapSummary;
const projects=()=>db.smartSubscriptions||[];
function inboxProjectSelect(){
 const group=inboxGroup.length?`<option selected value="group" title="${e(projectNames(inboxGroup))}">${inboxGroup.length} projects selected</option>`:'';
 return `<select class="project-scope" id="inbox-subscription" aria-label="Project scope">${group}${projectUI.options(projects(),subscriptionFilter)}</select>`;
}
function projectEditor(id){const p=projects().find(x=>x.id===id);openModal('project',projectUI.wizard(db,p),p?'Edit project':'New project');$('#project-form [name=name]')?.focus();}
function matchesProjects(d,ids){
 return !ids.length||ids.some(id=>d.smartMatches?.[id]);
}
function selectRadarProjects(ids,trigger){
 const globe=$('[data-earth-globe]'),menu=$('#radar-project');
 const layersOpen=globe.classList.contains('layers-open');
 const menuScroll=menu.querySelector('.map-project-list').scrollTop;
 const panelScroll=$('#monitor-layers').scrollTop;
 const picker=trigger.hasAttribute('data-map-project');
 const value=trigger.value;
 radarProjects=ids;
 render();
 if(layersOpen){
  $('[data-earth-globe]').classList.add('layers-open');
  $('[data-map-layers]').setAttribute('aria-expanded','true');
 }
 const tab=$('.monitor-project-tabs [aria-pressed="true"]');
 if(picker){
  const next=$('#radar-project');
  next.open=!!value;
  next.querySelector('.map-project-list').scrollTop=menuScroll;
  const focus=value?$$('[data-map-project]').find(el=>el.value===value):next.querySelector('summary');
  focus?.focus({preventScroll:true});
 }else tab?.focus({preventScroll:true});
 $('#monitor-layers').scrollTop=panelScroll;
 if(tab)tab.parentElement.scrollLeft=Math.max(0,tab.offsetLeft-tab.parentElement.offsetLeft-8);
}
function radarScope(){
 if(radarProjects.length>1)return 'projects';
 return radarProjects.length?'project:'+radarProjects[0]:'all';
}
function radarPage(){
 const label=radarProjects.length>1?'Search or ask about the selected projects':radarProjects.length?'Search or ask about this project’s news':'Search or ask about the news';
 return earthPage({chatBar:queryBar(radarScope(),label,JSON.stringify(radarProjects)),projectIds:radarProjects,projects:projects().map(p=>({id:p.id,name:projectLabel(p)}))});
}
function contextProject(){return page==='report'?reportProject:page==='sources'?activeProject:subscriptionFilter;}
function viewProject(id){activeProject=id;projectTab='history';go('sources');}

let subscriptionFilter='',inboxGroup=[],smartLabel='',publisherFilter='';
function setInboxProjects(ids){
 subscriptionFilter=ids.length===1?ids[0]:'';
 inboxGroup=ids.length>1?ids:[];
}
function projectNames(ids){
 return ids.map(id=>projectLabel(projects().find(p=>p.id===id))||id).join(' · ');
}
function inInboxProjects(d){
 return subscriptionFilter?!!d.smartMatches?.[subscriptionFilter]:matchesProjects(d,inboxGroup);
}
let q='',readFilter='all',from='',to='',selected=new Set(),searchResults=null,searchSeq=0,searchTimer;
let reader=null,highlight='';
let chatScope={type:'all',ids:[]},chatTurns=[],chatBusy=false,chatController,chatProgress,chatClock;
const conversations=new Map(),recentChatByScope=new Map(),readerReturns=[];
let activeChat=null,pendingChat=null,historyOpen=false;
let modalKind='';
let articleLoadingId='';
let polling=false,lastJobSig='',lastReportSig='',draftChat='';const notifiedJobs=new Set();
const MODE_NAMES={original:'Original',summary:'Summary',plain:'Plain language',translation:'Full translation',overview:'Translated overview',fivews:'5Ws',timeline:'Timeline'};
let storageInterrupted=false;
function showRecovery(changed){
 if(storageInterrupted)return;
 storageInterrupted=true;
 destroyEarth();
 $('#app').innerHTML=recoveryPage(wordmark,changed);
 localize();
}
async function api(path,data,signal){
 const headers={};
 if(db.storage?.id&&path!=='storage')headers['X-Newstrack-Library']=db.storage.id;
 const request=data===undefined?{signal,headers}:{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(data),signal};
 const r=await fetch('/api/'+path,request),value=await r.json();
 if(!r.ok){
  if(value.code==='STORAGE_OFFLINE'||value.code==='LIBRARY_CHANGED')showRecovery(value.code==='LIBRARY_CHANGED');
  throw new Error(uiMessage(value.error)||'Request failed');
 }
 return value;
}
async function load(pollingState=false){
 const previous=db.stateToken;
 const next=await api(pollingState&&previous?'state?since='+encodeURIComponent(previous):'state');
 if(next.unchanged||(pollingState&&previous!==db.stateToken))return;
 db=next;if(!db.templates.some(t=>t.id===reportTemplate))reportTemplate=db.preferences.activeTemplateId;}
const inboxDateFormats=new Map();
function docDay(d){
 const zone=db.preferences.timeZone;
 if(!inboxDateFormats.has(zone))inboxDateFormats.set(zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}));
 return inboxDateFormats.get(zone).format(new Date(d.publishedAt||d.collectedAt));
}
function docs(){return(db.documents||[]).filter(d=>!d.deletedAt&&!d.supersededBy&&!d.readerOnly);}
function profileID(){return db.profiles.find(p=>p.isDefault)?.id||db.profiles[0]?.id||'';}
function toast(message,taskId=''){
 const el=$('#toast');
 el.textContent=uiMessage(message);el.dataset.failureTask=taskId;
 el.classList.add('show');clearTimeout(toast.timer);
 toast.timer=setTimeout(()=>el.classList.remove('show'),4500);
}
function clearBriefingFailure(id){
 for(const job of db.jobs)if(job.taskId===id&&job.status==='failed')notifiedJobs.add(job.id);
 const el=$('#toast');
 if(!id||el.dataset.failureTask!==id)return;
 clearTimeout(toast.timer);el.classList.remove('show');el.textContent='';delete el.dataset.failureTask;
}
function empty(icon,title,body,action=''){return `<div class="empty"><div class="empty-icon">${ic(icon)}</div><h2 class="heading-5">${title}</h2>${body?`<p>${body}</p>`:''}${action}</div>`;}
function warning(message){return `<div class="notice">${ic('info')}<span>${e(message)}</span></div>`;}

function header(eyebrow,title,description,actions=''){if(['report','inbox'].includes(page))return `<h1 class="sr-only">${page==='report'?'Briefing':'News inbox'}</h1><div class="page-actions"><div class="actions">${actions}</div></div>`;const labels={report:['DAILY','Daily brief'],inbox:['INBOX','News inbox'],sources:['SOURCES','News sources'],settings:['SETTINGS','Settings']};const [edition,name]=labels[page]||[eyebrow,title];return `<div class="page-heading"><div class="section-masthead"><span class="edition-word">${edition}</span><h1 class="heading-1">${name}</h1></div><div class="edition-bottom"><p class="body-6 muted">${description}</p><div class="actions">${actions}</div></div></div>`;}
function setOutcomeExpanded(button,expanded){
 document.getElementById(button.getAttribute('aria-controls')).hidden=!expanded;
 button.setAttribute('aria-expanded',String(expanded));
}
let inboxHeaderObserver;
function queryBar(scope, label, key=scope){
 return `<form class="context-query" data-query-scope="${e(scope)}" data-query-key="${e(key)}" role="search" aria-label="${e(label)}">
  ${ic('chat-circle-dots')}<input name="question" type="text" autocomplete="off" enterkeyhint="send" aria-label="${e(label)}" placeholder="${e(label)}">
  <button type="submit" aria-label="Open chat" title="Open chat">${ic('arrow-right')}</button></form>`;
}
function preserveQuery(root){
 const form=root.querySelector('[data-query-scope]');
 if(!form)return ()=>{};
 const input=form.querySelector('input'), value=input.value, focused=document.activeElement===input;
 const start=input.selectionStart,end=input.selectionEnd;
 return ()=>{
  const next=root.querySelector('[data-query-scope]');
  if(!next||next.dataset.queryKey!==form.dataset.queryKey)return;
  const field=next.querySelector('input');field.value=value;
  if(focused){field.focus({preventScroll:true});field.setSelectionRange(start,end);}
 };
}
function render(){
 if(storageInterrupted)return;
 const previousReading=$('.brief-reading'),previousReadingPosition=previousReading?.scrollTop||0;
 const versionMenu=previousReading?.querySelector('#brief-edition[open]');
 const menuScroll=versionMenu?.querySelector('.brief-version-menu')?.scrollTop||0;
 const controlFocus=document.activeElement?.closest('.brief-detail-controls [id]')?.id;
 const restoreQuery=preserveQuery($('#app'));
 const focused=page==='inbox'&&document.activeElement;
 const inboxFocus=focused?.dataset?.selectDoc?`[data-select-doc="${CSS.escape(focused.dataset.selectDoc)}"]`
   :focused?.id?.startsWith('inbox-')?'#'+CSS.escape(focused.id):null;
 const caret=focused?.id==='inbox-search'?[focused.selectionStart,focused.selectionEnd]:null;
 inboxHeaderObserver?.disconnect();
 destroyEarth();refreshMapSummary=null;
 const available=radarProjects.filter(id=>projects().some(p=>p.id===id));
 if(available.length!==radarProjects.length)radarProjects=available;
 if(page==='sources'&&!projects().some(p=>p.id===activeProject))activeProject=projects()[0]?.id||'';
 const openOutcomes=new Set($$('[data-outcome][aria-expanded="true"]').map(b=>b.getAttribute('aria-controls')));
 const expandedMatches=new Set($$('.search-matches details[open]').map(el=>el.dataset.matchesFor));
 const unread=docs().filter(d=>!d.read).length;
 $('#app').innerHTML=`<div class="app-shell"><header class="press-header"><a class="press-brand" href="/" aria-label="Newstrack home">${wordmark}</a><div class="lamp-anchor"><button class="model-lamp" aria-label="Model activity" aria-expanded="false" aria-controls="model-status"><span aria-hidden="true"></span></button><section id="model-status" class="model-popover" hidden aria-label="Model activity"><div data-model-rows data-content></div><button class="text-btn" data-go="models">Model settings</button></section></div><nav class="press-nav" aria-label="Main navigation">${[['earth','News map',''],['report','Briefing',''],['inbox','Inbox',unread],['sources','Projects','']].map(([id,label,count])=>`<button class="press-nav-link ${(page===id)?'active':''}" data-go="${id}" ${(page===id)?'aria-current="page"':''}>${label}${count!==''?`<small title="Unread">${count}</small>`:''}</button>`).join('')}<button type="button" class="press-nav-link" data-action="resume-chat" aria-haspopup="dialog" aria-controls="chat">Chat</button></nav><div class="press-tools"><button class="icon-btn ${page==='settings'?'selected':''}" data-go="settings" aria-label="Settings">${ic('gear-six')}</button></div></header><div class="workspace"><main id="main" class="main page-${page}">${page==='earth'?radarPage():page==='report'?reportPage():page==='sources'?projectUI.workspace(db,{id:activeProject,tab:projectTab}):page==='settings'?settingsPage():inboxPage()}</main></div></div>`;
 for(const b of $$('[data-outcome]'))if(openOutcomes.has(b.getAttribute('aria-controls')))setOutcomeExpanded(b,true);
 if(expandedMatches.size)for(const el of $$('.search-matches details'))if(expandedMatches.has(el.dataset.matchesFor))el.open=true;
 if(page==='inbox')syncSelectAll();
 localize();
 restoreQuery();
 const reading=$('.brief-reading');
 const position=reading&&previousReading?.dataset.edition===reading.dataset.edition?previousReadingPosition:0;
 if(reading&&previousReading?.dataset.edition===reading.dataset.edition){
  for(const selector of ['.brief-comparisons','.coverage']){
   const detail=reading.querySelector(selector);
   if(detail&&previousReading.querySelector(selector+'[open]'))detail.open=true;
  }
  const menu=reading.querySelector('#brief-edition');
  if(versionMenu&&menu){
   menu.open=true;
   menu.querySelector('.brief-version-menu').scrollTop=menuScroll;
  }
  if(controlFocus)document.getElementById(controlFocus)?.focus({preventScroll:true});
 }
 mountBriefingContents(reading,position);
 if(page==='inbox'&&typeof ResizeObserver!=='undefined'){
  const header=$('.press-header'),shell=$('.app-shell');
  const measure=()=>shell.style.setProperty('--inbox-header-height',header.offsetHeight+'px');
  measure();inboxHeaderObserver=new ResizeObserver(measure);inboxHeaderObserver.observe(header);
 }
 bindModelLamp();
 paintModelLamp();
 if(page==='earth')refreshMapSummary=mountEarth($('#main'),{
  today:today(),timeZone:db.preferences.timeZone,projectIds:radarProjects,filters:radarFilters,
  documents:docs().filter(d=>matchesProjects(d,radarProjects)),getReports:()=>db.reports,
  onReport:r=>r?openBriefing(editionTaskId(r),r.id):openBriefing()
 });
 if(inboxFocus){
  const field=$(inboxFocus);
  field?.focus({preventScroll:true});
  if(field&&caret)field.setSelectionRange(...caret);
 }
}
function systemTimeZoneField(){
 const zone=Intl.DateTimeFormat().resolvedOptions().timeZone||db.preferences.timeZone||'UTC';
 return `<input type="hidden" name="timeZone" value="${e(zone)}">`;
}
let probe = {key:'', checked:0, connected:false};
let checkingJev=false;
async function checkJevConnection(){
 if(checkingJev||!db.jevStatus?.needsCheck)return;
 checkingJev=true;
 try{await api('smart/jev/status',{});}catch{}finally{checkingJev=false;}
}
async function checkModelConnection(){
 void checkJevConnection();
 const profile=db.profiles.find(p=>p.id===profileID());
 if(!profile){probe={key:'',checked:0,connected:false};paintModelLamp();return;}
 const key=JSON.stringify([profile.id,profile.baseURL,profile.model,profile.updatedAt]);
 if(probe.key===key && Date.now()-probe.checked<300000)return;
 const current={key,pending:true,checked:Date.now(),connected:key===probe.key && probe.connected};
 probe=current;
 try{await api('model-connections/verify',{role:'llm'});current.connected=true;}
 catch{current.connected=false;}
 current.pending=false;if(current===probe)paintModelLamp();
}
let lampOpen=false,lampPinned=false,lampRequest=null;
function setLampOpen(open){
 const panel=$('#model-status');
 if(!panel)return;
 const opening=open&&!lampOpen;
 lampOpen=open;panel.hidden=!open;
 $('.model-lamp').setAttribute('aria-expanded',String(open));
 if(!open){lampPinned=false;return;}
 const rect=$('.lamp-anchor').getBoundingClientRect(),width=panel.offsetWidth;
 const left=Math.max(12,Math.min(rect.left+(rect.width-width)/2,document.documentElement.clientWidth-width-12));
 panel.style.setProperty('--lamp-panel-left',(left-rect.left)+'px');
 if(opening&&!lampRequest){
  lampRequest=api('model-activity').then(data=>{Object.assign(db,data);paintModelLamp();})
   .catch(()=>{}).finally(()=>{lampRequest=null;});
 }
}
function bindModelLamp(){
 const anchor=$('.lamp-anchor'),button=anchor.querySelector('button');
 setLampOpen(lampOpen);
 anchor.addEventListener('pointerenter',event=>{if(event.pointerType==='mouse')setLampOpen(true);});
 anchor.addEventListener('pointerleave',()=>{if(!lampPinned&&!anchor.contains(document.activeElement))setLampOpen(false);});
 anchor.addEventListener('focusin',()=>setLampOpen(true));
 anchor.addEventListener('focusout',event=>{if(!anchor.contains(event.relatedTarget))setLampOpen(false);});
 button.addEventListener('click',()=>{const pin=!lampPinned;setLampOpen(pin);lampPinned=pin;});
 anchor.addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.preventDefault();button.focus();setLampOpen(false);}
 });
}
document.addEventListener('pointerdown',event=>{
 if(lampOpen&&!event.target.closest('.lamp-anchor'))setLampOpen(false);
});
function paintModelLamp(){
 updateChatProgress();
 const lamp=$('.model-lamp');if(!lamp)return;
 const activities=db.modelActivities||[];
 const labels={busy:'Working',connected:'Idle',offline:'Disconnected',checking:'Checking connection',unconfigured:'Not configured'};
 const states=[],rows=[];
 for(const role of ['llm','jev']){
  const tasks=activities.filter(task=>task.role===role);
  let state;
  if(tasks.length)state='busy';
  else if(role==='llm')state=!profileID()?'unconfigured':probe.pending?'checking':probe.connected?'connected':probe.checked?'offline':'checking';
  else state=db.jevStatus?.state==='busy'?'checking':db.jevStatus?.state||'unconfigured';
  states.push(state);
  const badge=document.querySelector('[data-slot-status="'+role.toUpperCase()+'"]');
  if(badge){badge.dataset.state=state;badge.textContent=state==='connected'?'Connected':labels[state];}
  const items=tasks.map(task=>{
   const stage=uiMessage(task.stage,'Working'),mode=MODE_NAMES[task.mode]||'';
   const subject=[task.title,task.context].filter(Boolean).join(' · ')||(task.count?storyCount(task.count):'');
   return `<li><b>${e([mode,stage].filter(Boolean).join(' · '))}</b>${subject?`<span>${e(subject)}</span>`:''}</li>`;
  }).join('');
  rows.push(`<div class="model-activity-row"><div><strong>${role.toUpperCase()}</strong><span>${e(labels[state])}</span></div>${items?`<ul>${items}</ul>`:''}</div>`);
 }
 lamp.dataset.state=states.some(s=>s==='offline'||s==='unconfigured')?'offline':states.includes('busy')?'busy':states.includes('checking')?'checking':'connected';
 const content=$('[data-model-rows]'),html=rows.join('');
 if(content.innerHTML!==html)content.innerHTML=html;
}

function templateTitle(t){return t.builtIn?t.english||translateUI(t.name):t.name;}
function briefingTasks(){
 const tasks=[...(db.briefingTasks||[])],legacy=new Map();
 for(const t of db.templates.filter(t=>t.schedule?.enabled)){
  const id='archive:'+t.id+':';
  legacy.set(id,{id,name:templateTitle(t),templateId:t.id,schedule:t.schedule,legacy:true});
 }
 for(const r of db.reports.filter(r=>!r.taskId)){
  const id=editionTaskId(r);
  if(!legacy.has(id))legacy.set(id,{id,name:[r.projectName,translateUI(r.templateName)].filter(Boolean).join(' · '),templateId:r.templateId,projectId:r.projectId,projectDeleted:!!r.projectId&&!projects().some(p=>p.id===r.projectId),legacy:true});
 }
 return tasks.concat([...legacy.values()].map(t=>({...t,name:db.legacyBriefingNames?.[t.id]||t.name})));
}
function editionTaskId(r){return r.taskId||'archive:'+r.templateId+':'+(r.projectId||'');}
function taskEditions(id){return db.reports.filter(r=>editionTaskId(r)===id);}
function editionNumber(editions,report,index=editions.indexOf(report)){
 if(report.kind==='delta')return report.dayVersion??editions.slice(index).filter(r=>r.kind==='delta'&&r.date===report.date).length;
 return report.editionNumber??editions.length-index;
}
function editionLabel(editions,report,task){
 return '#'+editionNumber(editions,report)+' · '+briefingDate(report.createdAt,report.timeZone||task.timeZone);
}
function briefingJob(task){
 return db.jobs.find(j=>j.kind==='report'&&j.status==='running'&&(j.taskId===task.id||
  (task.legacy&&!j.taskId&&j.projectId===(task.projectId||'')&&j.templateId===task.templateId)));
}
function briefingView(task){
 const job=briefingJob(task);
 const busy=job||task.status==='paused'||task.status==='running';
 const busyKind=busy?(job?.reportKind||task.pendingRun?.kind||task.lastKind||'full'):'';
 return briefUI.historyView(taskEditions(task.id),{edition:activeEdition,kind:activeKind,date:activeDay,task},busyKind,job?.date||task.pendingRun?.date||task.lastAttemptDate);
}
function selectedReport(task=briefingTasks().find(t=>t.id===activeBriefing)){
 return task&&briefingView(task).report;
}
function openBriefing(id='',edition='',kind='full',day=''){
 activeBriefing=id;activeEdition=edition;page='report';
 const task=briefingTasks().find(t=>t.id===id);
 const chosen=edition&&taskEditions(id).find(r=>r.id===edition);
 const canReadDelta=task&&(briefUI.trackingState(task)!=='off'||taskEditions(id).some(r=>r.kind==='delta'));
 activeKind=canReadDelta&&(chosen?chosen.kind:kind)==='delta'?'delta':'full';
 activeDay=activeKind==='delta'?(chosen?.date||(/^\d{4}-\d{2}-\d{2}$/.test(day)?day:'')):'';
 reportProject=task?.projectId||'';reportTemplate=task?.templateId||db.preferences.activeTemplateId;
 const route=new URLSearchParams({view:'report'});
 if(id)route.set('task',id);
 if(activeKind==='delta')route.set('kind','delta');
 if(activeDay)route.set('date',activeDay);
 if(edition)route.set('edition',edition);
 history.replaceState(null,'','#'+route);
 render();window.scrollTo(0,0);
}
function briefingDate(value,zone){
 return value?new Intl.DateTimeFormat(document.documentElement.lang,{timeZone:zone||db.preferences.timeZone,dateStyle:'medium',timeStyle:'short'}).format(new Date(value)):'';
}
function scheduleFields(task,fullId,tracking){
 const deltaId=task?.deltaTemplateId||briefUI.recommendedDelta(db.templates,fullId);
 return `<fieldset data-repeat-fields ${tracking?'':'hidden disabled'}>
 ${briefUI.deltaTemplateField(db.templates,deltaId)}
 <label class="field">Run at<input type="time" required name="time" value="${e(task?.schedule?.time||'08:00')}"></label>
 ${systemTimeZoneField()}
 ${task?.schedule?.frequency==='weekdays'?'<label class="field">Frequency<select name="frequency"><option value="weekdays">Weekdays</option><option value="daily">Daily</option></select></label>':''}
 <p class="caption-5 muted" aria-live="polite" data-next-run></p></fieldset>`;
}
function briefingProjectPicker(selected){
 const picked=new Set(selected),list=projects(),names=new Set(),duplicates=new Set();
 for(const p of list){if(names.has(p.name))duplicates.add(p.name);names.add(p.name);}
 return `<div class="field"><span id="brief-project-label">Projects (select one or more)</span>
 <details class="brief-project-picker">
 <summary aria-labelledby="brief-project-label brief-project-value brief-project-count"><span id="brief-project-value" aria-live="polite"></span><small id="brief-project-count"></small>${ic('caret-down')}</summary>
 <div class="brief-project-options" role="group" aria-labelledby="brief-project-label">
 <label><input type="checkbox" data-all-projects ${selected?.length===0?'checked':''}>All projects</label>
 ${list.map(p=>`<label><input type="checkbox" name="projectIds" value="${e(p.id)}" ${picked.has(p.id)?'checked':''}><span data-content>${e(projectLabel(p))}</span>${duplicates.has(p.name)&&p.createdAt?`<small>${e(fmt(p.createdAt,true))}</small>`:''}</label>`).join('')}
 </div></details></div>`;
}
// [] explicitly includes all projects. Clearing the last check must never widen the scope.
function selectedBriefingProjects(form){
 if(form.querySelector('[data-all-projects]')?.checked)return [];
 const ids=[...form.querySelectorAll('[name=projectIds]:checked')].map(input=>input.value);
 return ids.length?ids:null;
}
function bindBriefingProjects(form){
 const picker=form.querySelector('.brief-project-picker'),summary=picker.querySelector('summary');
 const inputs=[...picker.querySelectorAll('input')],all=inputs[0];
 function choose({target}){
  if(target===all&&all.checked)for(const input of inputs.slice(1))input.checked=false;
  else if(target!==all&&target?.checked)all.checked=false;
  const selected=inputs.slice(1).filter(input=>input.checked);
  const label=picker.querySelector('#brief-project-value');
  label.toggleAttribute('data-content',selected.length>0);
  label.textContent=selected.length?selected.map(input=>input.nextElementSibling.textContent).join(', '):all.checked?'All projects':'Select a project';
  picker.querySelector('#brief-project-count').textContent=selected.length>1?'('+selected.length+')':'';
  localize(picker);
  form.querySelector('[type=submit]').disabled=!all.checked&&!selected.length;
 }
 choose({});
 picker.addEventListener('input',choose);
 picker.addEventListener('change',choose);
 picker.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&picker.open){event.preventDefault();picker.open=false;summary.focus();return;}
  if(event.key==='Enter'&&event.target!==summary){event.preventDefault();event.target.click();return;}
  if(!['ArrowUp','ArrowDown'].includes(event.key))return;
  event.preventDefault();picker.open=true;
  const direction=event.key==='ArrowDown'?1:-1,index=inputs.indexOf(event.target);
  const next=index<0?(direction===1?0:inputs.length-1):(index+direction+inputs.length)%inputs.length;
  inputs[next].focus();
 });
 const outside=event=>{if(!picker.contains(event.target))picker.open=false;};
 const dialog=form.closest('dialog'),controller=new AbortController();
 for(const event of ['pointerdown','focusin'])dialog.addEventListener(event,outside,{signal:controller.signal});
 dialog.addEventListener('close',()=>controller.abort(),{once:true});
}
function formFooter(label,back='close-modal'){
 return `<p class="form-error" role="alert"></p><footer class="dialog-footer"><button class="btn secondary" type="button" data-action="${back}">Cancel</button><button type="submit" class="btn primary">${label}</button></footer>`;
}
function fullFields(settings,fixed){
 return `<div class="brief-form-pair"><label class="field">Full briefing template<select name="templateId" required>${briefUI.templateOptions(db.templates,'full',settings.templateId)}</select></label>
 ${fixed?'':briefUI.rangeField(settings.days)}</div>${fixed?'':briefUI.customDates(settings)}`;
}
function showBriefingForm(task=null,ids=task?.documentIds||[],draft=null,start=false){
 const editing=!!task,projectId=page==='inbox'?subscriptionFilter:reportProject;
 const projectIds=editing?briefingProjectIds(task):draft?draft.projectIds:projectId?[projectId]:[];
 const fixed=!!ids.length,tracking=start||!!task?.schedule;
 const fullId=task?.templateId||'summary',name=task?.name||'';
 const scopePicker=(!fixed||start)?briefingProjectPicker(projectIds):`<p class="caption-5"><span>Selected stories</span> · ${ids.length}</p>`;
 const type=tracking?briefUI.trackingState(task):'off';
 const title=start?'Start tracking':!editing?'New briefing':tracking?'Tracking settings':'Task settings';
 openModal('briefing',`<form id="briefing-form" class="brief-form" data-task="${e(task?.id||'')}" data-start="${start}">
 ${start?'<p class="brief-form-note">Generate a full briefing now, then add updates on schedule.</p>':''}
 ${fixed&&start?'<p class="brief-form-note">Tracking will cover all stories in the selected projects, including any new arrivals.</p>':''}
 ${scopePicker}
 ${start?'':`<label class="field">Task name<input name="name" required maxlength="150" value="${e(name)}"></label>
 <label class="field"><span>Focus (optional)</span><textarea name="focus" rows="2" maxlength="3000" placeholder="For example, compare national climate policies, emissions pledges and changes in position">${e(task?.focus||'')}</textarea></label>`}
 ${fullFields(task||{templateId:fullId},fixed&&!start)}
 ${editing?'<p class="brief-form-note" data-rebuild hidden>Your focus or projects changed. Saving will generate a new full briefing.</p>':''}
 ${!editing&&!fixed?`<label class="brief-tracking-choice check-label"><input type="checkbox" name="recurring">Ongoing tracking</label>`:''}
 ${tracking||(!editing&&!fixed)?scheduleFields(task,fullId,tracking):''}
 ${formFooter(start?'Start and generate':editing?'Save':'Generate full briefing')}</form>`,title);
 const form=$('#briefing-form');form.briefingDocIds=ids;form.dataset.autoName=name;
 if(form.querySelector('.brief-project-picker'))bindBriefingProjects(form);
 if(!editing)form.dataset.request=crypto.randomUUID();
 const f=form.elements;
 // Keep the saved pairing until the full template changes.
 if((tracking&&(!start||task?.schedule))||draft?.pinnedDelta)form.dataset.pinnedDelta='true';
 let previewKey;
 const refresh=event=>{
  const enabled=tracking||!!f.recurring?.checked;
  briefUI.updateRange(form);
  briefUI.updateTrackingFields(form,db.templates,enabled,event?.target);
  if(!editing&&f.name.value===form.dataset.autoName){
   const names=[...form.querySelectorAll('[name=projectIds]:checked')].map(input=>input.nextElementSibling.textContent);
   const projectName=names.slice(0,2).join(' + ')+(names.length>2?' + '+(names.length-2):'');
   const template=db.templates.find(t=>t.id===f.templateId.value);
   const templateName=template&&templateTitle(template);
   form.dataset.autoName=[projectName||templateName,f.days?f.days.selectedOptions[0].textContent:''].filter(Boolean).join(' · ').slice(0,150);
   f.name.value=form.dataset.autoName;
  }
  if(editing&&!start){
   const picked=fixed?projectIds:selectedBriefingProjects(form);
   const changed=(f.focus.value.trim()!==(task.focus||''))||type==='active'&&picked&&(picked.length!==projectIds.length||picked.some(id=>!projectIds.includes(id)));
   form.querySelector('[data-rebuild]').hidden=!changed;
  }
  const key=enabled&&[f.time.value,f.timeZone.value,f.frequency?.value].join('/');
  if(enabled&&key!==previewKey){
   previewKey=key;
   const when=form.querySelector('[data-next-run]');
   when.textContent='';
   if(!start&&['paused','ended'].includes(type))when.textContent=briefUI.trackingLabel(task);
   else if(f.time.value&&f.time.validity.valid&&f.timeZone.value){
    const next=nextBriefingAt({frequency:f.frequency?.value||'daily',time:f.time.value,timeZone:f.timeZone.value});
    when.textContent='Next run'+' · '+briefingDate(next,f.timeZone.value);
   }
  }
  if(!editing)form.querySelector('[type=submit]').textContent=enabled?'Start and generate':'Generate full briefing';
 };
 localize(form);refresh();form.addEventListener('input',refresh);form.addEventListener('change',refresh);
}
function showRegeneration(task,report){
 const delta=activeKind==='delta';
 if(delta&&!report)return;
 const fixed=!!task.documentIds?.length;
 const templateId=delta?report.templateId:db.templates.some(t=>t.id===report?.templateId&&briefUI.kindOf(t)==='full')?report.templateId:task.templateId;
 const content=delta?`<p class="brief-form-note" data-content>${e(report.date)} · <span data-ui>Uses that day’s stories and the facts known at the time</span></p>
  <label class="field">Incremental briefing template<select name="templateId" required>${briefUI.templateOptions(db.templates,'delta',templateId,report)}</select></label>`:
  fullFields({...task,templateId},fixed);
 openModal('regenerate',`<form id="brief-regenerate" class="brief-form" data-task="${e(task.id)}" data-kind="${activeKind}" data-edition="${e(report?.id||'')}" data-date="${e(report?.date||'')}">
  ${content}<p class="brief-form-note">Creates a new edition and keeps previous editions and task settings.</p>${formFooter('Regenerate')}</form>`,
  delta?'Regenerate update':'Regenerate full briefing');
 const form=$('#brief-regenerate');
 briefUI.updateRange(form);form.addEventListener('change',()=>briefUI.updateRange(form));
}
function confirmTracking(task,action){
 const [label,note]={
  pause:['Pause tracking','Pause automatic updates and keep all saved briefings and settings.'],
  resume:['Resume tracking','Generate a full briefing and resume daily updates. Days skipped while paused will not be backfilled.'],
  end:['End tracking','Stop automatic updates and keep all previous briefings available.']
 }[action];
 openModal('tracking',`<form id="brief-tracking-form" class="brief-form" data-task="${e(task.id)}" data-command="${action}">
  <strong data-content>${e(task.name)}</strong><p>${note}</p>${formFooter(label)}</form>`,label);
}

// Keep unfinished creation forms within the current browser tab and route.
function libraryKey(key){return db.storage?.libraryId?key+':'+db.storage.libraryId:key;}
const formDraftKey='newstrack-create-form-v1';
function rememberCreationForm(){
 const form=document.querySelector('dialog[open] #project-form, dialog[open] #briefing-form');
 try{
  if(!form||form.dataset.id||form.dataset.task){sessionStorage.removeItem(libraryKey(formDraftKey));return;}
  const draft={hash:location.hash,kind:form.id,request:form.dataset.request};
  if(form.id==='project-form'){
   Object.assign(draft,projectUI.creationDraft(form));
  }else{
   draft.ids=form.briefingDocIds;
   draft.fields={};
   if(!draft.ids.length)draft.projectIds=selectedBriefingProjects(form);
   draft.pinnedDelta=!!form.dataset.pinnedDelta;
   for(const key of ['name','days','frequency','time','templateId','deltaTemplateId','focus','rangeStart','rangeEnd']){
    if(key==='name'&&form.elements.name.value===form.dataset.autoName)continue;
    if(form.elements[key])draft.fields[key]=form.elements[key].value;
   }
   draft.recurring=!!form.elements.recurring?.checked;
  }
  sessionStorage.setItem(libraryKey(formDraftKey),JSON.stringify(draft));
 }catch{/* The current form remains usable if tab storage is unavailable. */}
}
function reopenCreationForm(){
 let draft;
 try{
  draft=JSON.parse(sessionStorage.getItem(libraryKey(formDraftKey)));
  sessionStorage.removeItem(libraryKey(formDraftKey));
 }catch{return;}
 if(!draft||draft.hash!==location.hash)return;
 if(draft.kind==='project-form'){
  const saved=draft.request&&projects().find(p=>p.requestId===draft.request);
  if(saved){viewProject(saved.id);return;}
  // Older tabs saved a blank project form even when the user never opened an editor.
  if(!draft.step&&!draft.name?.trim()&&!draft.pending&&!draft.spec?.feeds?.length&&!draft.spec?.sites?.length)return;
  projectEditor();
  const form=$('#project-form');
  projectUI.restoreCreationDraft(form,draft);localize(form);
  if(draft.request)form.dataset.request=draft.request;
 }else if(draft.kind==='briefing-form'){
  const saved=briefingTasks().find(t=>t.requestId===draft.request);
  if(saved){openBriefing(saved.id);return;}
  const available=new Set((db.documents||[]).filter(d=>!d.deletedAt).map(d=>d.id));
  if(!Array.isArray(draft.ids)||draft.ids.some(id=>!available.has(id)))return;
  if(!('projectIds' in draft))draft.projectIds=briefingProjectIds(draft.fields);
  if(draft.projectIds!==null&&(!Array.isArray(draft.projectIds)||draft.projectIds.some(id=>!projects().some(p=>p.id===id))))return;
  if(draft.fields.templateId&&!db.templates.some(t=>t.id===draft.fields.templateId))return;
  showBriefingForm(null,draft.ids,draft);
  const form=$('#briefing-form');
  // Older drafts included a zone. Keep the one detected on this device.
  for(const [key,value] of Object.entries(draft.fields))if(key!=='timeZone'&&form.elements[key])form.elements[key].value=value;
  if(form.elements.recurring)form.elements.recurring.checked=draft.recurring;
  form.dispatchEvent(new Event('change',{bubbles:true}));
  form.dataset.request=draft.request;
 }
}
window.addEventListener('pagehide',rememberCreationForm);

function reportSections(report){
 // Older editions used standalone bold lines for their masthead, sections and labels.
 const text=(report.text||'').trim().replace(/^\*\*([^\n]+?)\*\*[ \t]*$/gm,(line,title,offset)=>{
  if(/^[一二三四五六七八九十百]+、/.test(title))return '## '+title;
  if(/[:：]$/.test(title))return '### '+title;
  if(offset===0&&!/^#/m.test(report.text))return '# '+title;
  return line;
 });
 const sections=text.split(/^(?=#{1,2}[ \t]+)/m).filter(section=>section.trim());
 return sections.map(section=>{
  const numbers=new Set([...section.matchAll(/\[(\d+)\]/g)].map(m=>Number(m[1])));
  const sources=new Map();
  for(const c of report.citations||[])if(numbers.has(c.number)&&!sources.has(c.docId))sources.set(c.docId,c);
  const trail=citationsOn&&sources.size?`<details class="brief-sources"><summary><span>Sources</span> · ${sources.size}</summary>${[...sources.values()].map(c=>`<button class="text-btn" data-open="${e(c.docId)}" data-paragraph="${e(c.paragraphId)}"><span data-content>${e([...new Set([...(c.projects||[]),sourceLabel(c.sourceName,c.url)].filter(Boolean))].join(' · '))} — ${e(c.title)}</span></button>`).join('')}</details>`:'';
  return `<section class="brief-section">${markdown(section,report.citations,citationsOn,{briefing:true})}${trail}</section>`;
 }).join('');
}
let contentsListeners;
function mountBriefingContents(reading,position){
 contentsListeners?.abort();
 const edition=$('.report-layout'),rail=edition?.querySelector('.brief-toc');
 if(!reading)return;
 if(!rail){reading.scrollTop=position;return;}
 const headings=[...edition.querySelectorAll('.brief-heading')];
 // Some older editions begin at level three. Use the shallowest available levels.
 let entries=headings.filter(h=>Number(h.dataset.level)<=2);
 for(let level=3;entries.length<2&&level<=6;level++)entries=headings.filter(h=>Number(h.dataset.level)<=level);
 if(entries.length<2){reading.scrollTop=position;return;}
 const nav=rail.querySelector('nav'),toggle=rail.querySelector('button');
 const links=entries.map((heading,i)=>{
  heading.id='brief-heading-'+i;
  heading.tabIndex=-1;
  const copy=heading.cloneNode(true);
  copy.querySelectorAll('.evidence-mark').forEach(mark=>mark.replaceWith(mark.firstElementChild?.textContent||''));
  const link=document.createElement('a');
  link.href='#'+heading.id;link.textContent=copy.textContent.replace(/\[\d+\]/g,'').trim();
  link.onclick=event=>{
   event.preventDefault();
   toggle.setAttribute('aria-expanded','false');
   heading.focus({preventScroll:true});heading.scrollIntoView({block:'start'});
  };
  nav.append(link);
  return link;
 });
 rail.hidden=false;edition.classList.add('with-contents');
 reading.scrollTop=position;
 toggle.onclick=()=>toggle.setAttribute('aria-expanded',String(toggle.getAttribute('aria-expanded')!=='true'));
 let frame=0,active=-1;
 function sync(){
  frame=0;
  const edge=reading.getBoundingClientRect().top+(toggle.offsetHeight?toggle.offsetHeight+20:32);
  let index=0;
  for(let i=1;i<entries.length&&entries[i].getBoundingClientRect().top<=edge;i++)index=i;
  if(reading.scrollTop>0&&reading.clientHeight+reading.scrollTop>=reading.scrollHeight-2)index=entries.length-1;
  if(index===active)return;
  links[active]?.removeAttribute('aria-current');links[index].setAttribute('aria-current','location');active=index;
 }
 const schedule=()=>{if(!frame)frame=requestAnimationFrame(sync);};
 contentsListeners=new AbortController();
 const {signal}=contentsListeners;
 signal.addEventListener('abort',()=>cancelAnimationFrame(frame));
 reading.addEventListener('scroll',schedule,{passive:true,signal});window.addEventListener('resize',schedule,{signal});sync();
}
function storyCoverage(counts){
 if(!counts)return '';
 const {total,ready,pending,failed,matched}=counts;
 const labels=[`Stories in scope ${total}`,`Available ${ready}`,`Pending ${pending}`,`Failed ${failed}`];

 if(Number.isFinite(matched))labels.push('Matched focus '+matched);
 return labels.map((label,i)=>{
  if((i===2&&!pending)||(i===3&&!failed))return '';
  return `<span${i===3?' class="coverage-failed"':''}>${e(label)}</span>`;
 }).join('');
}
function briefingStages(job){
 if(!job.phase)return '';
 const task=db.briefingTasks?.find(t=>t.id===job.taskId);
 const stages=['fetch'];
 if(job.phase==='focus'||Number.isFinite(job.coverage?.matched)||task?.focus&&job.phase==='fetch')stages.push('focus');
 stages.push('review');
 if(job.phase==='compare'||job.reportKind==='delta')stages.push('compare');
 stages.push('write','verify');
 const labels={fetch:'Fetch full text',focus:'Filter by focus',review:'Review evidence',compare:'Compare history',write:'Write briefing',verify:'Verify citations'};

 const current=stages.indexOf(job.phase==='read'?'review':job.phase);
 return stages.map((key,i)=>`<span ${i===current?'aria-current="step"':i<current?'class="done"':''}>${labels[key]}</span>`).join('');
}
function briefingProgress(job){
 if(job.phase==='write'&&job.knowledge){
  const {cachedStories,indexedStories}=job.knowledge;
  return `Writing briefing · ${cachedStories} reused, ${indexedStories} newly indexed`;
 }
 if(job.phase==='verify'){
  let progress=uiMessage(job.progress||'Checking briefing citations');
  if(job.verification){
   const {done,total}=job.verification;
   progress=`Citation checks completed · ${done} / ${total}`;
  }
  if(!job.citationRetry)return progress;
  const {section,attempt,max}=job.citationRetry;
  const retry=section?`Retrying section ${section} automatically`:'Retrying automatically';
  return `${progress} · ${retry} (${attempt}/${max})`;
 }
 if(job.phase==='review'&&job.review){
  const {checked,total,current}=job.review;
  return `Evidence checked for ${checked} of ${total} stories · Checking ${current} now`;
 }
 if(!job.readingCount||job.phase!=='read')return uiMessage(job.progress,'Preparing briefing');
 const n=job.readingCount;
 return uiMessage(job.progress,'Preparing briefing')+` · Reviewing ${n} now`;
}
function briefingTimes(job,now=Date.now()){
 const start=job.reportTiming?.startedAt??Date.parse(job.createdAt);
 const end=job.reportTiming?.estimatedEnd;
 return {
  elapsed:projectUI.duration(Math.max(0,now-start)),
  remaining:end>now?projectUI.duration(end-now,true):end?'Recalculating…':'Estimating…'
 };
}
function refreshBriefingClock(){
 const clock=$('[data-brief-clock]');
 if(!clock)return;
 const job=db.jobs.find(j=>j.id===clock.dataset.briefClock&&j.status==='running');
 if(!job)return;
 const times=briefingTimes(job);
 const attempt=$('[data-brief-attempt-elapsed]');
 if(attempt)attempt.textContent=projectUI.duration(Date.now()-Date.parse(job.createdAt));
 for(const name of ['elapsed','remaining']){
  const field=clock.querySelector('[data-'+name+']');
  if(field.textContent!==times[name])field.textContent=times[name];
 }
}
function briefingTaskTime(task,report,job){
 const started=job?.createdAt||(report?report.startedAt:task.lastStartedAt);
 const ended=job?null:report?report.createdAt:task.lastFinishedAt;
 const zone=report?.timeZone||task.timeZone;
 const stamp=(label,time,tz=zone)=>time?`<span><span>${label}</span> <time datetime="${e(time)}">${e(briefingDate(time,tz))}</time></span>`:'';
 const parts=[stamp('Start time',started),stamp('Completed at',ended)];
 if(task.createdAt)parts.push(stamp('Created at',task.createdAt,task.timeZone));
 if(started&&(job||ended)){
  const ms=(job?Date.now():Date.parse(ended))-Date.parse(started);
  const value=ms>0&&ms<1000&&!job?'Under 1 second':projectUI.duration(ms);
  parts.push(`<span><span>Run duration</span> <span ${job?'data-brief-attempt-elapsed':''}>${e(Number.isFinite(ms)&&ms>=0?value:'Not recorded')}</span></span>`);
 }
 if(task.legacy&&task.nextRunAt)parts.push(stamp('Next run',task.nextRunAt,task.timeZone));
 return parts.join('');
}
function briefingAvailability(counts){
 if(!counts?.total)return '';
 const {total,ready,pending,failed}=counts;
 const all=ready===total&&!failed&&!pending;
 const label=all?`All ${total} available`:
  `${ready}/${total} available`;
 const issue=failed?`${failed} failed`:
  pending?`${pending} pending`:'';
 return `<span class="brief-availability" data-content data-tone="${all?'ready':failed?'failed':'pending'}">${e(label)}${issue?' · '+e(issue):''}</span>`;
}
function briefingVersionMenu(task,editions,report,pending,missing){
 const status=missing?'Edition unavailable':pending;
 if(!editions.length)return status?`<strong>${status}</strong>`:'';

 const numbers=new Map(editions.map((r,i)=>[r.id,editionNumber(editions,r,i)]));
 const name=r=>{
  const source=!r.kind&&numbers.get(r.reusedEditionId);
  if(source)return 'Reused #'+source;
  const template=r.templateName||'';
  return db.templates.some(t=>t.id===r.templateId&&!t.builtIn)?template:translateUI(template);
 };
 const number=numbers.get(report?.id);
 const current=report?['Edition '+number,name(report)].filter(Boolean).join(' · '):status;
 function option(id,title,time,timeZone){
  const selected=id===(report?.id||'');
  return `<button type="button" id="brief-choice-${e(id||'pending')}" data-briefing-open="${e(task.id)}" data-edition="${e(id)}" ${selected?'aria-current="true"':''}>
   <span>${selected?ic('check'):''}</span>${title}${time?`<time datetime="${e(time)}">${e(fmt(time,true,timeZone||task.timeZone))}</time>`:''}</button>`;
 }
 const blocked=task.status==='paused'?'Resume or stop this briefing first.':pending||task.status==='running'?'This briefing is being generated. Try again when it is ready.':'';
 const rows=editions.map(r=>{
  const n=numbers.get(r.id),label=`Delete edition ${n}`;
  return `<div class="brief-version-row">
   ${option(r.id,`<span data-content><b>#${n}</b> ${e(name(r))}</span>`,r.createdAt,r.timeZone)}
   <button type="button" id="brief-remove-${e(r.id)}" data-delete-edition="${e(r.id)}" aria-label="${e(label)}" title="${e(blocked||label)}" ${blocked?'disabled':''}>${ic('trash')}</button>
  </div>`;
 });
 return `<details class="brief-version" id="brief-edition">
  <summary id="brief-version-trigger"><span class="sr-only">Choose edition</span><span data-content>${e(current)}</span>${ic('caret-down')}</summary>
  <div class="brief-version-menu">
   ${pending?option('',`<span>${pending}</span>`):''}${rows.join('')}
  </div>
 </details>`;
}
function briefingToolbar(task,view,job,pending,missing){
 const {editions,report}=view;
 const picker=briefingVersionMenu(task,editions,report,pending,missing);
 // The live run has its own progress panel. Never put its counts on a historical edition.
 const lastView=(task.lastKind||'full')===view.kind;
 const counts=report?report.storyCoverage:!job&&!missing&&lastView?task.lastCoverage:null;
 const timing=missing||!report&&!lastView&&!pending?'':briefingTaskTime(task,report,report?null:job);
 const coverage=storyCoverage(counts);
 const panel='brief-stats-'+e(report?.id||job?.id||task.id);
 const stamp=report?.createdAt;
 const displayTime=stamp&&fmt(stamp,true,report.timeZone||task.timeZone);
 const generated=stamp?`<time data-content datetime="${e(stamp)}">${e('Generated '+displayTime)}</time>`:'';
 const next=task.legacy&&!report&&!pending&&!missing&&task.nextRunAt?`<span><span>Next run</span> ${e(briefingDate(task.nextRunAt,task.timeZone))}</span>`:'';
 const tabs=!task.legacy&&(briefUI.trackingState(task)!=='off'||view.days.length)?
  `<div class="brief-tabs" role="group" aria-label="Briefing type"><button id="brief-full" data-brief-kind="full" aria-pressed="${view.kind==='full'}">Full briefing</button><button id="brief-delta" data-brief-kind="delta" aria-pressed="${view.kind==='delta'}">Updates</button></div>`:'';
 if(!tabs&&!picker&&!next&&!timing&&!coverage)return '';
 return `<div class="report-toolbar">
   ${tabs}${view.kind==='delta'?briefUI.dayPicker(view):''}${picker}${generated}${next}
   ${timing||coverage?`<button type="button" id="brief-details-trigger" data-outcome aria-expanded="false" aria-controls="${panel}">
    ${briefingAvailability(counts)}<span>Generation details</span>${ic('caret-down')}</button>`:''}
  </div>
  <div class="brief-generation-details" id="${panel}" hidden>
   <div class="brief-times">${timing}</div>
   ${coverage?`<div class="brief-coverage" data-content>${coverage}</div>`:''}
  </div>`;
}
function briefingError(task,canRetry){
 const message=task.error==='The operation was aborted due to timeout'?'The model timed out while generating this briefing.':uiMessage(task.error);
 const day=task.pendingRun?.kind==='delta'?task.pendingRun.date:'';
 const subject=day?`<strong><span>Updates</span> ${e(day)}</strong> · `:'';
 return `<div class="notice briefing-error" role="alert">${ic('info')}<span>${subject}<span>${e(message)}</span></span>${canRetry?'<button type="button" class="btn secondary" data-action="retry-briefing">Retry</button>':''}</div>`;
}
function briefingActions(task,job,report){
 const paused=task.status==='paused';
 if(!job&&!paused){
  if(activeKind==='delta'&&!report)return '';
  return `<button class="btn primary" data-action="run-briefing" ${task.status==='running'?'disabled':''}>${task.status==='stopped'||report?'Regenerate':'Generate now'}</button>`;
 }
 const jobId=e(job?.id||task.pauseInfo?.jobId);
 return `<div class="brief-run-controls">
 ${task.legacy?'':`<button class="btn primary" data-action="control-briefing" data-command="${paused?'resume':'pause'}" data-run="${jobId}"><span class="brief-${paused?'play':'pause'}" aria-hidden="true"></span><span>${paused?'Resume':'Pause'}</span></button>`}
 <button class="btn secondary danger" data-action="control-briefing" data-command="stop" data-run="${jobId}"><span class="brief-stop" aria-hidden="true"></span><span>Stop</span></button></div>`;
}
function deleteBriefingButton(task){
 return `<button type="button" class="icon-btn brief-delete" data-delete-briefing="${e(task.id)}" title="Delete briefing task" aria-label="Delete briefing task ${e(task.name)}">${ic('trash')}</button>`;
}
const dismissedStops=new Map();
function stoppedNotice(task){
 if(task.status!=='stopped')return '';
 const run=task.lastStartedAt||task.lastFinishedAt||task.createdAt||'stopped';
 const key='newstrack-dismissed-stop:'+task.id;
 if(dismissedStops.get(key)===run)return '';
 try{if(localStorage.getItem(key)===run)return '';}catch{}
 return `<div class="notice brief-stopped" role="status"><span>Generation stopped for this run.</span>${iconButton('x','Dismiss stopped notification',`data-action="dismiss-stop" data-storage="${e(key)}" data-attempt="${e(run)}"`)}</div>`;
}
let oldestBriefingFirst=false;
function briefingMonth(day){
 // The day is already in the display time zone. Don't shift it again when formatting the month.
 const year=day.slice(0,4)===today().slice(0,4)?undefined:'numeric';
 return new Intl.DateTimeFormat('en',{timeZone:'UTC',month:'short',year}).format(new Date(day));
}
function briefingListRow({task,last,stamp},time,expanded){
 const template=db.templates.find(t=>t.id===(last?.templateId||task.templateId));
 const kind=translateUI(last?.templateName)||(template?templateTitle(template):'');
 const status=task.projectDeleted?'Linked project deleted':
  ({running:'Generating',paused:'Paused',stopped:'Stopped',failed:'Generation failed',interrupted:'Interrupted'})[task.status]||
  (task.error?'Generation failed':task.legacy?'Archived briefings':briefUI.trackingState(task)!=='off'||last?briefUI.trackingLabel(task):'Ready to generate');
 const id=e(task.id);
 const label=stamp===last?.createdAt?'Completed at':stamp===task.lastStartedAt?'Start time':'Created at';
 return `<li>
  <button type="button" data-briefing-open="${id}">
   <span class="brief-list-title" data-content><strong id="brief-name-${id}">${e(task.name)}</strong>
    ${task.focus?`<small>${e(task.focus)}</small>`:''}</span>
   <span class="brief-list-meta">
    ${status?`<span class="brief-list-status" data-state="${e(task.status)}" data-tracking="${e(briefUI.trackingState(task))}">${status}</span>`:''}
    ${kind?`<span class="brief-list-kind" ${template?.builtIn?'':'data-content'}>${e(kind)}</span>`:''}
    ${stamp?`<time title="${label}" datetime="${e(stamp)}">${time}</time>`:''}
   </span>
  </button>
  <details class="brief-list-more" name="brief-list-menu" data-task="${id}" ${expanded?'open':''}>
   <summary aria-label="More actions" aria-describedby="brief-name-${id}" title="More actions">${ic('dots-three')}</summary>
   <div><button type="button" data-action="rename-briefing" data-task="${id}">${ic('pencil-simple')}Rename</button>
   <button type="button" data-delete-briefing="${id}">${ic('trash')}Delete briefing task</button></div>
  </details>
 </li>`;
}
function briefingList(tasks){
 const timeZone=db.preferences.timeZone;
 const clock=new Intl.DateTimeFormat('en-GB',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 // Reports arrive newest first, just as in selectedReport(). Each task gets one row.
 const latest=new Map();
 for(const report of db.reports){
  const id=editionTaskId(report);
  if(!latest.has(id))latest.set(id,report);
 }
 const rows=tasks.map(task=>{
  const last=latest.get(task.id);
  const stamp=[last?.createdAt,task.lastStartedAt,task.createdAt].filter(value=>Number.isFinite(Date.parse(value))).sort((a,b)=>Date.parse(b)-Date.parse(a))[0];
  return {task,last,stamp};
 });
 rows.sort((a,b)=>!a.stamp||!b.stamp?Number(!!b.stamp)-Number(!!a.stamp):
  (Date.parse(b.stamp)-Date.parse(a.stamp))*(oldestBriefingFirst?-1:1));
 const groups=new Map(),openTask=$('.brief-list-more[open]')?.dataset.task;
 for(const row of rows){
  const {year,month,day,hour,minute}=row.stamp?Object.fromEntries(clock.formatToParts(new Date(row.stamp)).map(p=>[p.type,p.value])):{};
  const date=row.stamp?`${year}-${month}-${day}`:'';
  if(!groups.has(date))groups.set(date,[]);
  groups.get(date).push(briefingListRow(row,`${hour}:${minute}`,openTask===row.task.id));
 }
 const sections=[...groups].map(([date,items])=>`<section class="brief-list-day">
   <h2>${date?`<time datetime="${date}"><span>${date.slice(-2)}</span><small data-brief-month="${date}">${briefingMonth(date)}</small></time>`:'Not recorded'}</h2>
   <ul class="brief-task-list">${items.join('')}</ul>
  </section>`).join('');
 const sort=rows.length>1?`<button type="button" class="brief-list-sort" data-action="sort-briefings">${oldestBriefingFirst?'Oldest first':'Newest first'}${ic(oldestBriefingFirst?'arrow-up':'arrow-down')}</button>`:'';
 return `<h1 class="sr-only">Briefing tasks</h1>
  <div class="actions end brief-list-actions">${sort}<div class="actions brief-list-tools"><button class="btn small secondary" data-action="manage-templates">Manage templates</button><button class="btn small primary" data-action="new-briefing">${ic('plus')}New briefing</button></div></div>
  ${sections||empty('article','No briefing tasks yet','')}`;
}
function trackingActions(task,blocked){
 if(task.legacy||task.projectDeleted)return '';
 const state=briefUI.trackingState(task);
 const disabled=blocked?'disabled':'';
 const button=(command,label)=>`<button type="button" class="text-btn" data-tracking-command="${command}" ${disabled}>${label}</button>`;
 if(state==='off'||state==='ended')return `<button type="button" class="text-btn brief-start" data-action="start-tracking" ${disabled}>Start tracking</button>`;
 const retry=task.error&&task.retryAt;
 const at=retry?task.retryAt:task.nextRunAt;
 const next=at&&state==='active'?`<span><span>${retry?'Next retry':'Next run'}</span> <time datetime="${e(at)}">${e(briefingDate(at,task.timeZone))}</time></span>`:'';
 return `<div class="brief-tracking-actions">${next}${state==='active'?button('pause','Pause tracking'):button('resume','Resume tracking')}${button('end','End tracking')}</div>`;
}
function editionCoverage(report){
 const model=report.modelName?`<p><span>Model</span> · <span data-content>${e(report.modelName)}</span></p>`:'';
 const focus=report.focus?`<p><span>Focus</span> · <span data-content>${e(report.focus)}</span></p>`:'';
 return `<details class="coverage"><summary>Scope and prompt</summary><p data-content>${e(report.coverage||'')}</p>${focus}${model}<p data-content>${e(report.prompt||'')}</p></details>`;
}
function reportPage(){
 const tasks=briefingTasks(),task=tasks.find(t=>t.id===activeBriefing);
 if(!task)return briefingList(tasks);
 const editions=taskEditions(task.id),view=briefingView(task),{report}=view,template=task.projectDeleted?null:db.templates.find(t=>t.id===task.templateId);
 const job=briefingJob(task),working=job||task.status==='running'||task.status==='paused';
 const pending=view.pending?(task.status==='paused'?'Paused':'Generating'):'';
 const tracking=briefUI.trackingState(task);
 const settings=task.legacy?'Generation settings':tracking==='off'?'Task settings':'Tracking settings';
 const missing=activeEdition&&!report;
 // A cached historical edition may be an exact copy. Keep the original accessible.
 const original=!report?.kind&&report?.reusedEditionId&&editions.find(r=>r.id===report.reusedEditionId&&r.text===report.text);
 const kind=task.projectDeleted?'Linked project deleted':task.legacy?'Archived briefings':tracking==='active'?'':briefUI.trackingLabel(task);
 const emptyReport=report?.emptyReason;
 const emptyDelta=activeKind==='delta'&&!report&&!pending&&!task.error&&!missing;
 const emptyLabel=report?.language==='English'&&report.text?report.text:emptyReport==='no_match'?'No new stories matched the focus that day':'No relevant stories were collected that day';
 const times=job&&briefingTimes(job);
 return `<section class="brief-reading" tabindex="0" aria-label="Briefing content" data-edition="${e(task.id)}:${activeKind}:${e(report?.id||'')}">
 <div class="brief-detail-controls"><div class="brief-task-head"><div class="brief-title-row">${iconButton('caret-left','Back to briefings','data-action="all-briefings"')}<h1><button type="button" class="brief-rename" data-action="rename-briefing" title="Rename briefing"><span data-content>${e(task.name)}</span>${ic('pencil-simple')}</button>${deleteBriefingButton(task)}</h1>${kind?`<small class="brief-kind" data-state="${tracking}">${kind}</small>`:''}</div><div class="actions brief-edition-actions">
 ${!original&&report?.documentIds?.length?queryBar('report','Ask about this brief',report.id):''}
 ${report&&!emptyReport&&!original?'<label class="switch-label"><input type="checkbox" id="citations-toggle" '+(citationsOn?'checked':'')+'><span class="switch-track"></span>Show citations</label>':''}
 ${template&&(!task.legacy||(!task.projectId&&template.schedule?.enabled))?`<button class="btn secondary" data-action="briefing-schedule" ${working?'disabled':''}>${ic('gear-six')}${settings}</button>`:''}
 ${template||job?briefingActions(task,job,report):''}</div></div>
 ${!task.legacy&&!task.projectDeleted?`<div class="brief-scope"><span data-content>${e(task.focus||'')}</span>${trackingActions(task,working)}</div>`:''}
 ${briefingToolbar(task,view,job,pending,missing)}
 </div>
 ${job?`<div class="job-panel"><div class="brief-stages" data-content>${briefingStages(job)}</div><div class="brief-coverage" data-content>${storyCoverage(job.coverage)}</div><div class="brief-progress-line"><span role="status" data-job-id="${e(job.id)}">${e(briefingProgress(job))}</span><span class="task-timing" data-brief-clock="${e(job.id)}" role="timer" aria-live="off"><span><span>Elapsed</span> <span data-elapsed>${e(times.elapsed)}</span></span><span><span>Est. remaining</span> <span data-remaining>${e(times.remaining)}</span></span></span></div></div>`:task.error?briefingError(task,!!template):''}
 ${!job&&task.status==='paused'?`<div class="notice" role="status"><strong>Paused</strong><span data-content>${e(uiMessage(task.pauseInfo?.progress||''))}</span><span>Your saved progress will be used when you resume.</span></div>`:''}
 ${job?'':stoppedNotice(task)}
 ${!job&&task.error&&report&&task.lastCoverage?`<div class="brief-coverage" data-content>${storyCoverage(task.lastCoverage)}</div>`:''}
 ${missing?warning('This edition is unavailable. Choose another edition.'):
  emptyDelta?empty('calendar-blank','No updates yet',tracking==='active'?'After the first scheduled run, you can browse updates by date.':''):
  emptyReport?`<section class="brief-day-empty"><time data-content>${e(report.date)}</time><h2>${e(emptyLabel)}</h2>${editionCoverage(report)}</section>`:original?
  `<div class="notice" role="status"><span>The sources were unchanged. No separate text was written for this edition.</span>
   <button type="button" class="text-btn" data-briefing-open="${e(task.id)}" data-edition="${e(original.id)}"><span>View original</span> #${editionNumber(editions,original)}</button></div>`:
 report?`<div class="report-layout"><aside class="brief-toc" hidden><div class="brief-toc-inner"><h2>Contents</h2><button type="button" aria-expanded="false" aria-controls="brief-section-links"><span>Contents</span>${ic('caret-down')}</button><nav id="brief-section-links" aria-label="Contents" data-content></nav></div></aside><article class="report-paper report-edition"><div class="edition-banner"><h2 class="report-title heading-3" data-content>${e(task.name)}</h2><div class="report-meta caption-5"><span>${storyCount(report.documentCount||0,activeKind==='delta'?'new':'')}</span><span>${report.sourceCount||0} ${report.sourceCount===1?'source':'sources'}</span></div></div><div class="report-content prose" data-content>${reportSections(report)}</div>${briefUI.historicalComparisons(report,editions)}<footer class="report-footer"><button class="text-btn" data-action="export-report">${ic('download-simple')}Export brief</button></footer>${editionCoverage(report)}</article></div>`:pending||task.error?'':empty('clock','Ready to generate','')}</section>`;
}
function scopeFilters(){return {timeZone:db.preferences.timeZone,...(readFilter==='saved'?{saved:true}:{}),...(readFilter==='unread'?{unread:true}:readFilter==='read'?{read:true}:{}),...(subscriptionFilter?{subscriptionId:subscriptionFilter}:inboxGroup.length?{subscriptionIds:inboxGroup}:{}),...(smartLabel?{smartLabel}:{}),...(publisherFilter?{publisher:publisherFilter}:{}),...(from?{from}:{}),...(to?{to}:{})};}
function inboxList(){return docs().filter(d=>(readFilter!=='saved'||d.saved)&&(readFilter!=='unread'||!d.read)&&(readFilter!=='read'||d.read)&&(!publisherFilter||d.sourceName===publisherFilter)&&inInboxProjects(d)&&(!smartLabel||(subscriptionFilter?[d.smartMatches?.[subscriptionFilter]]:inboxGroup.length?inboxGroup.map(id=>d.smartMatches?.[id]):Object.values(d.smartMatches||{})).some(m=>m?.labels?.includes(smartLabel)))&&(!from||docDay(d)>=from)&&(!to||docDay(d)<=to)).sort((a,b)=>(b.publishedAt||b.collectedAt).localeCompare(a.publishedAt||a.collectedAt));}
function inboxPage(){
 const advanced=[from,to,publisherFilter,smartLabel].filter(Boolean).length;
 const list=inboxList();
 return `<h1 class="sr-only">News inbox</h1><div class="inbox-controls">
  <div class="inbox-toolbar">${inboxProjectSelect()}<div class="segmented">${[['all','All'],['unread','Unread'],['read','Read'],['saved','Saved']].map(([id,label])=>`<button data-read-filter="${id}" aria-pressed="${readFilter===id}" class="${readFilter===id?'active':''}">${label}</button>`).join('')}</div><div class="search-field">${ic('magnifying-glass')}<input type="search" id="inbox-search" placeholder="Search titles and full text" value="${e(q)}" aria-label="Search news"></div>${iconButton('funnel','More filters',`data-action="toggle-filters" aria-controls="more-filters" aria-expanded="${filtersOpen}"`)}${advanced?`<span class="filter-count">${advanced}</span>`:''}</div>
  <div id="more-filters" class="inbox-more" ${filtersOpen?'':'hidden'}><div class="date-range"><input type="date" id="inbox-from" value="${e(from)}" aria-label="Start date"><span>to</span><input type="date" id="inbox-to" value="${e(to)}" aria-label="End date"></div>${smartInboxFilters(db,{subscription:subscriptionFilter,label:smartLabel,publisher:publisherFilter})}</div>
  <div class="inbox-task-status" role="status" data-task-status="inbox" data-task-project="${e(subscriptionFilter)}">${projectUI.taskStatus(db,subscriptionFilter)}</div>
  <div id="inbox-overview">${inboxOverview(list)}</div>
 </div><div id="inbox-results">${inboxContent(list)}</div>`;
}
const summaryLabels={running:'Generating summary',queued:'Summary queued',ready:'Summary ready',failed:'Summary failed',missing:'No summary',snippet:'Feed summary ready'};
function articleTime(label,value){
 const time=value&&Number.isFinite(Date.parse(value))
  ?`<time datetime="${e(value)}">${e(fmt(value,true))}</time>`:'<span>Not provided</span>';
 return `<span class="story-time"><span>${label}</span> ${time}</span>`;
}
function inboxSummary(d,highlight=e){
 return d.summaryPreview?.trim()?`<p class="news-excerpt body-6" data-content>${highlight(d.summaryPreview)}</p>`:'';
}
function articleStatusLine(d){
 if(!d)return '';
 const status=projectUI.articleStatus(d);
 const label={ready:'Full text available',pending:'Full text pending',feed:'Feed only',failed:'Full text unavailable'}[status];
 const state=d.summaryState||'missing';
 return `${articleTime('Published',d.publishedAt)}${articleTime('Collected',d.collectedAt)}
  <span class="story-states"><span class="story-text-state ${status==='failed'?'text-failure':''}">${label}</span>
  <span class="story-text-state" data-summary-for="${e(d.id)}" data-state="${e(state)}">${summaryLabels[state]}</span></span>
  ${status==='failed'?`<button class="text-btn" data-exclude-failed="${e(d.id)}">Remove from inbox</button>`:''}`;
}
function inboxHighlighter(query,terms=[]){
 const words=new Set([...query.toLowerCase().split(/\s+/u).filter(Boolean),...terms]);
 const escaped=[...words].sort((a,b)=>b.length-a.length).map(word=>inboxPattern(word));
 // Look ahead so consecutive Chinese bigrams can overlap and become a single mark.
 const pattern=escaped.length?new RegExp('(?=('+escaped.join('|')+'))','giu'):null;
 return (text,limit=Infinity)=>{
  let start=0,end=Math.min(limit,text.length);
  const spans=[];
  for(const match of pattern?text.matchAll(pattern):[]){
   const at=match.index;
   if(!spans.length&&text.length>limit){
    start=Math.min(text.length-limit,Math.max(0,at-90));
    end=start+limit;
   }
   if(at>=end)break;
   const last=spans.at(-1),stop=Math.min(end,at+match[1].length);
   if(last&&at<last.end)last.end=Math.max(last.end,stop);
   else spans.push({start:at,end:stop});
  }
  let html=start?'…':'',cursor=start;
  for(const span of spans){
   html+=e(text.slice(cursor,span.start))+'<mark>'+e(text.slice(span.start,span.end))+'</mark>';
   cursor=span.end;
  }
  return html+e(text.slice(cursor,end))+(end<text.length?'…':'');
 };
}
let inboxSearchTerms=[];
// Search hits address paragraphs in either a feed item or its downloaded copy.
// Keep actions, counts and ordering tied to the visible inbox story.
function inboxMatches(list){
 if(!q)return null;
 const owners=new Map();
 for(const d of list){
  owners.set(d.id,d.id);
  if(d.fullTextId)owners.set(d.fullTextId,d.id);
 }
 const matches=new Map();
 for(const hit of searchResults||[]){
  const id=owners.get(hit.docId);
  if(!id)continue;
  if(!matches.has(id))matches.set(id,[]);
  matches.get(id).push(hit);
 }
 return matches;
}
function coverageStories(list,matches=inboxMatches(list)){
 return matches?list.filter(d=>matches.has(d.id)):list;
}
function matchTarget(hit){
 if(hit.titleOnly)return `data-open="${e(hit.docId)}"`;
 return `data-open="${e(hit.docId)}" data-paragraph="${e(hit.paragraphId)}"`;
}
function searchMatches([first,...more],highlight){
 const paragraph=r=>`<div class="search-paragraph"><button class="text-btn" ${matchTarget(r)}>${ic('text-align-left')}${r.page?'Page '+e(r.page)+' · ':''}Paragraph ${e(r.paragraphId)} ${ic('arrow-up-right')}</button> <p class="body-6 muted" data-content>${highlight(r.text,400)}</p></div>`;
 return `<div class="search-matches">${paragraph(first)}${more.length?`<details data-matches-for="${e(first.docId)}"><summary><span>More matching passages</span> · ${more.length}</summary>${more.map(paragraph).join('')}</details>`:''}</div>`;
}
function inboxContent(list=inboxList()){
 if(q&&searchResults===null)return '<div class="job-panel"><div class="skeleton-line"></div><p class="caption-5">Searching local sources…</p></div>';
 const matches=inboxMatches(list),highlight=q?inboxHighlighter(q,inboxSearchTerms):e;
 list=coverageStories(list,matches);
 if(q&&!list.length)return empty('magnifying-glass','No matching stories','Try different keywords or broaden your filters.');
 if(!list.length && readFilter==='saved')return empty('bookmark-simple','No saved stories match these filters','',`<button class="btn secondary" data-read-filter="all">View all stories</button>`);
 if(!list.length)return empty('tray','Your inbox starts here.','Stories matching your projects appear here.','<button class="btn secondary" data-go="sources">New project</button>');
 const days=new Map(),currentDay=today();
 const labels={title:'Headline matches',body:'Full-text matches',related:'Other matches'};
 for(const d of list){
  const day=docDay(d),type=matches?.get(d.id)[0].matchType,key=type?type+':'+day:day;
  if(!days.has(key))days.set(key,{day,type,stories:[]});
  days.get(key).stories.push(d);
 }
 // The inbox is already newest first. Preserve its date groups within each tier.
 const groups=[...days.values()];
 if(matches)groups.sort((a,b)=>(matchPriority[b.type]||0)-(matchPriority[a.type]||0));
 return groups.map(({day,type,stories})=>
  `<div class="day-divider caption-4">${type?`<span>${labels[type]}</span> · `:''}${day===currentDay?'Today · ':''}${e(day)} <span class="day-count muted">${storyCount(stories.length)}</span></div>`+
  stories.map(d=>inboxRow(d,matches?.get(d.id),highlight)).join('')
 ).join('');
}
function inboxRow(d,hits,highlight=e){
 const target=hits?matchTarget(hits[0]):`data-open="${e(d.id)}"`;
 // A title-only match can be in the downloaded version's updated headline.
 const title=hits?.[0].title||d.title;
 return `<article class="news-row ${hits?'search-hit ':''}${d.read?'is-read':''}"><label class="select-news"><input type="checkbox" data-select-doc="${e(d.id)}" ${selected.has(d.id)?'checked':''} aria-label="Select ${e(title)}"></label>
   <div class="news-row-content"><div class="news-story-body">
    <div class="news-meta caption-5"><span class="unread-dot ${d.read?'read':''}"></span><span><span data-content>${e(sourceLabel(d.sourceName,d.url))}</span></span>${d.isDemo?'<span class="tag demo">Demo content</span>':''}${articleStatusLine(d)}</div>
    <button class="story-title title-3" data-content ${target}><span data-content>${highlight(title)}</span></button>
    ${smartBadges(d,projects())}${inboxSummary(d,highlight)}
    ${hits&&!hits[0].titleOnly?searchMatches(hits,highlight):''}
   </div>
   ${['rss','web'].includes(d.kind)&&(!d.thumbnail||d.thumbnail.available||Date.now()-Date.parse(d.thumbnail.checkedAt)>900000)?`<button class="news-thumbnail" ${target} aria-label="Read story"><img src="/api/thumbnail?id=${encodeURIComponent(d.id)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></button>`:''}
   <div class="row-footer"><div class="actions">${iconButton(d.saved?'bookmark-simple-fill':'bookmark-simple',d.saved?'Unsave story':'Save story',`data-save="${e(d.id)}" aria-pressed="${!!d.saved}"`)}${iconButton('trash','Delete story',`data-delete-doc="${e(d.id)}"`)}</div></div></div></article>`;
}
function modelRow({name,model,baseURL,badge,actions}){
 return `<article class="model-card">
  <header><div class="source-symbol">${ic('cpu')}</div><span class="tag slot-status" data-content data-slot-status="${name}">${badge}</span></header>
  <h3 class="title-2"><span data-content>${e(name)}</span></h3>
  <p class="body-6"><span data-content>${e(model)}</span></p>
  <p class="caption-5 muted model-url"><span data-content>${e(baseURL)}</span></p>
  <div class="model-card-footer"><span class="muted caption-5">${name==='LLM'?'Briefings, summaries and chat':'Project story screening'}</span>${actions}</div></article>`;
}
function settingsPage(){
 const storage=new URLSearchParams(location.hash.slice(1)).get('view')==='storage';
 const header=`<h1 class="sr-only">Settings</h1><nav class="settings-tabs" aria-label="Settings">
  <button data-go="settings" aria-current="${storage?'false':'page'}">${ic('cpu')}<span>Model management</span></button>
  <button data-go="storage" aria-current="${storage?'page':'false'}">${ic('hard-drive')}<span>Data storage</span></button>
 </nav>`;
 if(storage)return header+storageRow(db.storage,ic);
 const llm=db.profiles.find(p=>p.id===profileID()),jev=db.smartSettings?.jev||{};
 const rows=[
  modelRow({name:'LLM',model:llm?.model||'—',baseURL:llm?.baseURL||'',badge:llm?'Configured':'Not configured',
   actions:iconButton('pencil-simple','Edit LLM connection','data-action="edit-llm"')}),
  modelRow({name:'JEV',model:jev.model||'—',baseURL:jev.baseURL||'',badge:db.jevStatus&&db.jevStatus.state!=='unconfigured'?'Configured':'Not configured',
   actions:iconButton('pencil-simple','Edit JEV connection','data-action="edit-jev"')})
 ];
 return header+`<div class="model-grid">${rows.join('')}</div>${warning('Connections and optional keys are stored locally for scheduled editions. Source passages are sent only to your configured endpoint.')}`;
}
function openConnection(role){
 openModelEditor(role,db,{openModal,api,saved:async()=>{
  await load();probe.checked=0;render();void checkModelConnection();toast('Model connection saved');
 }});
}
function openJevEditor(){openConnection('jev');}
function openModal(kind,body,title){modalKind=kind;$('#modal').innerHTML=`<header class="dialog-header"><h2 class="heading-6">${title}</h2><button class="icon-btn" data-action="close-modal" aria-label="Close dialog">${ic('x')}</button></header><div class="modal-body">${body}</div>`;if(!$('#modal').open)$('#modal').showModal();}
function openFileImport(){
 openModal('file',`<form id="file-import"><label class="upload-box">${ic('upload-simple')}<strong>Choose a source file</strong><small>TXT, MD, CSV, JSON or searchable PDF · Up to 8 MB</small><input type="file" name="file" accept=".txt,.md,.csv,.json,.pdf" required></label><label class="field">Title (optional)<input name="title"></label><label class="field">Publication date (optional)<input type="date" name="publishedAt"></label><p class="form-error" role="alert"></p><footer class="dialog-footer"><button class="btn primary" type="submit">Import file</button></footer></form>`,'Import file');
}
function scheduleModal(){
 const t=db.templates.find(t=>t.id===reportTemplate)||db.templates[0],schedule=t.schedule;
 openModal('schedule',`<form id="schedule-form" data-id="${e(t.id)}"><h3 class="title-3" ${t.builtIn?'':'data-content'}>${e(templateTitle(t))}</h3>
 <label class="check-label"><input type="checkbox" name="enabled" ${schedule.enabled?'checked':''}>Generate daily</label>
 <label class="field">Start time<input type="time" name="time" required value="${e(schedule.time)}"></label>
 ${systemTimeZoneField()}
 <p class="form-error" role="alert"></p><footer class="dialog-footer"><button class="btn secondary" type="button" data-action="close-modal">Cancel</button><button class="btn primary" type="submit">Save</button></footer></form>`,'Briefing schedule');
}
let managedKind='full';
function templateManager(kind=managedKind){
 managedKind=kind;
 const rows=briefUI.orderedTemplates(db.templates,kind).map(t=>{

  const sections=t.sectionsEnglish||t.sections;
  return `<li><details>
   <summary><strong data-content>${e(templateTitle(t))}</strong>${ic('caret-down')}
    <span data-content>${e(t.questionEnglish||t.question||'')}</span></summary>
   ${sections?.length?`<ol data-content>${sections.map(text=>`<li>${e(text)}</li>`).join('')}</ol>`:''}
   <p data-content>${e(t.prompt)}</p>
  </details><div class="actions">
   ${t.builtIn?`<button type="button" class="text-btn" data-template-copy="${e(t.id)}">Make a copy</button>`:
   iconButton('pencil-simple','Edit brief template',`data-template-edit="${e(t.id)}"`)+iconButton('trash','Delete template',`data-template-delete="${e(t.id)}"`)}
  </div></li>`;
 }).join('');
 openModal('templates',`<div class="brief-template-library">
  <div class="brief-tabs" role="group" aria-label="Template type">
   <button type="button" data-template-kind="full" aria-pressed="${kind==='full'}">Full briefing template</button>
   <button type="button" data-template-kind="delta" aria-pressed="${kind==='delta'}">Incremental briefing template</button>
  </div><ul>${rows}</ul></div>
  <footer class="dialog-footer"><button class="btn primary" data-action="new-template">${ic('plus')}New template</button></footer>`,'Manage templates');
}
function templateModal({id=reportTemplate,fresh=false,copy=false,fromManager=false}={}){
 const t=fresh?{}:db.templates.find(t=>t.id===id)||{};
 copy=copy||!!t.builtIn;
 const kind=fresh?managedKind:briefUI.kindOf(t);

 const name=copy?(templateTitle(t)+' copy').slice(0,100):t.name||'';
 const question=t.questionEnglish||t.question||'';
 const back=fromManager?'manage-templates':'close-modal';
 openModal('template',`<form id="template-form" class="brief-form" data-id="${copy?'':e(t.id||'')}" data-base="${copy?e(t.id):''}" data-manager="${fromManager}">
 <div class="brief-form-pair">
  <label class="field">Template name<input name="name" required maxlength="100" value="${e(name)}"></label>
  <label class="field">Template type<select name="kind">
   <option value="full" ${kind==='full'?'selected':''}>Full briefing</option>
   <option value="delta" ${kind==='delta'?'selected':''}>Updates</option>
  </select></label>
 </div>
 <label class="field">Purpose<textarea name="question" rows="2" maxlength="500" required>${e(question)}</textarea></label>
 <label class="field">Your summary prompt<textarea name="prompt" rows="9" maxlength="12000" required>${e(t.prompt||'')}</textarea></label>
 ${formFooter('Save template',back)}</form>`,fresh||copy?'Create a brief template':'Edit brief template');
}
function confirmTemplateDelete(id){
 const t=db.templates.find(t=>t.id===id);if(!t||t.builtIn)return;
 openModal('template-delete',`<form id="template-delete-form" class="brief-form" data-id="${e(id)}">
 <strong data-content>${e(t.name)}</strong><p>Tasks using this template will switch to the default of the same type. Existing briefings will be kept.</p>
 ${formFooter('Delete template','manage-templates')}</form>`,'Delete template');
}
function originalContent(d){
 const layout=d.presentation||{},images=layout.images||[],live=layout.liveblog;
 const entryHeaders=new Map((live?.entries||[]).map(entry=>[entry.paragraphId,entry]));
 const figures=anchor=>images.map((image,index)=>image.afterParagraph===anchor?`<figure class="article-figure"><a href="/api/article-image?id=${encodeURIComponent(d.id)}&index=${index}&v=${layout.version||0}" target="_blank" rel="noopener noreferrer" aria-label="View full image"><img loading="lazy" decoding="async" referrerpolicy="no-referrer" src="/api/article-image?id=${encodeURIComponent(d.id)}&index=${index}&v=${layout.version||0}" alt="${e(image.alt)}"></a><figcaption><span data-content>${e(image.caption||image.alt)}</span><span class="image-unavailable">Image unavailable. Open the original article to retry.</span><a href="/api/article-image?id=${encodeURIComponent(d.id)}&index=${index}&v=${layout.version||0}" target="_blank" rel="noopener noreferrer">View full image ↗</a></figcaption></figure>`:'').join('');
 let lastPage;return (live?'<div class="live-edition-label"><span>Live coverage archive</span><span>Times follow the publisher’s time zone</span></div><button type="button" class="text-btn source-index-toggle" data-action="toggle-source-index" aria-expanded="false">Show the publisher’s event index</button>':'')+figures('')+d.paragraphs.map(p=>{const page=p.page&&p.page!==lastPage?`<div class="page-marker caption-5">Original PDF · Page ${p.page}</div>`:'';lastPage=p.page;
 const entry=entryHeaders.get(p.id),index=live?.indexIds.includes(p.id),artifact=live?.hiddenIds.includes(p.id),byline=live?.bylineIds.includes(p.id),caption=live?.captionIds.includes(p.id);
 const kind=byline?'byline':caption?'caption':layout.kinds?.[p.id]||'paragraph',tag=kind==='heading'?'h'+Math.min(6,Math.max(2,layout.headingLevels?.[p.id]||2)):kind==='quote'?'blockquote':'p';
 const original=`<${tag} class="article-text" data-content>${e(p.text)}</${tag}>`;
 return page+(entry?`<header class="live-entry-header"><time data-content datetime="${e(entry.datetime)}">${e(entry.time)}</time>${entry.pinned?'<span>Background</span>':''}${entry.author?`<span data-content>${e(entry.author)}</span>`:''}</header>`:'')+`<section class="original-paragraph paragraph-${kind} ${index?'live-index-item':''} ${artifact?'source-artifact':''} ${p.id===highlight?'highlight':''}" id="paragraph-${e(p.id)}">${original}</section>`+figures(p.id);
 }).join('');
}
async function openReader(id,p=''){
 let next=await api('document?id='+encodeURIComponent(id));if(next.fullTextId&&!p)next=await api('document?id='+next.fullTextId);
 if($('#chat').open){
  rememberChat();
  readerReturns.push({chat:activeChat,scroll:$('#chat-messages').scrollTop,focus:document.activeElement,prior:$('#reader').open?{reader,highlight,scroll:$('#reader').scrollTop}:null});
  $('#chat').close();
 }
 reader=next;highlight=p;renderReader();if(!$('#reader').open)$('#reader').showModal();
 if(!next.read){
  const owner=next.parentId||next.id;
  await api('documents/update',{id,read:true});
  next.read=true;
  for(const d of db.documents)if(d.id===owner||d.parentId===owner)d.read=true;
  render();
 }
 if(reader!==next)return;
 focusParagraph(true);if(reader.kind==='rss'&&!p)fetchArticle(reader.id);
}
const readingKey='newstrack-reading-session-v1';
window.addEventListener('pagehide',()=>{
 try{
  const report=page==='report'&&selectedReport();
  const article=$('#reader').open&&!readerReturns.length&&reader;
  if((!article&&!report)||$('#modal').open||$('#chat').open||!['report','inbox'].includes(page)){
   sessionStorage.removeItem(libraryKey(readingKey));return;
  }
  sessionStorage.setItem(libraryKey(readingKey),JSON.stringify({
   hash:location.hash,edition:report?.id,reportScroll:$('.brief-reading')?.scrollTop||0,
   article:article?{id:article.id,paragraph:highlight,scroll:$('#reader').scrollTop}:null
  }));
 }catch{}
});
async function reopenReading(){
 let saved;
 try{saved=JSON.parse(sessionStorage.getItem(libraryKey(readingKey)));sessionStorage.removeItem(libraryKey(readingKey));}catch{return;}
 if(!saved||saved.hash!==location.hash)return;
 if(saved.edition){
  // The URL chooses the edition. Restore scroll only for that exact report.
  if(selectedReport()?.id!==saved.edition)return;
  const panel=$('.brief-reading');if(panel)panel.scrollTop=saved.reportScroll;
 }
 const article=saved.article;
 if(!article||!db.documents.some(d=>d.id===article.id&&!d.deletedAt))return;
 try{
  await openReader(article.id,article.paragraph);
  if(reader?.id!==article.id||!$('#reader').open)return;
  requestAnimationFrame(()=>{if(reader?.id===article.id&&$('#reader').open)$('#reader').scrollTop=article.scroll;});
 }catch(error){toast(error.message);}
}
function returnFromReader(){
 const origin=readerReturns.pop();
 if(!origin)return;
 if(origin.prior){
  ({reader,highlight}=origin.prior);
  renderReader();$('#reader').showModal();$('#reader').scrollTop=origin.prior.scroll;
 }
 const originalChat=activeChat===origin.chat;
 activateChat(origin.chat);
 if(!originalChat)renderChat();
 $('#chat').showModal();
 const messages=$('#chat-messages');if(messages)messages.scrollTop=origin.scroll;
 if(origin.focus?.isConnected)origin.focus.focus({preventScroll:true});
}
async function fetchArticle(id,force=false){
 articleLoadingId=id;renderReader();
 try{
  const out=await api('articles/resolve',{documentId:id,force});
  await load();
  if(reader?.id===id&&!highlight)reader=out.document;
 }catch(err){toast(err.message);}
 finally{
  if(articleLoadingId===id)articleLoadingId='';
  if(reader&&$('#reader').open)renderReader();
 }
}
function articleSummary(d){
 if(d.pendingFullText)return `<section class="story-summary"><h2>Awaiting full text</h2><button class="text-btn" data-load-article="${e(d.id)}">Retry full text</button>${d.fullTextError?`<small data-content>${e(uiMessage(d.fullTextError,'Full text unavailable'))}</small>`:''}</section>`;
 const {summary,match,snippet}=summarySource(d)||{};
 const running=db.modelActivities?.some(a=>a.stage==='生成摘要'&&a.documentId===d.id);
 const references=(match?.evidence||[]).map((q,i)=>({number:i+1,docId:match.documentId||d.parentId||d.id,paragraphId:q.paragraphId,text:q.quote,sourceName:d.sourceName,url:d.url,title:d.title}));
 const body=summary?markdown(summary.text,summary.citations,true):match?markdown(match.summary+references.map(r=>' ['+r.number+']').join(''),references,true):'';
 const pending=running?'Generating summary':d.summaryState==='queued'?'Summary queued':'';
 return `<section class="story-summary"><header><h2>Summary</h2>${snippet?'<small>Based on the feed excerpt</small>':''}</header>${body?`<div class="prose" data-content>${body}</div>`:pending?`<small role="status">${pending}</small>`:`<button data-summary-retry="${e(d.id)}" class="text-btn">Summarizing story</button>`}</section>`;
}
function articleSourceStatus(d){
 if(articleLoadingId===d.id)return `<section class="article-loading"><div role="status"><strong id="article-loading-label">Loading the original article</strong><span>You can read the feed version below.</span></div><div class="article-loading-track" role="progressbar" aria-labelledby="article-loading-label"></div></section>`;
 if(d.kind==='rss')return `<div class="notice"><span>${highlight?'This citation points to the archived feed.':'Showing the original feed content. '+e(uiMessage(d.fullTextError,'Full text unavailable'))}</span><button class="text-btn" data-load-article="${e(d.id)}">${highlight?'Read full article':'Retry full article'}</button></div>`;
 return d.parentId?'<p class="caption-5 muted fulltext-label">Original article</p>':'';
}
function renderReader(){
 if(!reader)return;
 const d=reader,panel=$('#reader'),restoreQuery=preserveQuery(panel);
 const readingScroll=panel.dataset.document===d.id?panel.scrollTop:0;
 panel.innerHTML=`<header class="dialog-header reader-header">
  <span class="title-4">${ic('article')}Story reader</span>
  ${readerReturns.length?'<button class="text-btn" data-action="close-reader">← Back to answer</button>':queryBar('single','Ask about this story',d.id)}
  <div class="actions">
   ${iconButton(d.saved?'bookmark-simple-fill':'bookmark-simple',d.saved?'Unsave story':'Save story',`data-save="${e(d.id)}" aria-pressed="${!!d.saved}"`)}
   <a class="icon-btn" href="/api/original?id=${encodeURIComponent(d.id)}" download aria-label="Download original file" title="Download original file">${ic('download-simple')}</a>
   <button class="icon-btn" data-action="close-reader" aria-label="Close story">${ic('x')}</button>
  </div>
 </header>
 <div class="reader-content">
  <h1 class="heading-4"><span data-content>${e(d.title)}</span></h1>
  <div class="news-meta caption-5"><span><span data-content>${e(sourceLabel(d.sourceName,d.url))}</span></span>${d.isDemo?'<span class="tag demo">Demo content</span>':''}</div>
  <div class="reader-meta caption-5 muted">${articleTime('Published',d.publishedAt)}${articleTime('Collected',d.parentCollectedAt||d.collectedAt)}<span>Archived ${e(d.version.slice(0,10))}</span></div>
  ${articleSummary(d)}
  ${articleSourceStatus(d)}
  <div class="original-paragraphs">${originalContent(d)}</div>
  ${Object.keys(d.smartMatches||{}).length?`<details class="reader-evidence"><summary>Why this story matched</summary>${smartReaderPanel(d,projects())}</details>`:''}
  ${d.url?`<div class="reader-origin caption-5"><span>Original URL</span><a href="${e(safeURL(d.url))}" target="_blank" rel="noopener noreferrer">${e(d.url)} ${ic('arrow-up-right')}</a></div>`:`<div class="reader-origin caption-5">Original file: ${e(d.originalName)}</div>`}
 </div>`;
 restoreQuery();panel.dataset.document=d.id;panel.scrollTop=readingScroll;focusParagraph();
}
function focusParagraph(force=false){const key=highlight?reader?.id+':'+highlight:'';if(!key){focusParagraph.lastKey='';return;}if(force||focusParagraph.lastKey!==key){focusParagraph.lastKey=key;requestAnimationFrame(()=>$('#paragraph-'+CSS.escape(highlight))?.scrollIntoView({block:'center',behavior:'instant'}));}}
function safeURL(s){try{const u=new URL(s);return ['http:','https:'].includes(u.protocol)?u.href:'';}catch{return '';}}
function defaultChatScope(){
 if($('#reader')?.open&&reader)return 'single';
 if(page==='inbox'&&selected.size)return selected.size===1?'single':'selected';
 if(page==='inbox'&&hasInboxFilters())return 'inbox';
 if(page==='report'&&selectedReport()?.documentIds?.length)return 'report';
 if(page==='earth')return radarScope();
 const project=page==='settings'?'':contextProject();
 return project?'project:'+project:'all';
}
const chatPromptPool=[
 'Summarize the key points in three sentences',
 'What are the most important recent developments?',
 'Build a timeline of the key events',
 'Which people or organizations played a key role?',
 'What do the different sides disagree about?',
 'Which figures matter most?',
 'What are some real-world examples, and what problems did they solve?',
 'Who is affected, and how?',
 'Which facts need further verification?',
 'Which questions remain unanswered?'
];
let promptChatId, welcomePrompts=[];
function pickChatPrompts(previous){
 const pool=chatPromptPool.slice();
 const draw=()=>pool.splice(Math.floor(Math.random()*pool.length),1)[0];
 const prompts=[draw(),draw(),draw()];
 // Even a different ordering of the last three feels like the same suggestions.
 if(prompts.every(p=>previous.includes(p)))prompts[2]=draw();
 return prompts;
}
function chatPrompts(){
 if(!welcomePrompts.length)welcomePrompts=pickChatPrompts([]);
 return welcomePrompts;
}
let chatStorage,chatStorageBusy=false,chatStorageMessage='',migrationFailed=false,historyRequest=0;

function chatStorageStatus(){
 const failed=chatStorage?.failed.size>0;
 const message=failed?'Chat not saved. Keep this page open.'
  :migrationFailed?'Some chats could not be imported. Browser copies are safe.':chatStorageMessage;
 const retry=failed?'retry-chat-save':migrationFailed?'retry-chat-import':'';
 return message?`<div class="notice"><span>${e(message)}</span>${retry?`<button class="text-btn" data-action="${retry}" ${chatStorageBusy?'disabled':''}>Retry</button>`:''}</div>`:'';
}
function updateChatStorageStatus(){
 const status=$('[data-chat-storage-status]');
 if(status)status.innerHTML=chatStorageStatus();
 if(chatStorage.failed.size&&!$('#chat').open)toast('Chat not saved. Open Chat to retry.');
}
async function flushChatStorage(){
 if(chatBusy||chatStorageBusy){
  toast('Wait for the current chat operation to finish.');
  return false;
 }
 rememberChat();
 return chatStorage?chatStorage.flush():true;
}
async function migrateChats(){
 if(chatStorageBusy)return;
 chatStorageBusy=true;
 // Changing the local folder copies the same library, including partial imports.
 try{migrationFailed=!await chatStorage.migrateLegacy('default');}
 catch{migrationFailed=true;}
 finally{chatStorageBusy=false;}
}
function forgetChat(chat){
 conversations.delete(chat.id);
 for(const [key,value] of recentChatByScope)if(value===chat)recentChatByScope.delete(key);
 if(activeChat===chat){
  const replacement=chatHistory()[0]||beginChat(chatScope);
  activateChat(replacement);historyOpen=true;
 }
}
async function refreshChatHistory(){
 if(!chatStorage||chatBusy||chatStorageBusy||chatStorage.failed.size)return;
 const request=++historyRequest;
 try{
  if(!await chatStorage.flush())return;
  const chats=await chatStorage.load();
  if(request!==historyRequest||!historyOpen||chatStorageBusy||chatStorage.unsaved)return;
  const activeId=activeChat.id;
  conversations.clear();recentChatByScope.clear();
  for(const chat of chats)conversations.set(chat.id,chat);
  const current=conversations.get(activeId)||(!activeChat.revision&&activeChat)||chatHistory()[0]||beginChat(chatScope);
  conversations.set(current.id,current);
  activateChat(current);historyOpen=true;
 }catch{
  if(request!==historyRequest||!historyOpen)return;
  chatStorageMessage='Could not load chats. Try again.';
 }
 renderChat();
}
async function deleteChat(chat){
 if(chatStorageBusy||pendingChat)return;
 if(!window.confirm('Delete this chat and draft from this library? This cannot be undone.'))return;
 historyRequest++;chatStorageBusy=true;
 chatStorageMessage='Deleting…';
 renderChat();
 try{
  if(!await chatStorage.remove(chat))throw Error();
  forgetChat(chat);chatStorageMessage='';
 }catch{
  chatStorageMessage='Could not delete. Refresh history and retry.';
 }finally{
  chatStorageBusy=false;
  if(historyOpen){renderChat();await refreshChatHistory();}
  else updateChatStorageStatus();
 }
}

function hasInboxFilters(){
 return !!(q||readFilter!=='all'||from||to||publisherFilter||smartLabel||inboxGroup.length);
}
function inboxChatScope(){
 const filters=scopeFilters(),ids=q?[...new Set((searchResults||[]).map(hit=>hit.docId))].sort():[];
 const count=q?ids.length:inboxList().length;
 return {type:'inbox',ids,filters,query:q,count};
}
function resolveChatScope(type,ids){
 if(type==='projects')return {type,ids:[],filters:{subscriptionIds:[...radarProjects].sort(),timeZone:db.preferences.timeZone}};
 if(type==='inbox'){
  if(q&&searchResults===null){toast('Searching local sources…');return;}
  return inboxChatScope();
 }
 if(type==='single'&&!ids.length)ids=$('#reader').open&&reader?[reader.id]:[...selected].slice(0,1);
 if(type==='selected')ids=[...selected].sort();
 if(['single','selected'].includes(type)&&!ids.length){toast('Select a story first');return;}
 if(type==='report'){
  const report=selectedReport();
  if(!report?.documentIds?.length){toast('Generate a brief or select stories in the inbox first');return;}
  return {type,ids:report.documentIds,reportId:report.id};
 }
 return {type,ids};
}
function scopeKey(scope){
 return JSON.stringify([scope.type,scope.ids,scope.reportId,scope.filters,scope.query]);
}
function currentDraft(){
 const field=$('#chat-query');
 if(activeChat&&field&&!historyOpen)activeChat.draft=field.value;
}
function saveChat(chat){
 if(chat)return chatStorage.save(chat);
}
// Browsers remember their own position within each library.
const chatPositionKey=()=>libraryKey('newstrack-last-chat');
function rememberChatPosition(chat){
 if(!chat.turns.length&&!chat.draft)return;
 try{localStorage.setItem(chatPositionKey(),JSON.stringify({id:chat.id,scroll:chat.scroll||0}));}catch{}
}
function resumeChat(){
 let chat=pendingChat||activeChat;
 if(!chat){
  let saved;
  try{saved=JSON.parse(localStorage.getItem(chatPositionKey()));}catch{}
  chat=conversations.get(saved?.id);
  if(chat&&Number.isFinite(saved.scroll))chat.scroll=saved.scroll;
  if(!chat)chat=chatHistory()[0];
 }
 if(!chat)return openChat(defaultChatScope());
 activateChat(chat);
 showChat();
}
function activateChat(chat){
 historyRequest++;
 recentChatByScope.set(scopeKey(chat.scope),chat);
 activeChat=chat;chatScope=chat.scope;chatTurns=chat.turns;draftChat=chat.draft;
 historyOpen=false;
 rememberChatPosition(chat);
}
function beginChat(scope){
 const chat={id:crypto.randomUUID(),scope,turns:[],draft:scope.type==='selected'?'Compare the facts these stories agree on and where they differ.':'',updated:Date.now()};
 conversations.set(chat.id,chat);
 return chat;
}
function showChat(){
 if(!chatStorageBusy)chatStorageMessage='';
 if(!chatTurns.length&&(!$('#chat').open||promptChatId!==activeChat.id)){
  welcomePrompts=pickChatPrompts(welcomePrompts);
  promptChatId=activeChat.id;
 }
 renderChat();
 if(!$('#chat').open)$('#chat').showModal();
 const messages=$('#chat-messages');
 if(messages)messages.scrollTop=activeChat?.scroll||0;
 (chatBusy?$('[data-action=stop-chat]'):$('#chat-query'))?.focus({preventScroll:true});
}
function rememberChat(){
 clearTimeout(chatDraftTimer);
 currentDraft();
 if(activeChat){
  const messages=$('#chat-messages');
  if(messages&&$('#chat').open){
   activeChat.scroll=messages.scrollTop;
   rememberChatPosition(activeChat);
  }
  saveChat(activeChat);
 }
}
function openChat(type='all',ids=[]){
 rememberChat();
 if(pendingChat&&!$('#chat').open){activateChat(pendingChat);showChat();return;}
 const scope=resolveChatScope(type,ids);if(!scope)return;
 const key=scopeKey(scope);
 const chat=recentChatByScope.get(key)||[...conversations.values()].filter(c=>scopeKey(c.scope)===key).sort((a,b)=>b.updated-a.updated)[0];
 if(chat)chat.scope=scope;
 activateChat(chat||beginChat(scope));showChat();
}
const chatScopes={inbox:'Filtered inbox',all:'All news',today:'Today’s news',week:'Past 7 days',unread:'Unread news',favorites:'Saved stories',single:'This story',selected:'Selected stories',report:'This edition’s sources'};
function availableChatScopes(){
 const choices=['all','today','week','unread','favorites'];
 if(page==='inbox'&&hasInboxFilters())choices.unshift('inbox');
 if(($('#reader').open&&reader)||selected.size===1)choices.push('single');
 if(selected.size>1)choices.push('selected');
 if(page==='report'&&selectedReport()?.documentIds?.length)choices.push('report');
 choices.push(...projects().map(p=>'project:'+p.id));
 if(!choices.includes(chatScope.type))choices.push(chatScope.type);
 return choices;
}
function chatScopeName(k,scope=chatScope){
 if(k==='projects')return projectNames(scope.filters.subscriptionIds);
 if(k==='inbox'&&scope.type==='inbox'){
  const f=scope.filters;
  return [f.subscriptionIds?projectNames(f.subscriptionIds):projectLabel(projects().find(p=>p.id===f.subscriptionId))||'Inbox',f.unread?'Unread':f.read?'Read':f.saved?'Saved':'',sourceLabel(f.publisher),translateUI(f.sourceKind||''),f.smartLabel,[f.from,f.to].filter(Boolean).join(' – '),scope.query,storyCount(scope.count)].filter(Boolean).join(' · ');
 }
 if(k.startsWith('project:'))return projectLabel(projects().find(p=>p.id===k.slice(8)))||'Projects';
 if(k==='single'&&scope.type===k){
  const story=reader?.id===scope.ids[0]?reader:db.documents.find(d=>d.id===scope.ids[0]);
  if(story)return story.title;
 }
 if(k==='report'&&scope.type===k){
  const edition=db.reports.find(r=>r.id===scope.reportId);
  if(edition)return translateUI(edition.templateName)+' · '+edition.date;
 }
 if(k==='selected'&&scope.type===k)return storyCount(scope.ids.length)+' selected';
 return chatScopes[k];
}
function chatFilters(){
 if(chatScope.type==='projects')return {...chatScope.filters};
 if(chatScope.type==='inbox')return {...chatScope.filters,...(chatScope.query?{documentIds:chatScope.ids}:{})};
 const filters={timeZone:db.preferences.timeZone};if(chatScope.type.startsWith('project:'))filters.subscriptionId=chatScope.type.slice(8);
 if(chatScope.type==='report')filters.reportId=chatScope.reportId;else if(chatScope.ids.length)filters.documentIds=chatScope.ids;
 if(chatScope.type==='today')filters.date=today();
 if(chatScope.type==='week'){
  const end=today(),start=new Date(end+'T12:00:00Z');
  start.setUTCDate(start.getUTCDate()-6);filters.from=start.toISOString().slice(0,10);filters.to=end;
 }
 if(chatScope.type==='favorites')filters.saved=true;
 if(chatScope.type==='unread')filters.unread=true;
 return filters;
}
function queryIntent(text){
 const prefix=/^(?:查找|检索|搜索|search|find)\s*[:：]\s*/i;
 const keywords=text.replace(prefix,'').trim();
 const explicitSearch=keywords&&keywords!==text;
 return explicitSearch?{kind:'search',query:keywords}:{kind:'ask',query:text};
}
function selectedStoriesPanel(){
 if(chatScope.type!=='selected')return '';
 return `<details class="chat-selection"><summary>View selected stories</summary><ul>${chatScope.ids.map(id=>{
  const doc=db.documents.find(d=>d.id===id);
  return doc?`<li><strong data-content>${e(doc.title)}</strong> <small data-content>${e(sourceLabel(doc.sourceName,doc.url))}</small></li>`:'<li>Story removed</li>';
 }).join('')}</ul></details>`;
}
function chatHistory(){
 return [...conversations.values()].filter(c=>c.turns.length||c.draft).sort((a,b)=>b.updated-a.updated);
}
function chatHistoryPanel(){
 const chats=chatHistory();
 const locked=chatStorageBusy||chatBusy?'disabled':'';
 const refresh=iconButton('arrows-clockwise','Refresh history','data-action="refresh-chats" '+locked);
 const rows=chats.map(c=>{
  const item=`<button class="chat-history-item" data-conversation="${e(c.id)}"><strong data-content>${e(c.turns[0]?.text||c.draft)}</strong><small><span data-content>${e(chatScopeName(c.scope.type,c.scope))}</span> · <time>${fmt(c.updated,true)}</time>${c===pendingChat?' · '+'Generating':''}</small></button>`;
  const disabled=locked||c.revision==null||chatStorage.failed.has(c)||chatStorage.pending.has(c);
  return `<div class="chat-history-tools">${item}${iconButton('trash','Delete chat',`data-delete-chat="${e(c.id)}" ${disabled?'disabled':''}`)}</div>`;
 }).join('');
 return `<section class="chat-history"><div class="chat-history-tools"><button class="text-btn" data-action="chat-back">${ic('arrow-left')}Back to chat</button>${refresh}<button class="text-btn" data-action="new-chat">${ic('plus')}New chat</button></div>${rows||'<p class="muted">No conversations yet</p>'}</section>`;
}
function progressSteps(progress){
 const writing=progress.passages>0;
 const first=writing
  ?'Found '+progress.passages+(progress.passages===1?' passage':' passages')
  :progress.kind==='search'?'Searching sources':'Finding relevant reporting';
 const step=(state,label)=>`<li data-step="${state}"><span class="chat-step-mark" aria-hidden="true">${state==='done'?ic('check'):''}</span><span>${e(label)}</span></li>`;
 return step(writing?'done':'active',first)+(progress.kind==='ask'?step(writing?'active':'waiting',writing?'Writing answer':'Write answer'):'');
}
function taskTime(started){
 const seconds=Math.max(0,Math.floor((performance.now()-started)/1000));
 return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}
function chatProgressPanel(){
 return `<section class="chat-task"><ol role="status" aria-live="polite" aria-atomic="true" data-chat-steps>${progressSteps(chatProgress)}</ol><span class="chat-task-time" role="timer" aria-live="off"><span>Elapsed</span> <time>${taskTime(chatProgress.started)}</time></span></section>`;
}
function updateChatProgress(){
 if(!chatProgress)return;
 // The activity feed is shared across all tabs and background jobs.
 const activity=db.modelActivities?.find(task=>task.requestId===chatProgress.requestId&&task.stage==='回答问题');
 const steps=$('[data-chat-steps]');
 if(activity&&activity.evidenceCount>0&&chatProgress.passages!==activity.evidenceCount){
  chatProgress.passages=activity.evidenceCount;
  if(steps)steps.innerHTML=progressSteps(chatProgress);
 }
 const time=$('.chat-task-time time');
 if(time&&$('#chat').open){
  const value=taskTime(chatProgress.started);if(time.textContent!==value)time.textContent=value;
 }
}
function chatTurn(m,i){
 if(m.role==='user')return `<div class="chat-user body-6" data-content>${e(m.text)}</div>`;
 if(m.status)return `<article class="chat-answer" role="status">${e(uiMessage(m.text))}</article>`;
 let content;
 if(m.search){
  content=m.results.map(r=>`<button class="chat-search-hit" data-open="${e(r.docId)}" data-paragraph="${e(r.paragraphId)}"><strong data-content>${e(r.title)}</strong><span data-content>${e(r.text.slice(0,180))}</span><small class="caption-5" data-content>${e(sourceLabel(r.sourceName,r.url))} · ${e(r.paragraphId)} ↗</small></button>`).join('')||'<p class="body-6">No matching material in this scope.</p>';
 }else{
  content=`<div class="prose" data-content>${markdown(m.evidenceCount===0?uiMessage(m.text,'No matching evidence found.'):m.text,m.citations||[],true,{chat:true})}</div>${m.warning?warning(uiMessage(m.warning)):''}`;
 }
 return `<article class="chat-answer" data-answer="${i}"><span class="caption-3 muted">${m.search?'Search results':'Answer based on your sources'}</span>${content}<button class="text-btn" data-export-chat="${i}">${ic('download-simple')}Export result</button></article>`;
}
function renderChat(){
 const busy=chatBusy&&pendingChat===activeChat;
 const header=`<header class="dialog-header"><span class="heading-6">${ic('chat-circle-dots')}${historyOpen?'Chat history':'Research'}</span><div class="actions">${historyOpen?'':'<button class="text-btn" data-action="chat-history">History</button>'}<button class="icon-btn" data-action="close-chat" aria-label="Close research">${ic('x')}</button></div></header>`+(chatStorage?`<div role="status" data-chat-storage-status>${chatStorageStatus()}</div>`:'');
 const panel=$('#chat');
 if(historyOpen){panel.innerHTML=header+chatHistoryPanel();return;}
 panel.innerHTML=header+`<div class="chat-layout"><div class="chat-filters"><label><span>Search scope</span><select id="chat-scope" ${busy?'disabled':''}>${availableChatScopes().map(k=>`<option ${(k.startsWith('project:')||(['inbox','single','report'].includes(k)&&k===chatScope.type))?'data-content':''} value="${e(k)}" ${k===chatScope.type?'selected':''}>${e(chatScopeName(k))}</option>`).join('')}</select></label>${selectedStoriesPanel()}</div>
 <div class="chat-messages" id="chat-messages">${chatTurns.length?chatTurns.map(chatTurn).join(''):`<div class="chat-welcome">${chatPrompts().map(p=>`<button class="chat-prompt" data-chat-fill="${e(p)}">${e(p)}${ic('arrow-up-left')}</button>`).join('')}</div>`}${busy?chatProgressPanel():''}</div>
 <form id="chat-form" class="chat-composer"><textarea id="chat-query" rows="2" placeholder="Search stories or ask a question…" aria-label="Research query" ${chatBusy?'disabled':''}>${e(draftChat)}</textarea><div>${chatBusy&&!busy?'<button type="button" class="text-btn" data-action="running-chat">Return to active chat</button>':busy?'<button type="button" class="btn secondary small" data-action="stop-chat">Stop</button>':`<button type="submit" class="btn primary small" aria-label="Send" title="Send">${ic('arrow-up')}</button>`}</div></form></div>`;
}
async function sendChat(){
 const field=$('#chat-query'),text=field?.value.trim();
 if(!text||chatBusy)return;
 if(chatScope.type==='inbox'&&chatScope.query&&!chatScope.ids.length)return toast('No matching material in this scope.');
 const intent=queryIntent(text);
 if(intent.kind==='ask'&&!profileID())return toast('Add a model connection in Settings first');
 const history=chatTurns.filter(m=>!m.search&&!m.status).map(m=>({role:m.role,content:m.text}));
 const chat=activeChat,filters=chatFilters();
 chatTurns.push({role:'user',text,search:intent.kind==='search'});
 chat.draft=draftChat='';chat.updated=Date.now();saveChat(chat);
 pendingChat=chat;chatProgress={kind:intent.kind,requestId:crypto.randomUUID(),started:performance.now(),passages:0};
 chatClock=setInterval(updateChatProgress,1000);chatBusy=true;paintModelLamp();chatController=new AbortController();
 renderChat();
 const messages=$('#chat-messages');
 messages.scrollTop=messages.scrollHeight;
 const waitingScroll=messages.scrollTop;
 try{
  if(intent.kind==='search'){
   const {results}=await api('search',{query:intent.query,filters,mode:'passages'},chatController.signal);
   chat.turns.push({role:'assistant',search:true,results});
  }else{
   const result=await api('research',{requestId:chatProgress.requestId,compare:chat.scope.type==='selected',query:text,filters,history},chatController.signal);
   chat.turns.push({role:'assistant',...result});
  }
 }catch(err){
  chat.turns.push({role:'assistant',status:true,text:err.name==='AbortError'?'Query stopped.':'Query failed: '+uiMessage(err)});
 }finally{
  clearInterval(chatClock);chatProgress=null;pendingChat=null;chatBusy=false;chat.updated=Date.now();saveChat(chat);paintModelLamp();
  if(historyOpen){renderChat();return;}
  if(chat!==activeChat){currentDraft();draftChat=activeChat.draft;const y=$('#chat-messages')?.scrollTop||0;renderChat();$('#chat-messages').scrollTop=y;return;}
  const previous=$('#chat').open?$('#chat-messages')?.scrollTop??waitingScroll:chat.scroll??waitingScroll;
  renderChat();
  const list=$('#chat-messages');
  if(Math.abs(previous-waitingScroll)>2)list.scrollTop=previous;
  else if($('#chat').open)list.lastElementChild?.scrollIntoView({block:'start'});
  if($('#chat').open)chat.scroll=list.scrollTop;
 }
}
async function runSearch(){const seq=++searchSeq;if(!q){searchResults=null;renderInboxResults();return;}try{const r=await api('search',{query:q,filters:scopeFilters()});if(seq===searchSeq){searchResults=r.results;inboxSearchTerms=r.terms;renderInboxResults();}}catch(err){toast(err.message);}}
let coverageOpen=false;
function syncSelectAll(){
 const input=$('#inbox-select-all');
 if(input)input.indeterminate=input.hasAttribute('data-partial');
}
function progressLabel(progress){
 return `<span>${progress.label}</span>${progress.value?' '+progress.value:''}`;
}
function inboxOverview(list){
 const searching=q&&searchResults===null;
 const stories=coverageStories(list);
 const progress=projectUI.inboxProgress(stories,db.summaryProcessed);
 const checked=selected.size?stories.filter(d=>selected.has(d.id)).length:0;
 const selectAll=stories.length?`<input id="inbox-select-all" type="checkbox" data-action="select-visible" aria-label="Select all matching stories" ${checked===stories.length?'checked':checked?'data-partial':''}>`:'';
 const count=searching?'Searching':storyCount(stories.length);
 const ask=`<button class="text-btn" data-inbox-chat>${ic('chat-circle-dots')}${hasInboxFilters()?'Ask about these results':subscriptionFilter?'Ask about this project':'Ask about the inbox'}</button>`;
 const next=subscriptionFilter?projectUI.nextCollection(projects().find(p=>p.id===subscriptionFilter),db.preferences?.timeZone):'';
 const bulk=selected.size?`<div class="selection-bar">
  <span>${storyCount(selected.size)} selected</span>
  <button class="text-btn" data-action="save-selection">${ic('bookmark-simple')}Save selected</button>
  <button class="text-btn" data-action="new-briefing">New briefing</button>
  <button class="text-btn" ${selected.size===1?`data-chat-doc="${e([...selected][0])}"`:'data-chat="selected"'}>${ic('chat-circle-dots')}${selected.size===1?'Ask about this story':'Compare stories'}</button>
  ${checked===selected.size?`<button class="text-btn inbox-delete-selected" data-action="delete-selected">${ic('trash')}Delete selected</button>`:''}
  <button class="text-btn" data-action="clear-selection">Clear selection</button>
 </div>`:'';
 return `<div class="list-summary">
  <div class="inbox-summary-facts">
   <label class="inbox-count">${selectAll}<span data-result-count>${count}</span></label>
   ${progress?`<button type="button" class="text-btn" id="inbox-progress" data-tone="${progress.tone}" aria-expanded="${coverageOpen}" aria-controls="inbox-coverage">
    <span role="status">${progressLabel(progress)}</span>${ic('caret-down')}
   </button>`:''}
   ${next}
  </div>
  <div class="inbox-summary-actions">${bulk}${!selected.size?ask:''}
   ${subscriptionFilter||hasInboxFilters()?'<button class="text-btn" data-action="clear-filters">Clear filters</button>':''}
  </div>
 </div>
 <div id="inbox-coverage" ${coverageOpen&&progress?'':'hidden'}>${progress?.details||''}</div>`;
}
async function retryIncomplete(button){
 const stories=projectUI.inboxRetryStories(coverageStories(inboxList()));
 if(!stories.length)return;
 await guarded(button,async()=>{
  button.textContent='Submitting…';
  const {queued}=await api('documents/retry-incomplete',{ids:stories.map(d=>d.id),projectId:subscriptionFilter});
  const previous=db.documents,before=newsSnapshot();
  await load();
  if(page==='inbox'){
   if(before===newsSnapshot())refreshSummaryStates(previous);
   else renderInboxResults();
  }
  toast(queued?storyCount(queued)+' submitted for retry':'No unfinished tasks to retry');
 });
}
function showFailedArticles(project){
 const scope=project?docs().filter(d=>d.smartMatches?.[project]):coverageStories(inboxList());
 const failed=scope.filter(d=>projectUI.articleStatus(d)==='failed');
 if(!failed.length)return;
 openModal('failed-articles',`<section class="failed-articles">
 <p class="caption-5 muted">All projects will skip these links after removal.</p>
 ${failed.map(d=>`<article><strong data-content>${e(d.title)}</strong>
 <div class="caption-5 muted" data-content>${e(sourceLabel(d.sourceName,d.url))} · ${e(uiMessage(d.fullTextError,'Full text unavailable'))}</div>
 <button class="text-btn" data-exclude-failed="${e(d.id)}">Remove from inbox</button></article>`).join('')}
 <div class="actions">${failed.length>1?`<button class="btn secondary danger" data-exclude-failed="all"><span>Remove all from inbox</span> (${failed.length})</button>`:''}</div>
 </section>`,'Full text unavailable');
}
async function excludeFailed(button){
 const group=button.closest('.failed-articles');
 const ids=button.dataset.excludeFailed==='all'
  ?[...group.querySelectorAll('article [data-exclude-failed]')].map(b=>b.dataset.excludeFailed)
  :[button.dataset.excludeFailed];
 const name=ids.length===1?db.documents.find(d=>d.id===ids[0])?.title:'';
 const message=`Remove ${name?'“'+name+'”':ids.length+' stories'} from the inbox? All projects will skip these links in future collections.`;

 if(!window.confirm(message))return;
 await guarded(button,async()=>{
  try{
   await api('documents/exclude-failed',{ids});
   for(const id of ids)selected.delete(id);
   saveInboxDraft();searchSeq++;searchResults=null;
  }finally{
   if(group)$('#modal').close();
   await load();render();
   if(page==='inbox'&&q)await runSearch();
  }
  toast('Removed from inbox. Matching links will be skipped.');
 });
}
function renderInboxResults(){
 const results=$('#inbox-results');
 if(!results)return;
 const list=inboxList();
 results.innerHTML=inboxContent(list);localize(results);
 const overview=$('#inbox-overview');
 overview.innerHTML=inboxOverview(list);syncSelectAll();localize(overview);
}
function openEditionDeletion(editionId){
 const task=briefingTasks().find(t=>t.id===activeBriefing);
 const editions=taskEditions(activeBriefing),report=editions.find(r=>r.id===editionId);
 if(!task||!report)return;
 // The clicked row can differ from the edition being read.
 openModal('delete-edition',`<section class="delete-confirm body-6">
  <h3 data-content>${e(task.name)}</h3>
  <p data-content>${e(editionLabel(editions,report,task))}</p>
  <p class="edition-impact">Only this edition will be deleted. Other editions, generation settings and inbox stories will be kept.</p>
  <p class="form-error" role="alert"></p>
  <footer class="dialog-footer"><span class="cleanup-impact caption-5">This cannot be undone</span>
   <button type="button" class="btn secondary" data-action="close-modal" autofocus>Cancel</button>
   <button type="button" class="btn secondary danger" data-confirm-edition-delete="${e(report.id)}" data-task="${e(task.id)}">Delete this edition</button>
  </footer>
 </section>`,'Delete this edition');
}
function openDeletionDialog(kind,item){
 const project=kind==='project',title=project?'Delete project':'Delete briefing task';
 const action=project?'data-confirm-delete-project':'data-confirm-briefing-delete';
 const description=project?'Collection will stop and collection history will be cleared. Briefings linked only to this project will stop. Past editions will be kept.':'Generation will stop and all editions of this briefing will be deleted. Projects and templates will be kept.';
 const linked=project?[item.id]:item.projectDeleted?[]:briefingProjectIds(item);
 // Pin what the user sees even if a background refresh replaces db.documents.
 const rows=docs().filter(d=>linked.some(id=>d.smartMatches?.[id]));
 const options=projects().filter(p=>linked.includes(p.id)).map(p=>{
  const count=rows.filter(d=>d.smartMatches[p.id]).length;
  if(!count)return '';
  return `<label class="cleanup-option"><input type="checkbox" name="cleanupProject" value="${e(p.id)}">
   ${project?'<span>Also delete this project’s inbox stories</span>':`<span data-content>${e(projectLabel(p))}</span>`}
   <small>${storyCount(count)}</small></label>`;
 }).join('');
 openModal('delete-'+kind,`<section class="delete-confirm body-6">
  <h3 data-content>${e(item.name)}</h3><p>${description}</p>
  ${options?`<div class="cleanup-options">
   ${project?'':'<p><strong>Also delete inbox stories by project</strong></p><p class="caption-5 muted">This includes stories outside the coverage period of the briefing.</p>'}
   ${options}
   <div class="cleanup-shared" hidden>
    <label class="cleanup-option"><input type="checkbox" name="includeShared"><span>Include stories shared with other projects</span><small></small></label>
    <p class="caption-5">This also removes these stories from the other projects.</p>
   </div>
  </div>`:''}
  <p class="form-error" role="alert"></p>
  <footer class="dialog-footer"><div class="cleanup-impact caption-5" role="status"></div>
   <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
   <button type="button" class="btn secondary danger" ${action}="${e(item.id)}">${title}</button></footer>
 </section>`,title);
 const panel=$('#modal .delete-confirm'),confirm=panel.querySelector('['+action+']');
 const sharedBox=panel.querySelector('[name=includeShared]');
 function update(event){
  const projectIds=[...panel.querySelectorAll('[name=cleanupProject]:checked')].map(input=>input.value);
  const {exclusive,shared}=cleanupStories(rows,projectIds);
  if(sharedBox){
   if(event?.target!==sharedBox)sharedBox.checked=false;
   panel.querySelector('.cleanup-shared').hidden=!shared.length;
   panel.querySelector('.cleanup-shared small').textContent=storyCount(shared.length);
  }
  const includeShared=!!sharedBox?.checked;
  const affected=includeShared?exclusive.concat(shared):exclusive;
  const saved=affected.filter(d=>d.saved).length;
  confirm.inboxCleanup=affected.length?{projectIds,includeShared,storyIds:affected.map(d=>d.id)}:undefined;
  const impact=panel.querySelector('.cleanup-impact');
  impact.classList.toggle('deleting',!!affected.length);
  impact.innerHTML=affected.length?`<strong>${storyCount(affected.length)} will be deleted</strong>${saved?`<span>Including ${saved} saved</span>`:''}`:'<span>Inbox stories will be kept</span>';
  impact.insertAdjacentHTML('beforeend','<span>This cannot be undone</span>');
 }
 panel.addEventListener('change',update);
 update();
}
async function confirmDeletion(button,path,id){
 const panel=button.closest('.delete-confirm'),error=panel.querySelector('.form-error');
 const {inboxCleanup}=button;
 error.textContent='';
 try{
  const result=await api(path,{id,inboxCleanup});
  if(inboxCleanup){
   searchSeq++;searchResults=null;
   const message=path==='projects/delete'?'Project deleted':'Briefing deleted';
   return message+' · '+storyCount(result.removed)+' removed';
  }
  return path==='projects/delete'?'Project deleted':'Briefing deleted';
 }catch(err){error.textContent=uiMessage(err);}
}
async function deleteInboxStories(ids){
 const stories=db.documents.filter(d=>ids.has(d.id)&&!d.deletedAt);
 if(!stories.length)return;

 const message=stories.length===1
  ?`Delete “${stories[0].title}”?`
  :`Delete ${stories.length} selected stories?`;
 if(!window.confirm(message))return;
 await api('documents/delete',{ids:stories.map(d=>d.id)});
 for(const id of ids)selected.delete(id);saveInboxDraft();searchSeq++;searchResults=null;
 await load();render();
 if(page==='inbox'&&q)await runSearch();
 toast('Stories deleted');
}
async function toggleSave(id){const d=db.documents.find(d=>d.id===id);if(!d)return;await api('documents/update',{id,saved:!d.saved});d.saved=!d.saved;const owner=d.parentId||d.id;db.documents.filter(x=>x.id===owner||x.parentId===owner).forEach(x=>x.saved=d.saved);if(reader&&(reader.id===owner||reader.parentId===owner))reader.saved=d.saved;if(readFilter==='saved'&&!d.saved){selected.delete(owner);saveInboxDraft();if(q)searchResults=null;}render();if(page==='inbox'&&readFilter==='saved'&&q)runSearch();if($('#reader').open)renderReader();toast(d.saved?'Story saved':'Story removed from saved stories');}

function download(name,text){const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function exportResult(result,title){let text=`# ${title}\n\n${result.text||''}\n\n## Citations\n\n`;text+=(result.citations||[]).map(c=>`[${c.number}] ${c.title} — ${sourceLabel(c.sourceName,c.url)}\n${c.page?'Page '+c.page+', ':''}Paragraph ${c.paragraphId}\nLocal copy: ${location.origin}/#doc=${c.docId}&p=${c.paragraphId}\nOriginal URL: ${c.url||'Local file'}\nExcerpt: ${c.text}\n`).join('\n');download(title+'.md',text);}
async function guarded(button,fn){const label=button.innerHTML;button.disabled=true;try{return await fn();}finally{if(button.isConnected){button.disabled=false;button.innerHTML=label;}}}
function inboxDraftKey(){
 return libraryKey('newstrack-inbox:'+inboxHash(readFilter));
}
function saveInboxDraft(){
 if(page!=='inbox')return;
 try{
  sessionStorage.setItem(inboxDraftKey(),JSON.stringify({ids:[...selected],q,from,to,publisherFilter,smartLabel}));
 }catch{}
}
function restoreInboxDraft(){
 let draft;
 try{draft=JSON.parse(sessionStorage.getItem(inboxDraftKey()));}catch{}
 if(!draft||!Array.isArray(draft.ids)){q=from=to=publisherFilter=smartLabel='';return;}
 [q,from,to,publisherFilter,smartLabel]=['q','from','to','publisherFilter','smartLabel'].map(k=>typeof draft[k]==='string'?draft[k]:'');
 // A date or publisher filter can temporarily hide an explicitly selected story.
 const available=new Set(docs().filter(inInboxProjects).map(d=>d.id));
 selected=new Set(draft.ids.filter(id=>available.has(id)));
}
function inboxHash(filter){return '#view=inbox'+(filter==='all'?'':'&filter='+filter)+(subscriptionFilter?[subscriptionFilter]:inboxGroup).map(id=>'&project='+encodeURIComponent(id)).join('');}
function go(target,filter='all',project=''){
 setLampOpen(false);
 if(target==='favorites'){target='inbox';filter='saved';}
 if(target==='today')target='earth';
 const ids=Array.isArray(project)?project:project?[project]:[];
 setInboxProjects(target==='inbox'?ids:[]);
 if(target==='earth'){radarProjects=ids;radarFilters={};}
 page=['jev','smart-settings','preferences','models','storage'].includes(target)?'settings':target;const view=target==='storage'?'storage':page==='settings'?'models':page==='earth'?'map':page==='sources'?'projects':page;readFilter=target==='inbox'&&['unread','read','saved'].includes(filter)?filter:'all';history.replaceState(null,'',page==='inbox'?inboxHash(readFilter):view?'#view='+view+(view==='projects'&&activeProject?'&project='+encodeURIComponent(activeProject):''):location.pathname);selected.clear();q='';searchSeq++;searchResults=null;from='';to='';publisherFilter='';smartLabel='';if(page==='inbox')restoreInboxDraft();render();if(page==='inbox'&&q)void runSearch();if(target==='jev')openJevEditor();else window.scrollTo(0,0);}

function closeBriefingMenu(event){
 const menu=$('.brief-list-more[open],.brief-version[open]');
 if(!menu)return;
 const selecting=menu.contains(event.target)&&event.target.closest('button');
 if(event.key!=='Escape'&&!selecting&&menu.contains(event.target))return;
 menu.open=false;
 if(selecting||event.key==='Escape')menu.querySelector('summary').focus({preventScroll:true});
}
function closeRadarPicker(event){
 const menu=$('#radar-project[open]');
 if(!menu||event.key!=='Escape'&&menu.contains(event.target))return;
 menu.open=false;
 if(event.key==='Escape')menu.querySelector('summary').focus({preventScroll:true});
}
document.addEventListener('click',closeRadarPicker);
document.addEventListener('focusin',closeRadarPicker);
document.addEventListener('keydown',event=>{if(event.key==='Escape')closeRadarPicker(event);});
document.addEventListener('click',closeBriefingMenu);
document.addEventListener('change',event=>{
 if(event.target.id==='brief-day'){openBriefing(activeBriefing,'','delta',event.target.value);$('#brief-day')?.focus({preventScroll:true});}
});
document.addEventListener('focusin',event=>{
 const menu=$('.brief-list-more[open],.brief-version[open]');
 if(menu&&!menu.contains(event.target))menu.open=false;
});
document.addEventListener('keydown',event=>{if(event.key==='Escape')closeBriefingMenu(event);});

// All actions use the same document IDs and fixed paragraph anchors across views.
document.addEventListener('click',async event=>{
 const b=event.target.closest('button,a[data-open]');if(!b||b.disabled)return;
 try{
  if(b.hasAttribute('data-radar-project')){selectRadarProjects(b.dataset.radarProject?[b.dataset.radarProject]:[],b);return;}
  if(b.hasAttribute('data-project-new')||b.dataset.projectEdit){projectEditor(b.dataset.projectEdit);return;}
  if(b.dataset.reviewAction){
   const row=b.closest('[data-review-project]'),info=row.dataset;
   const input={id:info.reviewProject,runId:info.reviewRun,type:info.reviewType,url:info.reviewUrl};
   await guarded(b,async()=>{
    const status=row.querySelector('[role=status]');status.textContent='Working…';
    try{
     if(b.dataset.reviewAction==='suggest'){
      const suggestion=await api('projects/suggest-rule',{...input,language:document.documentElement.lang});
      openModal('rule',`<form id="rule-feedback" data-project="${e(input.id)}" data-revision="${suggestion.revision}"><label class="field">Current rule<textarea readonly>${e(suggestion.previous)}</textarea></label><label class="field">Suggested rule<textarea name="rule" maxlength="500" rows="4" required>${e(suggestion.proposal)}</textarea></label><p class="form-error" role="alert"></p><footer class="dialog-footer"><button type="button" class="btn secondary" data-action="close-modal">Skip</button><button class="btn primary">Apply this change</button></footer></form>`,'Review project rule');status.textContent='';
     }else{await api('projects/outcome',{...input,action:b.dataset.reviewAction});await load();render();toast('Added to inbox');}
    }catch(err){status.textContent=uiMessage(err);}
   });return;
  }
  if(b.dataset.runStories){
   const project=projects().find(p=>p.id===activeProject);
   const run=[project?.currentRun,...(project?.history||[])].find(r=>r?.id===b.dataset.runStories);
   if(!run)return;
   const type=b.dataset.runKind,stories=runStories(db,project,run,type);
   const title=type==='accepted'?'Added this run':'Updated this run';
   const list=stories.map(d=>`<li><button class="text-btn" data-open="${e(d.id)}" data-content>${e(d.title)}</button></li>`).join('');
   openModal('run-stories',`${run.documentIds?.[type]?'':'<p class="caption-5 muted">Matched by project archive time</p>'}${list?`<ul class="run-story-list">${list}</ul>`:'<p>No archived stories are available to open.</p>'}`,title);
   return;
  }
  if(b.hasAttribute('data-outcome')){setOutcomeExpanded(b,b.getAttribute('aria-expanded')!=='true');return;}
  if(b.dataset.projectSelect){if($('#reader').open)$('#reader').close();viewProject(b.dataset.projectSelect);return;}
  if(b.dataset.projectView){if(b.dataset.projectView==='report'){const tasks=briefingTasks();openBriefing((tasks.find(t=>t.projectId===activeProject)||tasks.find(t=>briefingProjectIds(t).includes(activeProject)))?.id);if(!activeBriefing){reportProject=activeProject;showBriefingForm();}}else{go('earth','all',activeProject);}return;}
  if(b.dataset.projectTab){projectTab=b.dataset.projectTab;render();return;}
  if(b.hasAttribute('data-source-tab')){
   const f=b.form;
   f.querySelector('.form-error').textContent='';
   for(const t of f.querySelectorAll('[data-source-tab]')){t.classList.toggle('active',t===b);t.setAttribute('aria-pressed',String(t===b));}
   for(const panel of f.querySelectorAll('[data-source-panel]'))panel.hidden=panel.dataset.sourcePanel!==b.dataset.sourceTab;
   return;
  }
  if(b.hasAttribute('data-toggle-sources')){
   const list=b.closest('[data-picker]').querySelector('.source-choices');
   list.hidden=!list.hidden;
   b.setAttribute('aria-expanded',String(!list.hidden));
   return;
  }
  if(b.hasAttribute('data-pick-group')){
   const choices=[...b.closest('[data-picker]').querySelectorAll('.source-option input')];
   const check=choices.some(input=>!input.checked);
   for(const input of choices)input.checked=check;
   projectUI.refreshSources(b.form);
   return;
  }
  if(b.hasAttribute('data-check-urls')){await projectUI.checkURLs(b.form,api);return;}
  if(b.hasAttribute('data-remove-url')){const f=b.form;b.closest('.custom-source').remove();projectUI.refreshSources(f);return;}
  if(b.hasAttribute('data-project-back')){projectUI.step(b.form,Number(b.form.dataset.step)-1);localize(b.form);return;}
  if(b.dataset.projectDelete){
   const project=projects().find(p=>p.id===b.dataset.projectDelete);
   if(!project)return;
   openDeletionDialog('project',project);
   return;
  }
  if(b.dataset.confirmDeleteProject){
   await guarded(b,async()=>{
    const id=b.dataset.confirmDeleteProject;
    const message=await confirmDeletion(b,'projects/delete',id);
    if(!message)return;
    $('#modal').close();
    if(activeProject===id){activeProject='';projectTab='history';history.replaceState(null,'','#view=projects');}
    if(subscriptionFilter===id){subscriptionFilter='';smartLabel='';}
    if(reportProject===id)reportProject='';
    await load();render();toast(message);
   });
   return;
  }
  if(b.dataset.projectRun||b.dataset.projectToggle){await guarded(b,async()=>{
   const id=b.dataset.projectRun||b.dataset.projectToggle,p=projects().find(p=>p.id===id);
   await api('projects/'+(b.dataset.projectRun?'run':'toggle'),{id,enabled:!p.enabled});
   await load();render();
  });return;}
  if(b.dataset.open){event.preventDefault();await openReader(b.dataset.open,b.dataset.paragraph||'');return;}
  if(b.dataset.deleteEdition){
   openEditionDeletion(b.dataset.deleteEdition);
   return;
  }
  if(b.dataset.confirmEditionDelete){
   await guarded(b,async()=>{
    const {task:id,confirmEditionDelete:editionId}=b.dataset;
    const report=selectedReport(),deletingCurrent=report?.id===editionId;
    const error=b.closest('.delete-confirm').querySelector('.form-error');
    error.textContent='';
    try{await api('briefings/delete-edition',{id,editionId});}
    catch(err){error.textContent=uiMessage(err);return;}
    if(b.isConnected)$('#modal').close();
    await load();
    if(page==='report'&&activeBriefing===id&&(deletingCurrent||!taskEditions(id).length)){
     if(briefingTasks().some(t=>t.id===id)){
      const remaining=taskEditions(id);
      const sameDay=remaining.some(r=>r.kind==='delta'&&r.date===report?.date);
      openBriefing(id,'',activeKind,sameDay?report.date:'');
     }
     else openBriefing();
    }else render();
    toast('Edition deleted');
   });
   return;
  }
  if(b.dataset.deleteBriefing){
   const task=briefingTasks().find(t=>t.id===b.dataset.deleteBriefing);
   if(!task)return;
   openDeletionDialog('briefing',task);
   return;
  }
  if(b.dataset.confirmBriefingDelete){
   await guarded(b,async()=>{
    const message=await confirmDeletion(b,'briefings/delete',b.dataset.confirmBriefingDelete);
    if(!message)return;
    $('#modal').close();await load();openBriefing();toast(message);
   });
   return;
  }
  if(b.dataset.briefKind){openBriefing(activeBriefing,'',b.dataset.briefKind);document.getElementById(b.id)?.focus({preventScroll:true});return;}
  if(b.dataset.briefingOpen){
   const switching=b.closest('.brief-version');
   openBriefing(b.dataset.briefingOpen,b.dataset.edition,b.dataset.edition===''?activeKind:'full',b.dataset.edition===''?activeDay:'');
   if(switching)$('#brief-version-trigger')?.focus({preventScroll:true});
   return;
  }
  if(b.dataset.go==='report'){openBriefing();return;}
  if(b.dataset.go){
   const fromFeed=page==='earth'&&b.closest('.monitor-news');
   const scope=fromFeed?radarProjects:contextProject();
   go(b.dataset.go,fromFeed&&$('[data-layer=saved]')?.checked?'saved':'all',b.dataset.go==='inbox'&&!b.closest('.press-nav')?scope:'');
   return;
  }
  if(b.dataset.loadArticle){highlight='';await fetchArticle(b.dataset.loadArticle,true);return;}
  if(b.hasAttribute('data-inbox-chat')){openChat(hasInboxFilters()?'inbox':subscriptionFilter?'project:'+subscriptionFilter:'all');return;}
  if(b.dataset.chat){openChat(b.dataset.chat);return;}
  if(b.dataset.chatDoc){openChat('single',[b.dataset.chatDoc]);return;}
  if(b.dataset.readFilter){
   readFilter=b.dataset.readFilter;
   history.replaceState(null,'',inboxHash(readFilter));
   selected.clear();restoreInboxDraft();searchResults=null;render();if(q)runSearch();return;
  }
  if(b.hasAttribute('data-failed-articles')){showFailedArticles(b.dataset.failedArticles);return;}
  if(b.dataset.excludeFailed){await excludeFailed(b);return;}
  if(b.dataset.deleteDoc){await deleteInboxStories(new Set([b.dataset.deleteDoc]));return;}
  if(b.dataset.action==='delete-selected'){
   const visible=new Set(coverageStories(inboxList()).filter(d=>selected.has(d.id)).map(d=>d.id));
   if(visible.size===selected.size)await deleteInboxStories(visible);
   return;
  }
  if(b.dataset.save){await toggleSave(b.dataset.save);return;}
  if(b.dataset.summaryRetry){await api('documents/summary-retry',{id:b.dataset.summaryRetry});reader=await api('document?id='+encodeURIComponent(b.dataset.summaryRetry));renderReader();return;}
  if(b.dataset.copyCite){await navigator.clipboard.writeText(`${location.origin}/#doc=${reader.id}&p=${b.dataset.copyCite}`);toast('Source passage link copied');return;}
  if(b.dataset.chatFill){$('#chat-query').value=b.dataset.chatFill;$('#chat-query').focus();return;}
  if(b.dataset.exportChat!==undefined){const m=chatTurns[Number(b.dataset.exportChat)];exportResult(m.search?{text:m.results.map(r=>r.title+' ['+r.number+']').join('\n\n'),citations:m.results}:m,'Chat research');return;}
  const a=b.dataset.action;

  if(a==='toggle-source-index'){const expanded=b.getAttribute('aria-expanded')!=='true';b.setAttribute('aria-expanded',String(expanded));b.closest('.original-paragraphs').classList.toggle('show-source-index',expanded);}
  if(a==='close-modal')$('#modal').close();
  if(a==='close-reader')$('#reader').close();
  if(a==='resume-chat'){resumeChat();return;}
  if(a==='close-chat'){closeChat();return;}
  if(a==='chat-history'){rememberChat();historyOpen=true;chatStorageMessage='';renderChat();await refreshChatHistory();if(historyOpen)$('[data-action=chat-back]')?.focus();return;}
  if(a==='refresh-chats'){chatStorageMessage='';await refreshChatHistory();return;}
  if(a==='retry-chat-save'){if(await chatStorage.flush()&&historyOpen)await refreshChatHistory();return;}
  if(a==='retry-chat-import'){await migrateChats();updateChatStorageStatus();if(historyOpen)await refreshChatHistory();return;}
  if(b.dataset.deleteChat){const chat=conversations.get(b.dataset.deleteChat);if(chat)await deleteChat(chat);return;}
  if(a==='chat-back'){activateChat(activeChat);showChat();return;}
  if(a==='running-chat'){rememberChat();activateChat(pendingChat);showChat();return;}
  if(a==='new-chat'){activateChat(beginChat(chatScope));showChat();return;}
  if(b.dataset.conversation){const chat=conversations.get(b.dataset.conversation);if(chat){activateChat(chat);showChat();}return;}
  if(a==='stop-chat')chatController?.abort();
  if(a==='import-file')openFileImport();
  if(a==='add-source')projectEditor();
  if(b.hasAttribute('data-storage-retry')){
   const options=await api('storage');
   const active=options.offline?await api('storage',{action:'retry',id:options.id}):options;
   if(active.libraryId===db.storage?.libraryId)db.storage=active;
   if(chatStorage?.unsaved&&!await flushChatStorage())return toast('Please save pending chats first.');
   location.reload();return;
  }
  if(b.dataset.storageAction){
   await guarded(b,()=>storageAction(b,{id:db.storage.id,api,ic,openModal,flush:flushChatStorage,toast}));
   return;
  }
  if(a==='edit-llm')openConnection('llm');
  if(a==='edit-jev')openJevEditor();
  if(a==='dismiss-stop'){
   const {storage,attempt}=b.dataset;
   dismissedStops.set(storage,attempt);
   try{localStorage.setItem(storage,attempt);}catch{}
   b.closest('.brief-stopped').remove();
   $('.brief-reading')?.focus({preventScroll:true});
   return;
  }
  if(a==='all-briefings'){openBriefing();return;}
  if(a==='sort-briefings'){
   oldestBriefingFirst=!oldestBriefingFirst;
   render();$('[data-action="sort-briefings"]')?.focus({preventScroll:true});return;
  }
  if(a==='new-briefing'){showBriefingForm(null,page==='inbox'?[...selected]:[]);return;}
  if(a==='rename-briefing'){
   const task=briefingTasks().find(t=>t.id===(b.dataset.task||activeBriefing));
   if(!task)return;
   openModal('rename-briefing',`<form id="briefing-rename-form" data-task="${e(task.id)}"><label class="field">Briefing name<input name="name" value="${e(task.name)}" maxlength="150" required></label><p class="form-error" role="alert"></p><footer class="dialog-footer"><button type="button" class="btn secondary" data-action="close-modal">Cancel</button><button class="btn primary" type="submit">Save</button></footer></form>`,'Rename briefing');
   const field=$('#briefing-rename-form').elements.name;
   field.focus();field.select();return;
  }
  if(a==='start-tracking'||b.dataset.trackingCommand){
   const task=briefingTasks().find(t=>t.id===activeBriefing);
   if(task&&!task.legacy){
    if(a==='start-tracking')showBriefingForm(task,task.documentIds||[],null,true);
    else confirmTracking(task,b.dataset.trackingCommand);
   }
   return;
  }
  if(a==='briefing-schedule'){const t=briefingTasks().find(t=>t.id===activeBriefing);if(t.legacy)scheduleModal();else showBriefingForm(t);return;}
  if(a==='control-briefing'){
   const action=b.dataset.command,id=activeBriefing,jobId=b.dataset.run;
   if(action==='stop'&&!window.confirm('Stop this run and discard its draft? Published briefings and schedule settings will be kept.'))return;
   await guarded(b,async()=>{
    try{await api('briefings/control',{id,jobId,action});}
    finally{await load();render();}
   });
   return;
  }
  if(a==='run-briefing'||a==='retry-briefing'){
   const task=briefingTasks().find(t=>t.id===activeBriefing),date=selectedReport(task)?.date||today();
   if(!task.legacy&&a==='run-briefing'){showRegeneration(task,selectedReport(task));return;}
   await guarded(b,async()=>{
    if(task.legacy)await api('reports/generate',{projectId:task.projectId||'',templateId:task.templateId,date,freshWrite:true});
    else await api('briefings/run',{id:task.id,retry:true});
    clearBriefingFailure(task.id);
    await load();
    const target=task.pendingRun||{kind:task.lastKind,date:task.lastAttemptDate};
    if(page==='report'&&activeBriefing===task.id)openBriefing(task.id,'',target.kind,target.date);
   });
   return;
  }
  if(b.dataset.templateKind){templateManager(b.dataset.templateKind);return;}
  if(b.dataset.templateCopy){templateModal({id:b.dataset.templateCopy,copy:true,fromManager:true});return;}
  if(a==='manage-templates')templateManager();
  if(a==='new-template')templateModal({fresh:true,fromManager:true});
  if(a==='edit-template')templateModal();
  if(b.dataset.templateEdit)templateModal({id:b.dataset.templateEdit,fromManager:true});
  if(b.dataset.templateDelete)confirmTemplateDelete(b.dataset.templateDelete);
  if(a==='export-report')exportResult(selectedReport(),briefingTasks().find(t=>t.id===activeBriefing).name+' '+selectedReport().date);

  if(b.hasAttribute('data-retry-incomplete')){await retryIncomplete(b);return;}
  if(b.id==='inbox-progress'){
   coverageOpen=!coverageOpen;
   b.setAttribute('aria-expanded',String(coverageOpen));
   $('#inbox-coverage').hidden=!coverageOpen;
   return;
  }
  if(a==='clear-selection'){selected.clear();saveInboxDraft();render();}
  if(a==='toggle-filters'){
   filtersOpen=!filtersOpen;
   $('#more-filters').hidden=!filtersOpen;
   b.setAttribute('aria-expanded',String(filtersOpen));
   return;
  }
  if(a==='clear-filters'){publisherFilter='';setInboxProjects([]);smartLabel='';q='';from='';to='';readFilter='all';history.replaceState(null,'',inboxHash(readFilter));selected.clear();saveInboxDraft();searchResults=null;searchSeq++;render();}
  if(a==='save-selection'){for(const id of selected)await api('documents/update',{id,saved:true});await load();render();toast('Selected stories saved');}
 }catch(err){toast(err.message);}
});
document.addEventListener('submit',async event=>{
 event.preventDefault();const form=event.target,submit=event.submitter||form.querySelector('[type=submit]'),error=form.querySelector('.form-error');if(error)error.textContent='';
 try{
  if(form.hasAttribute('data-query-scope')){
   if(chatBusy){openChat();return;}
   const scope=form.dataset.queryScope,question=form.elements.question.value.trim();
   openChat(scope,scope==='single'?[form.dataset.queryKey]:[]);
   if(question&&$('#chat').open){
    $('#chat-query').value=question;form.elements.question.value='';await sendChat();
   }
   return;
  }
  if(form.id==='rule-feedback'){await guarded(submit,async()=>{await api('projects/apply-rule',{id:form.dataset.project,revision:Number(form.dataset.revision),rule:form.elements.rule.value,consent:true});await load();$('#modal').close();render();});return;}
  if(form.id==='project-form'){
   const step=Number(form.dataset.step),payload=projectUI.readDraft(form);
   if(step===0&&!payload.name){form.elements.name.focus();throw new Error('Enter a project name.');}
   if(step===1){
    const custom=form.querySelector('[data-source-panel="custom"]'),input=custom.querySelector('[data-url-input]');
    if(input.readOnly)return;
    if(input.value.trim()){
     if(custom.hidden)form.querySelector('[data-source-tab="custom"]').click();
     const status=custom.querySelector('[data-url-status]');
     if(!status.textContent)status.textContent='Check or remove the pending URLs first.';
     input.focus();return;
    }
   }
   if(step===1&&!(payload.spec.feeds.length||payload.spec.sites.length))throw new Error('Choose at least one channel');
   if(step===1&&['feeds','sites'].some(name=>form.querySelectorAll('.custom-source input[name="'+name+'"]').length>40))throw new Error('Each project supports up to 40 custom RSS feeds and 40 custom websites.');
   if(step===1)for(const v of [...payload.spec.feeds,...payload.spec.sites]){let valid=false;try{valid=['http:','https:'].includes(new URL(v).protocol);}catch{}if(!valid)throw new Error('Enter a complete HTTP or HTTPS URL');}
   if(step===2&&!payload.spec.keywords){
    form.elements.keywords.focus();
    throw new Error('Enter keywords or a specific request.');
   }
   if(step<2){projectUI.step(form,step+1);localize(form);return;}
   if(!form.reportValidity())return;
   await guarded(submit,async()=>{if(!payload.id)payload.requestId=form.dataset.request||=crypto.randomUUID();if(form.dataset.profile)payload.profileId=form.dataset.profile;if(payload.id)payload.prompt=projects().find(p=>p.id===payload.id)?.prompt||'';const project=await api('projects/save',payload);if($('#modal').open)$('#modal').close();await load();viewProject(project.id);});return;
  }
  await guarded(submit,async()=>{
  const data=Object.fromEntries(new FormData(form));
  if(form.id==='briefing-rename-form'){
   await api('briefings/rename',{id:form.dataset.task,name:data.name});
   await load();$('#modal').close();render();
   ($('.brief-rename')||$('.brief-list-more[data-task="'+CSS.escape(form.dataset.task)+'"] summary'))?.focus({preventScroll:true});return;
  }
  if(form.id==='briefing-form'){
   const id=form.dataset.task,start=form.dataset.start==='true',f=form.elements;
   const task=briefingTasks().find(t=>t.id===id);
   if(form.querySelector('.brief-project-picker')){
    data.projectIds=selectedBriefingProjects(form);
    if(!data.projectIds)throw new Error('Select at least one project or all projects.');
   }
   const tracking=start||!!task?.schedule||!!f.recurring?.checked;
   const schedule=tracking?{frequency:f.frequency?.value||'daily',time:f.time.value}:null;
   const timeZone=tracking?f.timeZone.value:task?.timeZone||db.preferences.timeZone;
   const rebuild=start||!id||!form.querySelector('[data-rebuild]').hidden;
   const result=await api(id?'briefings/schedule':'briefings/create',{...data,id,schedule,timeZone,startTracking:start,requestId:form.dataset.request,documentIds:form.briefingDocIds});
   await load();$('#modal').close();
   if(rebuild)openBriefing(result.id);
   else openBriefing(id,activeEdition,activeKind,activeDay);
   if(id)toast('Saved');
   return;
  }
  if(form.id==='brief-regenerate'){
   const {task:id,kind,edition,date}=form.dataset;
   await api('briefings/run',{...data,id,kind,editionId:kind==='delta'?edition:undefined});
   clearBriefingFailure(id);
   await load();$('#modal').close();openBriefing(id,'',kind,date);return;
  }
  if(form.id==='brief-tracking-form'){
   const {task:id,command:action}=form.dataset;
   await api('briefings/tracking',{id,action});
   await load();$('#modal').close();
   if(action==='resume')openBriefing(id);else render();
   return;
  }
  if(form.id==='schedule-form'){
   await api('templates/schedule',{...data,id:form.dataset.id,enabled:form.elements.enabled.checked});
   await load();$('#modal').close();render();toast('Template settings saved');return;
  }
  if(form.id==='template-form'){
   const t=await api('templates/save',{...data,id:form.dataset.id||undefined,baseId:form.dataset.base||undefined});
   await load();render();if(form.dataset.manager==='true')templateManager(t.kind);else $('#modal').close();toast('Template saved. The next edition will use the new prompt.');
  }
  if(form.id==='template-delete-form'){
   await api('templates/delete',{id:form.dataset.id});await load();render();templateManager();toast('Template deleted');
  }
  if(form.id==='file-import'){const file=new FormData(form).get('file');if(!file?.size||file.size>8_000_000)throw new Error('Choose a file up to 8 MB');const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);});await api('import',{name:file.name,base64,title:data.title,publishedAt:data.publishedAt});await load();$('#modal').close();go('inbox');}
  if(form.id==='chat-form')await sendChat();
 });}catch(err){if(error)error.textContent=uiMessage(err);else toast(err.message);}
});
document.addEventListener('change',async event=>{const t=event.target;try{
 if(t.form?.id==='project-form'){
  projectUI.refreshSources(t.form);
 }
 if(t.hasAttribute('data-map-project')){
  const ids=t.value?$$('[data-map-project]:checked').map(input=>input.value).filter(Boolean):[];
  selectRadarProjects(ids,t);return;
 }
 if(t.id==='citations-toggle'){citationsOn=t.checked;localStorage.setItem('news-desk-citations',citationsOn?'on':'off');render();}
 if(['inbox-subscription','inbox-smart-label','inbox-publisher'].includes(t.id)){if(t.id==='inbox-publisher')publisherFilter=t.value;if(t.id==='inbox-subscription'){setInboxProjects(t.value?[t.value]:[]);smartLabel='';selected.clear();history.replaceState(null,'',inboxHash(readFilter));}if(t.id==='inbox-smart-label')smartLabel=t.value;if(t.id==='inbox-subscription')restoreInboxDraft();saveInboxDraft();render();if(q)runSearch();}
 if(t.id==='inbox-from'||t.id==='inbox-to'){if(t.id==='inbox-from')from=t.value;else to=t.value;saveInboxDraft();render();if(q)runSearch();}
 if(t.id==='inbox-select-all'){
  for(const story of coverageStories(inboxList()))if(t.checked)selected.add(story.id);else selected.delete(story.id);
  saveInboxDraft();render();
 }
 if(t.dataset.selectDoc){if(t.checked)selected.add(t.dataset.selectDoc);else selected.delete(t.dataset.selectDoc);saveInboxDraft();render();}
 if(t.id==='chat-scope')openChat(t.value);
 if(t.name==='interests')t.parentElement.classList.toggle('chosen',t.checked);
 }catch(err){toast(err.message);}});
const chatDialog=$('#chat');
function closeChat(){rememberChat();chatDialog.close();}
chatDialog.addEventListener('cancel',rememberChat);
// Older browsers lack native dialog light dismissal. A drag out of the panel is not a backdrop click.
if(!('closedBy' in chatDialog)){
 let startedOutside=false;
 const onBackdrop=event=>event.target===chatDialog&&event.clientX<chatDialog.getBoundingClientRect().left;
 chatDialog.addEventListener('pointerdown',event=>{startedOutside=onBackdrop(event);});
 chatDialog.addEventListener('pointercancel',()=>{startedOutside=false;});
 chatDialog.addEventListener('click',event=>{
  if(startedOutside&&onBackdrop(event))closeChat();
  startedOutside=false;
 });
}
document.addEventListener('input',event=>{
 if(event.target.id!=='chat-query'||!activeChat)return;
 const chat=activeChat;chat.draft=event.target.value;
 chat.updated=Date.now();
 clearTimeout(chatDraftTimer);chatDraftTimer=setTimeout(()=>saveChat(chat),250);
});
let chatDraftTimer;
window.addEventListener('pagehide',rememberChat);
document.addEventListener('visibilitychange',()=>{if(chatStorage&&document.hidden)rememberChat();});
window.addEventListener('beforeunload',event=>{
 if(!chatStorage)return;
 rememberChat();
 if(chatStorage.unsaved||chatStorageBusy||chatBusy){event.preventDefault();event.returnValue=true;}
});
$('#reader').addEventListener('close',returnFromReader);
document.addEventListener('error',event=>{if(event.target.matches?.('.map-story-image'))event.target.hidden=true;if(event.target.matches?.('.news-thumbnail img'))event.target.closest('button').hidden=true;if(event.target.matches?.('.article-figure img'))event.target.closest('figure').classList.add('image-failed');},true);
document.addEventListener('input',event=>{
 const t=event.target,f=t.form;
 if(f?.id!=='project-form'||t.type==='checkbox'||t.type==='radio')return;
 if(t.name==='keywords'&&t.value.trim())f.querySelector('.form-error').textContent='';
 if(t.hasAttribute('data-url-input'))f.querySelector('[data-url-status]').textContent='';
 projectUI.refreshSources(f);
});
document.addEventListener('input',event=>{
 if(event.target.id!=='inbox-search')return;
 if(q!==event.target.value)selected.clear();
 q=event.target.value;searchSeq++;saveInboxDraft();
 searchResults=null;clearTimeout(searchTimer);renderInboxResults();
 if(q)searchTimer=setTimeout(runSearch,60);
});
document.addEventListener('keydown',event=>{if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'&&chatStorage&&!storageInterrupted){event.preventDefault();if(!$('#chat').open)openChat(defaultChatScope());else $('#chat-query')?.focus();}if((event.metaKey||event.ctrlKey)&&event.key==='Enter'&&$('#chat').open){event.preventDefault();sendChat();}});
async function openHash(){const p=new URLSearchParams(location.hash.slice(1)),view=p.get('view');if(['projects','subscriptions','sources'].includes(view)){const id=p.get('project');if(id&&projects().some(x=>x.id===id))viewProject(id);else go('sources');return;}if(['smart-settings','models','jev','storage'].includes(view)){go(view);return;}if(view==='inbox'){const ids=[...new Set(p.getAll('project'))].filter(id=>projects().some(x=>x.id===id));go(view,p.get('filter'),ids);return;}if(view==='report'){openBriefing(p.get('task')||'',p.get('edition')||'',p.get('kind'),p.get('date'));return;}if(['favorites','settings'].includes(view)){go(view);return;}if(['earth','map'].includes(p.get('view'))){if(page!=='earth')go('earth');return;}if(p.get('doc'))await openReader(p.get('doc'),p.get('p')||'');else if(!view&&page!=='earth')go('earth');}
document.addEventListener('toggle',event=>{
 if(event.target.id==='backup-history'&&event.target.open)void loadHistory(event.target,api,ic);
},true);
window.addEventListener('hashchange',()=>openHash().catch(err=>toast(err.message)));
// Counter ticks update their own row. A new or completed run changes the page structure.
function projectSnapshot(){return JSON.stringify(db.smartSubscriptions||[],(key,value)=>key==='currentRun'?value?.id:value);}
function newsSnapshot(){
 return db.documents.map(d=>[d.id,d.read,d.saved,d.deletedAt,d.fullTextId,d.fullTextState,d.knowledgeReady,d.publishedAt,d.collectedAt,Object.keys(d.smartMatches||{}).join(',')].join(':')).join()+db.sources.map(s=>s.status+':'+s.lastSync).join();
}
// Preserve the open search excerpts and the disclosure button's focus during polling.
function refreshSummaryStates(previous){
 if(previous===db.documents)return false;
 let readerChanged=false,inboxChanged=false;
 db.documents.forEach((doc,index)=>{
  const prior=previous[index];
  if(prior?.summaryState===doc.summaryState&&prior?.summaryPreview===doc.summaryPreview)return;
  if(reader?.id===doc.id)readerChanged=true;
  if(page!=='inbox'||doc.readerOnly)return;
  inboxChanged=true;
  const label=$('[data-summary-for="'+CSS.escape(doc.id)+'"]');
  if(label){
   label.dataset.state=doc.summaryState;
   label.textContent=summaryLabels[doc.summaryState];
   localize(label);
   const body=label.closest('.news-story-body');
   if(body&&prior?.summaryPreview!==doc.summaryPreview){
    body.querySelector('.news-excerpt')?.remove();
    if(doc.summaryPreview){
     const matches=body.querySelector('.search-matches');
     (matches||body).insertAdjacentHTML(matches?'beforebegin':'beforeend',inboxSummary(doc,q?inboxHighlighter(q,inboxSearchTerms):e));
    }
   }
  }
 });
 if(inboxChanged){
  const button=$('#inbox-progress');
  const progress=button&&projectUI.inboxProgress(coverageStories(inboxList()),db.summaryProcessed);
  if(progress){
   button.dataset.tone=progress.tone;
   button.querySelector('[role=status]').innerHTML=progressLabel(progress);
   $('#inbox-coverage').innerHTML=progress.details;
   localize($('#inbox-overview'));
  }
 }
 return readerChanged;
}
async function poll(){if(storageInterrupted||polling)return;polling=true;try{
 const oldSmart=projectSnapshot(),oldNews=newsSnapshot(),previous=db.documents;
 await load(true);paintModelLamp();void checkModelConnection();
 const newsChanged=previous!==db.documents&&oldNews!==newsSnapshot();
 const readerSummaryChanged=!newsChanged&&refreshSummaryStates(previous);
 const sig=JSON.stringify([db.jobs.map(j=>[j.id,j.status]),(db.briefingTasks||[]).map(t=>[t.id,t.status,briefUI.trackingState(t),t.nextRunAt,t.error])]),reports=db.reports.map(r=>r.id).join();
 for(const j of db.jobs){for(const el of $$('[data-job-id="'+j.id+'"]')){
  el.textContent=j.kind==='report'?briefingProgress(j):uiMessage(j.progress,'Working');
  const panel=el.closest('.job-panel');
  if(j.kind==='report'&&panel){
   for(const [selector,html] of [['.brief-coverage',storyCoverage(j.coverage)],['.brief-stages',briefingStages(j)]]){
    const row=panel.querySelector(selector);
    if(row&&row.dataset.snapshot!==html){row.innerHTML=html;row.dataset.snapshot=html;}
   }
  }
 }if(j.status==='failed'&&!notifiedJobs.has(j.id)){
   const taskId=j.kind==='report'?j.taskId:'';
   const task=taskId&&db.briefingTasks?.find(t=>t.id===taskId);
   if(!task||task.error===j.error&&['failed','interrupted'].includes(task.status))toast(j.error,taskId);
   notifiedJobs.add(j.id);
  }}
 const project=page==='sources'&&projects().find(p=>p.id===activeProject);
 const live=project?.currentRun&&$('[data-current-run="'+project.currentRun.id+'"]');
 if(live&&refreshLiveRun(live,db,project))localize(live);
 for(const panel of $$('[data-task-status]')){
  const html=projectUI.taskStatus(db,panel.dataset.taskProject,panel.dataset.taskStatus==='collection');
  if(panel.dataset.lastStatus!==html){panel.innerHTML=html;panel.dataset.lastStatus=html;}
 }
 const smartChanged=oldSmart!==projectSnapshot();
 if(sig!==lastJobSig||reports!==lastReportSig||newsChanged||smartChanged){
  if(reports!==lastReportSig)refreshMapSummary?.();
  lastJobSig=sig;lastReportSig=reports;
  if(page==='report'||((newsChanged||smartChanged)&&['inbox','sources'].includes(page))){render();if(q)runSearch();}
 }else if(!readerSummaryChanged)return;
 if(reader&&$('#reader').open){
  const readingId=reader.id;
  const fresh=await api('document?id='+readingId);
  if(reader?.id===readingId){reader=fresh;renderReader();}
 }
 }catch{}finally{polling=false;}}
initLanguage();
try{
 await load();

 chatStorage=new ChatStorage(api,{onFailureChange:updateChatStorageStatus,onBranch(chat,oldId){
  conversations.delete(oldId);conversations.set(chat.id,chat);
  if(chat===activeChat)rememberChatPosition(chat);
 }});
 await migrateChats();
 try{for(const chat of await chatStorage.load())conversations.set(chat.id,chat);}
 catch{toast('Could not load chats. Please try again.');}
 // Migrate a previously configured single model without dropping existing sources or news.
 if((db.storage?.libraryId||'default')==='default'&&!db.profiles.length){let old;try{old=JSON.parse(localStorage.getItem('news-desk-model'));}catch{}if(old?.model&&old?.baseURL){await api('profiles/save',{...old,name:'Existing model connection',isDefault:true,apiKey:sessionStorage.getItem('news-desk-key:'+old.baseURL)||''});await load();}}
 render();void checkModelConnection();await openHash();reopenCreationForm();await reopenReading();setInterval(poll,2500);setInterval(refreshBriefingClock,1000);
}catch(err){if(!storageInterrupted)$('#app').innerHTML=empty('warning-circle','Newsroom could not load',e(uiMessage(err))+' Check that the local service is running, then reload the page.');}

document.addEventListener('load',event=>{if(event.target.matches?.('.map-story-image')&&event.target.naturalWidth)event.target.hidden=false;},true);
