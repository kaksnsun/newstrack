import {randomUUID} from 'node:crypto';
import {defaultTaskTemplate} from './public/briefing-time.js';
import {presets} from './briefing-presets.mjs';

const commonRules=[
  'Use the template for structure and style only. Write in English only, including headings, tables and quotations. Translate or romanize names as needed. Do not use Chinese characters.',
  'Use Markdown level-two headings. Merge accounts of the same event. Count reprints as one source. Distinguish facts, opinions, allegations, predictions and analysis. Attribute conflicting accounts separately.',
  'Follow each important fact immediately with its original passage citation [number] from this edition. Never renumber citations, invent facts or sources, or fill unsupported sections.'
].join(' ');
const deltaRules=[
  'Compare this period with project facts and prior editions of this task available before the specified cutoff. Cover every relevant article from this period, including repeat coverage.',
  'Classify individual facts as new facts, additional details, previously reported findings or corrections. A single article can contain several categories.',
  'Consolidate repeated findings and cite the current coverage. Where the record allows, give the first reported date, the previous assessment and any substantive change. Even if nothing changed, report the article count and what remains unchanged.',
  'For each correction, explain the earlier finding, the corrected information, its basis and its impact. Treat unresolved conflicts as disagreements. Never use future evidence or reuse citation numbers from earlier editions.'
].join(' ');

export function templateInstructions(template){
  return [template.prompt,commonRules,template.kind==='delta'?deltaRules:''].filter(Boolean).join('\n');
}

function inactiveSchedule(db){
  return {enabled:false,time:db.preferences.summaryTime||'08:00',timeZone:db.preferences.timeZone||'UTC'};
}
const find=(db,id)=>db.templates.find(t=>t.id===id);
const usedBy=(task,id)=>task.templateId===id||task.deltaTemplateId===id;

// Old releases let users edit a built-in prompt in place. Preserve that text
// under a separate ID before syncing the built-in catalog. Published reports
// and their snapshots keep their original IDs.
function keepEditedTemplate(db,template,preset){
  const id=randomUUID();
  const copy={
    id,kind:'full',name:template.name+' · 自定义',question:template.question||template.name,
    prompt:template.prompt,builtIn:false,updatedAt:template.updatedAt||new Date().toISOString(),
    recommendedDeltaId:preset.recommendedDeltaId||preset.id,schedule:inactiveSchedule(db)
  };
  if(template.projectIds)copy.projectIds=template.projectIds;
  db.templates.push(copy);
  for(const task of db.briefingTasks||[]){
    if(task.templateId===template.id)Object.assign(task,{templateId:id,templateAuto:false});
  }
  if(db.preferences.activeTemplateId===template.id)db.preferences.activeTemplateId=id;
  delete template.editedPrompt;
  delete template.projectIds;
}

export function migrateTemplates(db){
  db.templates??=[];
  let changed=false;
  for(const preset of presets){
    let template=find(db,preset.id);
    if(!template){
      db.templates.push({...structuredClone(preset),builtIn:true,schedule:inactiveSchedule(db),updatedAt:new Date().toISOString()});
      changed=true;
      continue;
    }
    if(template.editedPrompt&&template.prompt){
      keepEditedTemplate(db,template,preset);
      changed=true;
    }
    if(!template.builtIn){template.builtIn=true;changed=true;}
    for(const [key,value] of Object.entries(preset)){
      if(template[key]===value||Array.isArray(value)&&JSON.stringify(template[key])===JSON.stringify(value))continue;
      template[key]=structuredClone(value);
      changed=true;
    }
  }
  for(const template of db.templates){
    if(template.builtIn)continue;
    if(!template.kind){template.kind='full';changed=true;}
    if(!template.question){template.question=template.description||template.name;changed=true;}
    if(template.kind==='full'&&!template.recommendedDeltaId){template.recommendedDeltaId='daily';changed=true;}
  }
  if(find(db,db.preferences.activeTemplateId)?.kind==='delta'){
    db.preferences.activeTemplateId=db.preferences.activeTemplateId==='developments'?'timeline':'summary';
    changed=true;
  }
  return changed;
}

export function migrateTaskTemplates(db,task){
  const original=find(db,task.templateId);
  // "developments" used to serve both purposes. Keep it for future updates
  // and use its companion timeline for the full edition.
  const templateAuto=task.templateAuto??(!original||['default','summary'].includes(original.id));
  let templateId=original?.id;
  if(!original||templateAuto&&task.templateAuto===undefined)templateId=defaultTaskTemplate(!!task.schedule);
  else if(original.kind==='delta')templateId=original.id==='developments'?'timeline':'summary';
  const deltaTemplateId=find(db,task.deltaTemplateId)?.kind==='delta'?task.deltaTemplateId:
    original?.kind==='delta'?original.id:find(db,templateId)?.recommendedDeltaId||'daily';
  if(task.templateId===templateId&&task.templateAuto===templateAuto&&task.deltaTemplateId===deltaTemplateId)return false;
  Object.assign(task,{templateId,templateAuto,deltaTemplateId});
  return true;
}

export function resolveTaskTemplates(db,input,task){
  const choice=input.templateId===undefined?(task&&!task.templateAuto?task.templateId:''):input.templateId;
  const schedule=input.schedule===undefined?task?.schedule:input.schedule;
  const templateAuto=choice==='';
  const legacyChoice=choice==='developments'&&input.kind===undefined&&input.deltaTemplateId===undefined;
  const legacyProgress=legacyChoice||!!(task?.legacyProgress&&input.templateId===undefined&&input.deltaTemplateId===undefined);
  const templateId=legacyChoice?'timeline':templateAuto?defaultTaskTemplate(!!schedule):choice;
  const full=find(db,templateId);
  if(!full||full.kind!=='full')throw new Error('请选择完整总结模板');

  const explicit=input.deltaTemplateId;
  const prior=task?.deltaTemplateId;
  // A changed full template must not alter a pairing already used for tracking.
  const keepPair=task?.schedule||['active','paused','ended'].includes(task?.trackingStatus)||task?.templateId===templateId;
  const deltaTemplateId=explicit!==undefined?explicit:
    legacyChoice?'developments':(keepPair&&prior)||full.recommendedDeltaId||'daily';
  if(find(db,deltaTemplateId)?.kind!=='delta')throw new Error('请选择增量总结模板');
  return {templateId,deltaTemplateId,templateAuto,legacyProgress};
}

function required(value,max,error){
  const text=typeof value==='string'?value.trim():'';
  if(!text||text.length>max)throw new Error(error);
  return text;
}

export function saveTemplate(db,input){
  const target=input.id?find(db,input.id):null;
  const base=input.baseId?find(db,input.baseId):null;
  if(input.id&&!target||input.baseId&&!base)throw new Error('模板不存在');
  if(target?.builtIn)throw new Error('请复制预设模板后编辑');
  const kind=input.kind??target?.kind??base?.kind??'full';
  if(!['full','delta'].includes(kind))throw new Error('请选择模板类型');
  if(target&&kind!==target.kind&&(target.schedule?.enabled||db.briefingTasks.some(t=>usedBy(t,target.id)))){
    throw new Error('正在使用的模板不能更改类型');
  }
  const source=target||base;
  const name=required(input.name??source?.name,100,'模板名称须为 1 至 100 个字符');
  const prompt=required(input.prompt??source?.prompt,12000,'总结指令须为 1 至 12000 个字符');
  const question=required(input.question??input.description??source?.question??(input.kind===undefined?name:''),500,'模板用途须为 1 至 500 个字符');
  const template=target||{id:randomUUID(),builtIn:false,schedule:inactiveSchedule(db)};
  Object.assign(template,{name,kind,prompt,question,updatedAt:new Date().toISOString()});
  if(kind==='full')template.recommendedDeltaId=source?.recommendedDeltaId||'daily';
  else {
    delete template.recommendedDeltaId;
    if(db.preferences.activeTemplateId===template.id)db.preferences.activeTemplateId='summary';
  }
  // Legacy clients supplied a scope here. New task templates never own it.
  if(input.kind===undefined&&Array.isArray(input.projectIds)){
    template.projectIds=[...new Set(input.projectIds)].filter(id=>db.smartSubscriptions?.some(p=>p.id===id));
  }
  if(!target){
    db.templates.push(template);
    if(input.kind===undefined&&kind==='full')db.preferences.activeTemplateId=template.id;
  }
  return template;
}

export function deleteTemplate(db,{id},jobs=[]){
  const template=find(db,id);
  if(!template)throw new Error('模板不存在');
  if(template.builtIn)throw new Error('预设模板不能删除');
  const tasks=db.briefingTasks.filter(t=>usedBy(t,id)||t.pendingRun?.templateId===id);
  if(tasks.some(t=>t.status==='running')||
    [...jobs].some(j=>j.kind==='report'&&j.status==='running'&&(j.templateId===id||tasks.some(t=>t.id===j.taskId)))){
    throw new Error('此模板正在生成简报，请稍后再试');
  }
  for(const task of tasks){
    if(task.templateId===id)Object.assign(task,{templateId:'summary',templateAuto:false});
    if(task.deltaTemplateId===id)task.deltaTemplateId='daily';
    if(task.pendingRun?.templateId===id)task.pendingRun.templateId=template.kind==='delta'?'daily':'summary';
  }
  db.templates=db.templates.filter(t=>t!==template);
  if(db.preferences.activeTemplateId===id)db.preferences.activeTemplateId='summary';
  if(db.reportDrafts)db.reportDrafts=db.reportDrafts.filter(d=>d.templateId!==id);
  return {activeTemplateId:db.preferences.activeTemplateId};
}
