import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {presets} from '../briefing-presets.mjs';
import {historyView,orderedTemplates,templateOptions,customDates,updateRange,rangeField,deltaTemplateField,updateTrackingFields} from '../public/briefing-ui.js';
import {localize,initLanguage} from '../public/i18n.js';

const templates=presets.map(t=>({...t,builtIn:true})).reverse();
const ids=kind=>orderedTemplates(templates,kind).map(t=>t.id);

function trackingForm(){
 const {document}=parseHTML('<html><body><form><fieldset data-repeat-fields>'+deltaTemplateField(templates,'daily')+'</fieldset></form></body></html>');
 const form=document.querySelector('form'),select=form.querySelector('select');
 // linkedom only implements a getter for select.value.
 Object.defineProperty(select,'value',{value:select.value,writable:true});
 form.elements={templateId:{},deltaTemplateId:select};
 return {form,fields:form.querySelector('fieldset'),match:form.querySelector('.brief-delta-match')};
}

test('changing the full template always selects its recommended update, even after a manual choice',()=>{
 const {form,fields,match}=trackingForm();
 const {templateId,deltaTemplateId}=form.elements;
 assert.deepEqual(ids('full'),['summary','timeline','perspectives','factcheck','default']);
 assert.deepEqual(ids('delta'),['daily','developments','positions','verification','digest']);
 templateId.value='summary';
 updateTrackingFields(form,templates,false);
 assert.equal(fields.hidden,true);
 assert.equal(fields.disabled,true);
 assert.equal(match.hidden,true);
 assert.equal(deltaTemplateId.querySelector('option[label]'),null);
 for(const [index,id] of ids('full').entries()){
  templateId.value=id;
  updateTrackingFields(form,templates,false,templateId);
  updateTrackingFields(form,templates,true,templateId);
  assert.equal(fields.disabled,false);
  assert.equal(deltaTemplateId.value,ids('delta')[index]);
  assert.equal(match.hidden,false);
  assert.equal(match.firstElementChild.textContent,['Daily update','Event progress','Shifts in positions','Fact-check update','Daily digest'][index]);
  assert.equal(match.querySelector('b').textContent,'Recommend');
  assert.equal(deltaTemplateId.querySelector('option[label]').getAttribute('label'),match.firstElementChild.textContent+' · Recommend');
 }
 for(const [index,full] of ids('full').entries()){
  const manual=ids('delta')[(index+1)%5];
  deltaTemplateId.value=manual;
  updateTrackingFields(form,templates,true,deltaTemplateId);
  updateTrackingFields(form,templates,true,{name:'time'});
  assert.equal(deltaTemplateId.value,manual);
  assert.equal(match.hidden,true);
  templateId.value=full;
  updateTrackingFields(form,templates,true,templateId);
  const recommended=ids('delta')[index];
  assert.equal(deltaTemplateId.value,recommended);
  assert.equal(match.hidden,false);
  assert.deepEqual([...deltaTemplateId.querySelectorAll('option[label]')].map(o=>o.value),[recommended]);
 }
});

test('switching to Perspectives while tracking is off replaces a saved Event progress choice when re-enabled',()=>{
 const {form,match}=trackingForm(),{templateId,deltaTemplateId}=form.elements;
 templateId.value='summary';
 deltaTemplateId.value='developments';
 form.dataset.pinnedDelta='true';
 updateTrackingFields(form,templates,true);
 assert.equal(deltaTemplateId.value,'developments');
 updateTrackingFields(form,templates,false);
 templateId.value='perspectives';
 updateTrackingFields(form,templates,false,templateId);
 updateTrackingFields(form,templates,true);
 assert.equal(deltaTemplateId.value,'positions');
 assert.equal(match.hidden,false);
 assert.equal(match.firstElementChild.textContent,'Shifts in positions');
});

test('a saved choice stays selected when the form is refreshed and a missing draft choice falls back to the recommendation',()=>{
 const {form,match}=trackingForm(),{templateId,deltaTemplateId}=form.elements;
 form.dataset.pinnedDelta='true';
 templateId.value='timeline';
 deltaTemplateId.value='positions';
 globalThis.document=form.ownerDocument;globalThis.NodeFilter={SHOW_TEXT:4};
 for(const language of ['en','zh-CN']){
  document.documentElement.lang=language;initLanguage();localize();
  assert.equal(document.documentElement.lang,'en');
  updateTrackingFields(form,templates,true);
  assert.equal(deltaTemplateId.value,'positions');
  assert.equal(match.hidden,true);
  assert.equal(form.querySelector('option[label]').getAttribute('label'),'Event progress · Recommend');
 }
 deltaTemplateId.value='';
 updateTrackingFields(form,templates,true);
 assert.equal(deltaTemplateId.value,'developments');
 assert.equal(match.hidden,false);
 assert.equal(match.firstElementChild.textContent,'Event progress');
});

test('date range controls constrain custom dates and disable them when selecting a rolling period',()=>{
 const {document}=parseHTML('<form>'+rangeField('custom')+customDates({days:'custom',rangeStart:'2026-12-01',rangeEnd:'2026-12-18'})+'</form>');
 const form=document.querySelector('form');
 const fields=form.querySelector('fieldset');
 assert.deepEqual([...document.querySelectorAll('option')].map(o=>o.value),['1','7','14','30','all','custom']);
 form.elements={days:{value:form.querySelector('select').value},rangeStart:form.querySelector('[name=rangeStart]'),rangeEnd:form.querySelector('[name=rangeEnd]')};
 updateRange(form);
 assert.equal(fields.disabled,false);
 assert.equal(form.elements.rangeStart.max,'2026-12-18');
 assert.equal(form.elements.rangeEnd.min,'2026-12-01');
 form.elements.days.value='all';
 updateRange(form);
 assert.equal(fields.disabled,true);
 assert.equal(fields.hidden,true);
});

test('a pending daily update hides only the pending date, never another date or an explicit edition',()=>{
 const reports=[{id:'early',kind:'delta',date:'2026-12-17'},{id:'full'},{id:'late',kind:'delta',date:'2026-12-18'}];
 const view=selection=>historyView(reports,selection,'delta','2026-12-19');
 assert.equal(view({kind:'delta'}).report,undefined);
 assert.equal(view({kind:'delta'}).day,'2026-12-19');
 assert.equal(view({kind:'delta',date:'2026-12-17'}).report.id,'early');
 assert.equal(view({kind:'delta',edition:'full'}).report.id,'full');
 assert.equal(view({edition:'late'}).report.id,'late');
 assert.equal(view({edition:'missing'}).report,undefined);
 assert.equal(historyView(reports,{kind:'delta',date:'2026-12-31'}).report.id,'late');
});

test('English presets preserve user text and the archived option when a live prompt changes',()=>{
 const custom={id:'mine',kind:'delta',name:'每日简讯'};
 const archived={templateId:'daily',templateName:'Old <name>'};
 const html=templateOptions([...templates,custom],'delta','daily',archived);
 const {document}=parseHTML('<html><body><select>'+html+'</select></body></html>');
 globalThis.document=document;globalThis.NodeFilter={SHOW_TEXT:4};
 localize();
 assert.equal(document.querySelector('[value=mine]').textContent,'每日简讯');
 assert.equal(document.querySelectorAll('[value=daily]').length,1);
 assert.equal(document.querySelector('[value=daily]').textContent,archived.templateName);
 assert.equal(document.querySelector('[value=digest]').textContent,'Daily digest');
 assert.equal(document.querySelector('[value=summary]'),null);
 document.documentElement.lang='zh-CN';initLanguage();localize();
 assert.equal(document.querySelector('[value=digest]').textContent,'Daily digest');
});
