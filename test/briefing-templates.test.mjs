import test from 'node:test';
import assert from 'node:assert/strict';
import {presets} from '../briefing-presets.mjs';
import {
  migrateTemplates,migrateTaskTemplates,resolveTaskTemplates,
  saveTemplate,deleteTemplate,templateInstructions
} from '../briefing-templates.mjs';

const pairs={summary:'daily',timeline:'developments',perspectives:'positions',factcheck:'verification',default:'digest'};
const schedule={frequency:'daily',time:'08:30',timeZone:'Asia/Shanghai'};
const empty=()=>({preferences:{activeTemplateId:'default',summaryTime:'12:00',timeZone:'UTC'},templates:[],briefingTasks:[],reports:[]});
function fixture(){
  const db=empty();
  migrateTemplates(db);
  return db;
}

test('all ten templates keep bilingual previews but use English-only prompts, headings and evidence rules',()=>{
  const db=fixture();
  assert.equal(db.templates.length,10);
  assert.equal(new Set(db.templates.map(t=>t.prompt)).size,10);
  assert.deepEqual(Object.fromEntries(db.templates.filter(t=>t.kind==='full').map(t=>[t.id,t.recommendedDeltaId])),pairs);
  assert.deepEqual(db.templates.filter(t=>t.kind==='delta').map(t=>t.id),Object.values(pairs));
  for(const t of db.templates){
    assert.ok(t.builtIn&&t.english&&t.question&&t.questionEnglish);
    assert.equal(t.sections.length,t.sectionsEnglish.length);
    assert.ok(t.sections.length>=5);
    const instructions=templateInstructions(t);
    assert.doesNotMatch(t.prompt,/\p{Script=Han}/u,t.id);
    assert.doesNotMatch(instructions,/\p{Script=Han}/u,t.id);
    assert.match(t.prompt,/entire briefing in English/);
    assert.match(instructions,/Write in English only/);
    assert.deepEqual(instructions.split('\n').filter(row=>row.startsWith('## ')).map(row=>row.slice(3)),t.sectionsEnglish);
    assert.match(instructions,/citation \[number\]/);
    if(t.kind==='delta'){
      assert.match(instructions,/new facts, additional details, previously reported findings or corrections/);
      assert.match(instructions,/first reported date/);
      assert.match(instructions,/repeat coverage/);
    }
  }
  assert.match(db.templates.find(t=>t.id==='factcheck').prompt,/partially confirmed, disputed, unverified/);
  assert.match(db.templates.find(t=>t.id==='timeline').prompt,/when they occurred/);
  assert.match(db.templates.find(t=>t.id==='positions').prompt,/actual shifts in position from clarifications and differences in media wording/);
  assert.equal(migrateTemplates(db),false);
});

test('existing Chinese presets refresh without rewriting historical editions or user-authored templates',()=>{
  const db=fixture();
  for(const t of db.templates)t.prompt='旧版指令\n## '+t.sections[0];
  const copy=saveTemplate(db,{baseId:'summary',name:'Custom',prompt:'我的指令'});
  db.reports.push({id:'edition',templateId:'daily',prompt:'旧版指令',text:'历史简报'});
  const archived=structuredClone(db.reports);
  assert.equal(migrateTemplates(db),true);
  assert.deepEqual(db.templates.filter(t=>t.builtIn).map(t=>t.prompt),presets.map(t=>t.prompt));
  assert.equal(copy.prompt,'我的指令');
  assert.deepEqual(db.reports,archived);
  assert.equal(migrateTemplates(db),false);
});

test('all 25 combinations are valid and changing a tracking task’s full template preserves the selected update',()=>{
  const db=fixture();
  for(const [templateId,recommended] of Object.entries(pairs)){
    assert.equal(resolveTaskTemplates(db,{templateId,schedule}).deltaTemplateId,recommended);
    for(const deltaTemplateId of Object.values(pairs)){
      const task=resolveTaskTemplates(db,{templateId,deltaTemplateId,schedule});
      assert.equal(task.templateId,templateId);
      assert.equal(task.deltaTemplateId,deltaTemplateId);
      assert.equal(task.legacyProgress,false);
      const other=templateId==='default'?'summary':'default';
      const changed=resolveTaskTemplates(db,{templateId:other,schedule},{...task,schedule});
      assert.equal(changed.deltaTemplateId,deltaTemplateId);
      assert.equal(changed.templateId,other);
    }
  }
  assert.throws(()=>resolveTaskTemplates(db,{templateId:'daily'}),/完整总结模板/);
  assert.throws(()=>resolveTaskTemplates(db,{templateId:'summary',deltaTemplateId:'summary'}),/增量总结模板/);
  assert.throws(()=>resolveTaskTemplates(db,{templateId:'developments',deltaTemplateId:'daily'}),/完整总结模板/);
});

test('legacy progress callers and changed scope keep an explicit compatibility flag',()=>{
  const db=fixture();
  const legacy=resolveTaskTemplates(db,{templateId:'developments'});
  assert.deepEqual(legacy,{templateId:'timeline',deltaTemplateId:'developments',templateAuto:false,legacyProgress:true});
  assert.equal(resolveTaskTemplates(db,{days:14},legacy).legacyProgress,true);
  assert.equal(resolveTaskTemplates(db,{templateId:'summary'},legacy).legacyProgress,false);
  assert.equal(resolveTaskTemplates(db,{}).templateId,'summary');
  assert.equal(resolveTaskTemplates(db,{schedule}).templateId,'default');
  assert.equal(resolveTaskTemplates(db,{schedule,templateId:'summary'}).templateId,'summary');
});

test('legacy templates migrate once, retain edited text as a custom copy, and leave published reports unchanged',()=>{
  const db=empty();
  db.preferences.activeTemplateId='perspectives';
  db.templates=[
    {id:'default',name:'标准晨报',builtIn:true,prompt:'Morning',schedule:{...schedule,enabled:true}},
    {id:'developments',name:'进展追踪',builtIn:true,prompt:'Compare'},
    {id:'perspectives',name:'多方对照',builtIn:true,prompt:'An edited preset',editedPrompt:true,projectIds:['p1']},
    {id:'custom',name:'Lab',prompt:'Follow the evidence',schedule:{...schedule,enabled:false}}
  ];
  db.briefingTasks=[
    {id:'a',templateId:'default',schedule:null},
    {id:'b',templateId:'developments',schedule:{...schedule}},
    {id:'c',templateId:'perspectives',schedule:null},
    {id:'d',templateId:'custom',schedule:null}
  ];
  const archived={id:'r',templateId:'perspectives',text:'Saved answer [7]',prompt:'An edited preset',citations:[{number:7,docId:'story'}]};
  db.reports=[structuredClone(archived)];
  assert.ok(migrateTemplates(db));
  for(const t of db.briefingTasks)assert.ok(migrateTaskTemplates(db,t));
  const [a,b,c,d]=db.briefingTasks;
  assert.equal(a.templateId,'summary');
  assert.equal(b.templateId,'timeline');
  assert.equal(b.deltaTemplateId,'developments');
  assert.deepEqual(b.schedule,schedule);
  assert.equal(c.templateId,db.preferences.activeTemplateId);
  const edited=db.templates.find(t=>t.id===c.templateId);
  assert.equal(edited.builtIn,false);
  assert.deepEqual(edited.projectIds,['p1']);
  assert.equal(edited.prompt,'An edited preset');
  assert.equal(db.templates.find(t=>t.id==='perspectives').prompt,presets.find(t=>t.id==='perspectives').prompt);
  assert.equal(d.templateId,'custom');
  assert.equal(db.templates.find(t=>t.id==='custom').prompt,'Follow the evidence');
  assert.equal(db.templates.find(t=>t.id==='default').schedule.enabled,true);
  assert.deepEqual(db.reports,[archived]);
  const snapshot=structuredClone(db);
  assert.equal(migrateTemplates(db),false);
  for(const t of db.briefingTasks)assert.equal(migrateTaskTemplates(db,t),false);
  assert.deepEqual(db,snapshot);
});

test('custom copies stay independent, omit task settings, and retain shared delta instructions after editing',()=>{
  const db=fixture();
  db.smartSubscriptions=[{id:'project'}];
  const before=structuredClone(db);
  assert.throws(()=>saveTemplate(db,{id:'timeline',prompt:'replace'}),/复制/);
  assert.throws(()=>saveTemplate(db,{kind:'delta',name:'Missing purpose',prompt:'draft'}),/用途/);
  assert.throws(()=>saveTemplate(db,{kind:'weekly',name:'Wrong',prompt:'draft'}),/类型/);
  assert.throws(()=>saveTemplate(db,{kind:'full',name:'Test',question:'Use',prompt:' '}),/指令/);
  assert.deepEqual(db,before);
  const t=saveTemplate(db,{name:'Daily custom',baseId:'daily',kind:'delta',focus:'unused',projectIds:['project'],schedule,days:7});
  assert.equal(t.prompt,db.templates.find(t=>t.id==='daily').prompt);
  assert.equal(t.kind,'delta');
  assert.equal(t.builtIn,false);
  assert.equal(t.projectIds,undefined);
  assert.equal(t.focus,undefined);
  assert.equal(t.days,undefined);
  assert.equal(t.schedule.enabled,false);
  const copy=structuredClone(t);
  saveTemplate(db,{id:t.id,kind:'delta',question:'Compare changes',prompt:'Write one paragraph.'});
  assert.notEqual(t.prompt,copy.prompt);
  assert.equal(templateInstructions(t).split('\n')[0],'Write one paragraph.');
  assert.match(templateInstructions(t),/previously reported findings/);
  assert.match(templateInstructions(t),/citation \[number\]/);
  assert.match(templateInstructions(t),/Write in English only/);
  assert.equal(migrateTemplates(db),false);
  assert.equal(db.templates.find(v=>v.id==='daily').prompt,copy.prompt);
  assert.equal(db.preferences.activeTemplateId,'default');
});

test('deleting a template blocks concurrent runs, then falls back by kind without changing clocks, memory or history',()=>{
  const db=fixture();
  const full=saveTemplate(db,{baseId:'timeline',name:'Custom timeline'});
  const delta=saveTemplate(db,{baseId:'verification',name:'Custom update'});
  const task={id:'t',templateId:full.id,deltaTemplateId:delta.id,schedule:{...schedule},nextRunAt:'2026-12-20T00:30:00Z',
    lastDeltaAt:'2026-12-19T00:30:00Z',status:'paused',pendingRun:{kind:'delta',templateId:delta.id}};
  db.briefingTasks.push(task);
  db.reports.push({id:'edition',kind:'full',templateId:full.id,templateSnapshot:structuredClone(full),text:'Saved [2]'});
  const before=structuredClone(db);
  assert.throws(()=>deleteTemplate(db,{id:'daily'}),/预设/);
  assert.throws(()=>deleteTemplate(db,{id:delta.id},[{status:'running',kind:'report',taskId:'t'}]),/生成/);
  assert.throws(()=>saveTemplate(db,{id:full.id,kind:'delta'}),/更改类型/);
  assert.deepEqual(db,before);
  deleteTemplate(db,{id:delta.id});
  assert.equal(task.templateId,full.id);
  assert.equal(task.deltaTemplateId,'daily');
  assert.equal(task.pendingRun.templateId,'daily');
  deleteTemplate(db,{id:full.id});
  assert.equal(task.templateId,'summary');
  assert.equal(task.nextRunAt,before.briefingTasks[0].nextRunAt);
  assert.equal(task.lastDeltaAt,before.briefingTasks[0].lastDeltaAt);
  assert.deepEqual(task.schedule,schedule);
  assert.deepEqual(db.reports,before.reports);
  assert.equal(db.preferences.activeTemplateId,'summary');
});
