import {escapeHTML as e} from './citations.js';
import {translateUI,storyCount} from './i18n.js';

export const kindOf=record=>record?.kind==='delta'?'delta':'full';
export const trackingState=task=>task?.trackingStatus||(task?.schedule&&!task.legacy?'active':'off');
export const trackingLabel=task=>({active:'Ongoing tracking',paused:'Tracking paused',ended:'Tracking ended'})[trackingState(task)]||'One-time';

export function recommendedDelta(templates,fullId){
 const recommended=templates.find(t=>t.id===fullId)?.recommendedDeltaId;
 const available=templates.filter(t=>kindOf(t)==='delta');
 return available.find(t=>t.id===recommended)?.id||available.find(t=>t.id==='daily')?.id||available[0]?.id||'';
}

export function deltaTemplateField(templates,selected){
 return `<label class="field">Incremental briefing template
  <span class="brief-delta-choice">
   <select name="deltaTemplateId" required>${templateOptions(templates,'delta',selected)}</select>
   <span class="brief-delta-match" data-content aria-hidden="true" hidden><span></span><b lang="en">Recommend</b></span>
  </span>
 </label>`;
}

// A manual choice belongs to the current full template, including in a restored draft.
export function updateTrackingFields(form,templates,enabled,target){
 const fields=form.querySelector('[data-repeat-fields]');
 if(!fields)return;
 fields.hidden=fields.disabled=!enabled;
 const {templateId,deltaTemplateId}=form.elements;
 const recommended=recommendedDelta(templates,templateId.value);
 if(target===templateId||!deltaTemplateId.value)delete form.dataset.pinnedDelta;
 else if(target===deltaTemplateId)form.dataset.pinnedDelta='true';
 if(!form.dataset.pinnedDelta&&deltaTemplateId.value!==recommended)deltaTemplateId.value=recommended;
 // The native picker uses plain text. Style the same recommendation inside the closed control.
 const match=fields.querySelector('.brief-delta-match');
 match.hidden=!enabled||!recommended||deltaTemplateId.value!==recommended;
 for(const option of deltaTemplateId.options){
  if(enabled&&option.value===recommended){
   const label=option.textContent+' · Recommend';
   if(option.label!==label)option.setAttribute('label',label);
   if(match.firstElementChild.textContent!==option.textContent)match.firstElementChild.textContent=option.textContent;
  }else if(option.hasAttribute('label'))option.removeAttribute('label');
 }
}
const presetOrder=['summary','timeline','perspectives','factcheck','default','daily','developments','positions','verification','digest'];
export function orderedTemplates(templates,kind){
 const rank=t=>t.builtIn?presetOrder.indexOf(t.id):presetOrder.length;
 return templates.filter(t=>kindOf(t)===kind).sort((a,b)=>rank(a)-rank(b));
}
export function templateOptions(templates,kind,selected,original){
 const available=orderedTemplates(templates,kind);
 const group=(label,items)=>items.length?`<optgroup label="${label}">${items.map(t=>
  `<option value="${e(t.id)}" ${t.id===selected?'selected':''} ${t.builtIn?'':'data-content'}>${e(t.builtIn?t.english||translateUI(t.name):t.name)}</option>`).join('')}</optgroup>`:'';
 // A replay uses its original prompt even if the live template has been edited or deleted.
 const replay=original?.templateId===selected;
 const archived=replay?group('Original template',[{id:selected,name:original.templateSnapshot?.english||translateUI(original.templateName)}]):'';
 const choices=available.filter(t=>!replay||t.id!==selected);
 return archived+group('Preset templates',choices.filter(t=>t.builtIn))+group('My templates',choices.filter(t=>!t.builtIn));
}
const periods=[['1','Today'],['7','Past 7 days'],['14','Past 14 days'],['30','Last 30 days'],['all','All time'],['custom','Custom dates']];
export function rangeField(days){
 const value=String(days||7);
 return `<label class="field">Coverage<select name="days">${periods.map(([id,label])=>
  `<option value="${id}" ${id===value?'selected':''}>${label}</option>`).join('')}</select></label>`;
}
export function customDates({days,rangeStart,rangeEnd}={}){
 return `<fieldset class="brief-form-pair" data-custom-range ${days==='custom'?'':'hidden disabled'}>
  <label class="field">Start date<input type="date" required name="rangeStart" value="${e(rangeStart||'')}"></label>
  <label class="field">End date<input type="date" required name="rangeEnd" value="${e(rangeEnd||'')}"></label>
 </fieldset>`;
}
export function updateRange(form){
 const fields=form.querySelector('[data-custom-range]');
 if(!fields)return;
 const {days,rangeStart,rangeEnd}=form.elements;
 fields.hidden=fields.disabled=days.value!=='custom';
 rangeStart.max=rangeEnd.value;
 rangeEnd.min=rangeStart.value;
}

// Older reports are complete editions. Calendar order must not depend on when
// a user last regenerated a past day. The server returns newest versions first.
export function historyView(reports,{edition='',kind='full',date='',task}={},busyKind='',busyDate=''){
 const explicit=edition&&reports.find(r=>r.id===edition);
 if(explicit)kind=kindOf(explicit);
 const dates=new Map(),full=[];
 for(const r of reports){
  if(kindOf(r)==='full')full.push(r);
  else{
   if(!dates.has(r.date))dates.set(r.date,[]);
   dates.get(r.date).push(r);
  }
 }
 const days=[...dates.keys()].sort().reverse();
 // A replay may be for an older date. Keep the target across reloads, failures
 // and retries. A reader who picked a specific date or edition always wins.
 const runningDay=busyKind==='delta'?busyDate:'';
 const failedRun=['failed','interrupted'].includes(task?.status)?task.pendingRun:null;
 const retryDay=failedRun?.kind==='delta'?failedRun.date:'';
 const completedDay=task?.status==='completed'&&task.lastKind==='delta'&&dates.has(task.lastAttemptDate)?task.lastAttemptDate:'';
 const selectedDay=dates.has(date)||date===runningDay||date===retryDay?date:'';
 const day=kind==='delta'?(explicit?.date||selectedDay||runningDay||retryDay||completedDay||days[0]||''):'';
 const editions=kind==='delta'?dates.get(day)||[]:full;
 const pending=busyKind===kind&&(!runningDay||day===runningDay);
 const report=edition?explicit:pending?undefined:editions[0];
 return {days,dates,editions,report,kind,day,pending,runningDay,retryDay};
}

export function dayPicker({days,dates,day,runningDay,retryDay}){
 const attempt=runningDay||retryDay;
 if(!days.length&&!attempt)return '';
 const rows=days.map(date=>{
  const latest=dates.get(date)[0];
  const count=latest.documentCount||0;
  const label=storyCount(count);
  return `<option value="${e(date)}" ${date===day?'selected':''}>${e(date)} · ${label}</option>`;
 });
 if(attempt&&!dates.has(attempt))rows.unshift(`<option ${attempt===day?'selected':''} value="${e(attempt)}">${e(attempt)}${retryDay?' · Retry':''}</option>`);
 return `<select id="brief-day" aria-label="Update date">${rows.join('')}</select>`;
}

const comparisonTitles={new:'New fact',known:'Previously reported',supplement:'Additional detail',correction:'Correction'};
export function historicalComparisons(report,editions){
 const ids=new Map(editions.map(r=>[r.id,r]));
 const items=report.comparisons?.filter(item=>Object.hasOwn(comparisonTitles,item.type)&&item.text);
 if(!items?.length)return '';
 const rows=items.map(item=>{
  const previous=ids.get(item.previousReportId);
  const link=previous&&previous.id!==report.id?`<button type="button" class="text-btn" data-briefing-open="${e(report.taskId)}" data-edition="${e(previous.id)}"><span>View previous briefing</span> · ${e(previous.date)}</button>`:'';
  const evidence=(docId,paragraphId,label)=>docId?`<button type="button" class="text-btn" data-open="${e(docId)}" data-paragraph="${e(paragraphId||'')}">${label}</button>`:'';
  return `<li><div><strong>${item.disputed?'Disputed claim':comparisonTitles[item.type]}</strong>
   ${item.firstSeen?`<small><span>First reported</span> ${e(String(item.firstSeen).slice(0,10))}</small>`:''}${link}
   ${evidence(item.previousDocId,item.previousParagraphId,'Previous source')}${evidence(item.docId,item.paragraphId,'Current source')}</div>
   ${item.previousText&&item.previousText!==item.text?`<p class="muted"><span>Previously</span> · <span data-content>${e(item.previousText)}</span></p>`:''}
   <p data-content>${e(item.text)}</p></li>`;
 }).join('');
 return `<details class="brief-comparisons"><summary><span>Compare with earlier briefings</span> · ${items.length}</summary><ul>${rows}</ul></details>`;
}
