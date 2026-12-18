import {earthPage} from '../public/earth-page.js';
import {storageRow} from '../public/storage-ui.js';
import * as briefUI from '../public/briefing-ui.js';
import {nextBriefingAt,briefingProjectIds} from '../public/briefing-time.js';
import * as projectUI from '../public/projects-ui.js';
import {summarySource} from '../public/story-summary.js';
import * as smartUI from '../public/smart-ui.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseHTML} from 'linkedom';
import {initLanguage,localize,translateUI,sourceLabel,uiMessage,storyCount,projectLabel} from '../public/i18n.js';
import {escapeHTML,markdown} from '../public/citations.js';
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
function environment(html){const {document,window}=parseHTML('<html lang="zh-CN"><head></head><body>'+html+'</body></html>');globalThis.document=document;globalThis.NodeFilter={SHOW_TEXT:4};return {document,window};}
test('English controls preserve news text, editable values and stored output language',()=>{
 const {document}=environment(`<button>收藏</button><input value="收藏" placeholder="检索标题和新闻正文"><textarea>用户写下：收藏</textarea><div data-content><h1>收藏</h1><p>人工智能</p></div><select id="output"><option value="中文">中文</option><option value="English">English</option></select><div data-content>中文结论 <span data-ui>段落 p12 · 点击定位原文 ↗</span></div>`);
 initLanguage();assert.equal(document.documentElement.lang,'en');assert.equal(document.title,'Newstrack');
 localize();assert.equal(document.querySelector('button').textContent,'Saved');assert.equal(document.querySelector('input').value,'收藏');assert.equal(document.querySelector('textarea').value,'用户写下：收藏');assert.equal(document.querySelector('[data-content] h1').textContent,'收藏');assert.equal(document.querySelector('#output option').value,'中文');assert.equal(document.querySelector('#output option').textContent,'Chinese');assert.match(document.querySelector('[data-ui]').textContent,/Paragraph p12/);
 localize();
 assert.equal(document.querySelector('button').textContent,'Saved');
 assert.equal(document.querySelector('#output option').textContent,'Chinese');
 assert.equal(document.querySelector('input').getAttribute('placeholder'),'Search titles and full text');
});
test('dynamic UI counters translate while arbitrary news paragraphs are never substring-translated',()=>{assert.equal(translateUI('已选择 13 篇新闻','en'),'13 stories selected');assert.equal(translateUI('每天 08:00 自动开始','en'),'Starts daily at 08:00');assert.equal(translateUI('这篇文章说，收藏值得保留的记忆。','en'),'这篇文章说，收藏值得保留的记忆。');});
test('all editorial pages render with content islands, editable forms and working reader controls',async t=>{
 const {document,window}=environment('<div id="app"></div><dialog id="modal"></dialog><dialog id="reader"></dialog><dialog id="chat"></dialog><div id="toast"></div>');
 const fixture={preferences:{completed:true,timeZone:'Asia/Shanghai',summaryTime:'08:00',interests:['人工智能'],interestText:'用户的研究方向',activeTemplateId:'default'},documents:[{id:'doc1',title:'收藏',excerpt:'原始新闻正文，不是界面文字。',topic:'人工智能',sourceName:'来源名称',sourceId:'s1',collectedAt:'2026-11-06T01:00:00Z',publishedAt:'2026-11-06T01:00:00Z',saved:true,read:false}],sources:[{id:'s1',name:'来源名称',type:'file',enabled:true}],profiles:[{id:'m1',name:'模型名称',model:'fixture',baseURL:'http://localhost:1234/v1',isDefault:true}],templates:[{id:'default',name:'每日重点简报',prompt:'请保留这个原始 prompt',builtIn:true}],reports:[],jobs:[],scheduler:{},catalog:[]};
 let source=await readFile(new URL('../public/app.js',import.meta.url),'utf8');source=source.replace(/^import .*;\n/gm,'');source=source.slice(0,source.indexOf('initLanguage();\ntry{'));
 source+='\nchatStorage={failed:new Set(),pending:new Set(),save(){},flush:async()=>true,load:async()=>[]};'; // No live API in the renderer fixture.
 const run=new AsyncFunction('document','window','localStorage','requestAnimationFrame','CSS','e','markdown','localize','initLanguage','fixture','destroyEarth','location','history','projectUI','smartUI', 'smartBadges','smartInboxFilters','subscriptionHub','smartModalBody','smartHistoryBody','smartReaderPanel','sourceLabel','storyCount','projectLabel','uiMessage','translateUI','summarySource','briefUI','nextBriefingAt','briefingProjectIds','storageRow','earthPage','mountEarth','sessionStorage',source+`\ndb=fixture;reportTemplate='default';return {render,go,openHash,scheduleFields,refreshSummaryStates,openBriefing,reopenCreationForm,renderReader,renderChat,conversations,chatFilters,resetChat(){activeChat=null;},openFileImport,templateModal,setReader(value,paragraph=''){reader=value;highlight=paragraph;}};`);
 const location={hash:'',pathname:'/'};
 const session=new Map();
 const sessionStorage={getItem:key=>session.get(key),setItem:(key,value)=>session.set(key,value),removeItem:key=>session.delete(key)};
 initLanguage();const memory=new Map();const storage={getItem(key){return memory.get(key)||null},setItem(key,value){memory.set(key,value)}};const methods=await run(document,{scrollTo(){},addEventListener(){}},storage,()=>{}, {escape:x=>x},escapeHTML,markdown,localize,initLanguage,fixture,()=>{},location,{replaceState(_state,_unused,hash){location.hash=hash;}},projectUI,smartUI,smartUI.smartBadges,smartUI.smartInboxFilters,smartUI.subscriptionHub,smartUI.smartModalBody,smartUI.smartHistoryBody,smartUI.smartReaderPanel,sourceLabel,storyCount,projectLabel,uiMessage,translateUI,summarySource,briefUI,nextBriefingAt,briefingProjectIds,storageRow,earthPage,()=>{},sessionStorage);
 await t.test('first launch opens the map, honors bookmarks and creates projects only on request',async()=>{
  const original={...fixture};
  const modal=document.querySelector('#modal');
  try{
   Object.assign(fixture,{preferences:{...fixture.preferences,completed:false},documents:[],sources:[],profiles:[]});
   methods.render();
   assert.ok(document.querySelector('.press-nav [data-go=earth][aria-current=page]'));
   assert.ok(document.querySelector('.page-earth [data-earth-globe]'));
   assert.equal(document.querySelector('#project-form'),null);
   const key='newstrack-create-form-v1';
   sessionStorage.setItem(key,JSON.stringify({kind:'project-form',hash:'',step:0,name:'',spec:{feeds:[],sites:[]}}));
   methods.reopenCreationForm();
   assert.equal(session.has(key),false);
   assert.equal(document.querySelector('#project-form'),null);
   for(const [view,selector] of [['report','.page-report'],['inbox','.page-inbox'],['projects','.page-sources']]){
    location.hash='#view='+view;
    await methods.openHash();
    assert.ok(document.querySelector(selector),view);
    assert.equal(document.querySelector('#project-form'),null);
   }
   assert.equal(document.querySelector('.project-empty h2').textContent,'No projects yet');
   modal.showModal=()=>modal.open=true;
   document.querySelector('.project-index [data-project-new]').click();
   assert.equal(modal.open,true);
   assert.equal(modal.querySelectorAll('#project-form fieldset').length,3);
   assert.equal(modal.querySelector('[data-ui-language]'),null);
  }finally{
   modal.open=false;modal.innerHTML='';delete modal.showModal;
   Object.assign(fixture,original);
   session.clear();
  }
 });
 await t.test('briefing schedules use the device time zone without a visible zone picker',()=>{
  const deviceZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const otherZone=deviceZone==='Asia/Shanghai'?'America/New_York':'Asia/Shanghai';
  const saved=fixture.preferences.timeZone;
  try{
   fixture.preferences.timeZone=otherZone;
   for(const task of [null,{timeZone:otherZone,schedule:{time:'17:30',timeZone:otherZone}}]){
    const form=document.createElement('form');
    form.innerHTML=methods.scheduleFields(task,'summary',true);
    assert.equal(form.querySelectorAll('select[name=timeZone]').length,0);
    assert.equal(form.querySelector('input[type=hidden][name=timeZone]').value,deviceZone);
    assert.equal(form.querySelector('input[name=time]').value,task?'17:30':'08:00');
    assert.doesNotMatch(form.textContent,/执行时区|Execution time zone/);
   }
  }finally{fixture.preferences.timeZone=saved;}
 });
 // Test the renderer directly; no model requests, real data or browser automation.
 for(const page of ['report','inbox','favorites','sources','settings']){
  methods.go(page);
  assert.equal(document.querySelectorAll('.press-header').length,1,page);
  assert.equal(document.querySelectorAll('main h1').length,1,page);
  assert.equal(document.querySelector('.press-nav-link').textContent,'News map');
  localize();
  assert.equal(document.querySelector('.press-nav-link').textContent,'News map');
  assert.doesNotMatch(document.querySelector('.press-header').textContent,/\p{Script=Han}/u);
  const chrome=document.querySelector('main').cloneNode(true);
  for(const content of chrome.querySelectorAll('[data-content],textarea'))content.remove();
  assert.doesNotMatch(chrome.textContent,/\p{Script=Han}/u,page);
  for(const control of chrome.querySelectorAll('[placeholder]')){
   assert.doesNotMatch(control.getAttribute('placeholder'),/\p{Script=Han}/u,page);
  }
 }
 await t.test('settings and old bookmarks open the model management tab',async()=>{
  for(const hash of ['#view=settings','#view=smart-settings','#view=models']){
   location.hash=hash;
   await methods.openHash();
   assert.equal(location.hash,'#view=models');
   const page=document.querySelector('.page-settings');
   assert.ok(page.querySelector('.settings-tabs [data-go=settings][aria-current=page]'));
   assert.ok(page.querySelector('.settings-tabs [data-go=storage]'));
   assert.equal(page.querySelector('.local-library'),null);
   assert.equal(page.querySelector('h1.sr-only').textContent,'Settings');
   assert.equal(page.querySelector('h1:not(.sr-only)'),null);
   assert.deepEqual([...page.querySelectorAll('.model-card [data-slot-status]')].map(el=>el.dataset.slotStatus),['LLM','JEV']);
   assert.ok(page.querySelector('[data-action=edit-llm]'));
   assert.ok(page.querySelector('[data-action=edit-jev]'));
   assert.equal(page.querySelectorAll('[data-settings-tab],[data-runtime-action],input[name=searchApiKey]').length,0);
   assert.doesNotMatch(page.textContent,/SearXNG|Tavily|Web search|Built-in search|联网搜索|内置搜索/);
  }
 });
 await t.test('data storage has its own bookmark with a folder and collapsed backup history',async()=>{
  fixture.storage={directory:'/Users/test/新闻 & 简报/收藏'};
  location.hash='#view=storage';
  await methods.openHash();
  const page=document.querySelector('.page-settings');
  assert.ok(page.querySelector('.settings-tabs [data-go=storage][aria-current=page]'));
  assert.equal(page.querySelector('.model-card'),null);
  assert.equal(page.querySelector('.library-path [data-content]').textContent,fixture.storage.directory);
  assert.ok(page.querySelector('[data-storage-action=choose]'));
  assert.ok(page.querySelector('#backup-history:not([open]) [data-storage-action=backup]'));
  assert.match(page.textContent,/chats and drafts/);
  localize();
  assert.match(page.textContent,/Backup history/);
  assert.equal(page.querySelector('.library-path [data-content]').textContent,fixture.storage.directory);
  delete fixture.storage;
  methods.go('settings');
 });
 await t.test('briefing list groups the latest edition per task in the display zone, sorts both ways and opens the chosen task',()=>{
  fixture.briefingTasks=[
   {id:'pending',name:'Pending',templateId:'default',status:'failed',lastStartedAt:'2026-12-31T15:59:00Z'},
   {id:'retry',name:'收藏',focus:'开启持续追踪',templateId:'default',status:'paused',timeZone:'America/New_York'},
   {id:'deleted',name:'Old <project>',templateId:'default',projectDeleted:true},
   {id:'undated',name:'Legacy',createdAt:'invalid',status:'waiting'}
  ];
  fixture.reports=[
   {id:'latest',taskId:'retry',templateName:'专题总结',createdAt:'2026-12-31T17:05:00Z',text:'Do not show this excerpt'},
   {id:'earlier',taskId:'deleted',templateName:'进展追踪',createdAt:'2026-12-31T16:01:00Z'},
   {id:'previous',taskId:'retry',templateName:'标准晨报',createdAt:'2026-12-01T13:01:00Z'}
  ];
  const order=()=>[...document.querySelectorAll('[data-briefing-open]')].map(el=>el.dataset.briefingOpen);
  const sort=()=>document.querySelector('[data-action="sort-briefings"]').click();
  methods.openBriefing();
  assert.deepEqual(order(),['retry','deleted','pending','undated']);
  assert.deepEqual([...document.querySelectorAll('.brief-list-day h2 time')].map(el=>el.getAttribute('datetime')),['2027-01-01','2026-12-31']);
  assert.equal(document.querySelector('.brief-list-day .brief-list-kind').textContent,'Topic summary');
  assert.equal(document.querySelector('.brief-list-day li time').textContent,'01:05');
  assert.equal(document.querySelector('[data-briefing-open="deleted"] .brief-list-status').textContent,'Linked project deleted');
  assert.equal(document.querySelector('[data-briefing-open="pending"] .brief-list-status').textContent,'Generation failed');
  assert.doesNotMatch(document.querySelector('main').textContent,/Do not show this excerpt/);
  sort();
  assert.deepEqual(order(),['pending','deleted','retry','undated']);
  sort();
  methods.render();localize();
  assert.equal(document.querySelector('.brief-task-list strong').textContent,'收藏');
  assert.equal(document.querySelector('.brief-list-title small').textContent,'开启持续追踪');
  assert.match(document.querySelector('[data-brief-month]').textContent,/Jan/);
  assert.equal(document.querySelector('.brief-list-status').textContent,'Paused');
  const more=document.querySelector('.brief-list-more');
  assert.equal(more.querySelector('[data-action="rename-briefing"]').dataset.task,'retry');
  assert.equal(more.querySelector('[data-delete-briefing]').dataset.deleteBriefing,'retry');

  document.querySelector('[data-briefing-open="pending"]').click();
  assert.equal(document.querySelector('.brief-rename span').textContent,'Pending');
  fixture.reports=[];fixture.briefingTasks=[];
 });
 // Render the same running briefing before, during and after the retry.
 const job={id:'job',taskId:'task',kind:'report',status:'running',createdAt:new Date().toISOString(),phase:'verify',verification:{done:5,total:6}};
 fixture.briefingTasks=[{id:job.taskId,name:'Trial',templateId:'default',status:'running'}];
 fixture.jobs=[job];
 const status=()=>document.querySelector('.brief-progress-line [role="status"]').textContent;
 methods.openBriefing(job.taskId);
 const reading=document.querySelector('.brief-reading');
 assert.ok(reading.querySelector('.brief-detail-controls .brief-task-head'));
 const back=reading.querySelector('.brief-title-row [data-action="all-briefings"]');
 assert.equal(back.getAttribute('aria-label'),'Back to briefings');
 assert.equal(back.querySelector('img').getAttribute('src'),'/icons/caret-left.svg');
 assert.equal(back.nextElementSibling.tagName,'H1');
 assert.ok(reading.querySelector('.report-toolbar'));
 assert.ok(reading.querySelector('.job-panel'));
 assert.equal(status(),'Citation checks completed · 5 / 6');
 job.citationRetry={section:6,total:6,attempt:1,max:2};
 methods.render();
 assert.equal(status(),'Citation checks completed · 5 / 6 · Retrying section 6 automatically (1/2)');
 job.citationRetry.attempt=2;
 methods.render();
 assert.equal(status(),'Citation checks completed · 5 / 6 · Retrying section 6 automatically (2/2)');
 delete job.citationRetry;job.verification.done=6;
 methods.render();
 assert.equal(status(),'Citation checks completed · 6 / 6');
 delete job.verification;
 job.progress='正在核对简报引用';job.citationRetry={attempt:1,max:2};
 methods.render();
 assert.equal(status(),'Checking briefing citations · Retrying automatically (1/2)');
 methods.render();
 assert.equal(status(),'Checking briefing citations · Retrying automatically (1/2)');

 await t.test('a new briefing hides the previous edition until explicitly opened and follows the selected edition',()=>{
  const first={taskId:job.taskId,id:'first',text:'第一版正文',createdAt:'2026-12-17T13:00:00Z',documentIds:['doc1'],citations:[]};
  const second={...first,id:'second',text:'第二版正文',createdAt:'2026-12-17T15:00:00Z'};
  const task=fixture.briefingTasks[0];
  const body=()=>document.querySelector('.report-content')?.textContent;
  fixture.reports=[first];
  methods.openBriefing(task.id);
  assert.equal(body(),undefined);
  assert.equal(document.querySelector('[data-query-scope="report"]'),null);
  assert.equal(document.querySelector('#brief-edition [aria-current="true"]').dataset.edition,'');
  document.querySelector('#brief-choice-first').click();
  assert.equal(body(),'第一版正文');
  assert.equal(document.querySelector('[data-delete-edition="first"]').disabled,true);
  document.querySelector('#brief-choice-pending').click();
  assert.equal(body(),undefined);
  fixture.jobs=[];task.status='paused';
  methods.render();assert.equal(body(),undefined);
  document.querySelector('#brief-choice-first').click();
  assert.equal(document.querySelector('[data-delete-edition="first"]').disabled,true);
  document.querySelector('#brief-choice-pending').click();
  task.status='completed';fixture.reports.unshift(second);
  methods.render();assert.equal(body(),'第二版正文');
  methods.openBriefing(task.id,first.id);assert.equal(body(),'第一版正文');
  methods.openBriefing(task.id,second.id);assert.equal(body(),'第二版正文');
  methods.openBriefing(task.id,'invalid');assert.equal(body(),undefined);
  assert.equal(document.querySelector('[data-delete-edition="invalid"]'),null);
  assert.equal(document.querySelector('#brief-edition [aria-current]'),null);
  Object.assign(second,{text:first.text,reusedEditionId:first.id});
  methods.openBriefing(task.id,second.id);
  assert.equal(body(),undefined);
  assert.match(document.querySelector('.brief-reading .notice').textContent,/No separate text was written for this edition/);
  assert.match(document.querySelector('#brief-version-trigger').textContent,/Edition 2 · Reused #1/);
  document.querySelector('.notice [data-briefing-open="task"][data-edition="first"]').click();
  assert.equal(body(),'第一版正文');
  fixture.reports=[];
 });
 await t.test('starting tracking removes the one-time label and separator while preserving tracking controls',()=>{
  const task=fixture.briefingTasks[0];
  methods.openBriefing(task.id);
  const kind=()=>document.querySelector('.brief-title-row .brief-kind');
  assert.equal(kind().textContent,'One-time');
  task.trackingStatus='active';
  methods.render();
  assert.equal(kind(),null);
  assert.ok(document.querySelector('[data-tracking-command="pause"]'));
  task.trackingStatus='paused';
  methods.render();
  assert.equal(kind().textContent,'Tracking paused');
  delete task.trackingStatus;
 });
 await t.test('the compact toolbar follows the selected edition, retaining details only on same-edition refresh',()=>{
  const task=fixture.briefingTasks[0];
  const first={taskId:task.id,id:'first',editionNumber:1,templateName:'专题总结',text:'旧版',citations:[],
   createdAt:'2026-12-17T14:00:00Z',storyCoverage:{total:10,ready:7,failed:2,pending:1}};
  const third={...first,id:'third',editionNumber:3,templateName:'多方对照',text:'新版',startedAt:'2026-12-17T15:46:00Z',
   createdAt:'2026-12-17T15:47:08Z',storyCoverage:{total:12,ready:12,failed:0,pending:0}};
  fixture.reports=[third,first];
  methods.openBriefing(task.id,third.id);
  const find=selector=>document.querySelector(selector);
  assert.equal(find('#brief-version-trigger [data-content]').textContent,'Edition 3 · Perspectives');
  assert.match(find('.report-toolbar>time').textContent,/Generated .*11:47 PM/);
  assert.equal(find('.edition-banner').firstElementChild,find('.report-title'));
  assert.equal(find('.report-title').textContent,task.name);
  assert.equal(find('.edition-banner .report-masthead'),null);
  assert.equal(find('.report-meta time'),null);
  assert.equal(find('.brief-availability').textContent,'All 12 available');
  assert.equal(find('.brief-availability').dataset.tone,'ready');
  assert.equal(find('#brief-edition [data-delete-edition]').getAttribute('aria-label'),'Delete edition 3');
  assert.equal(find('.brief-generation-details').hidden,true);
  find('#brief-details-trigger').click();
  assert.equal(find('.brief-generation-details').hidden,false);
  assert.match(find('.brief-times').textContent,/Start time.*11:46 PM.*Completed at.*11:47 PM.*Run duration.*1m 8s/);
  assert.doesNotMatch(find('.brief-generation-details').textContent,/Pending|Failed/);
  find('#brief-edition').setAttribute('open','');
  methods.render();
  assert.equal(find('#brief-edition').open,true);
  assert.equal(find('#brief-details-trigger').getAttribute('aria-expanded'),'true');
  assert.equal(find('.brief-generation-details').hidden,false);
  find('#brief-choice-first').click();
  assert.equal(find('#brief-edition [aria-current]').dataset.edition,'first');
  assert.equal(find('.brief-generation-details').hidden,true);
  assert.equal(find('.brief-availability').dataset.tone,'failed');
  assert.equal(find('.brief-availability').textContent,'7/10 available · 2 failed');
  find('#brief-details-trigger').click();
  assert.match(find('.brief-coverage').textContent,/Pending 1.*Failed 2/);
  assert.doesNotMatch(find('.brief-times').textContent,/11:46 PM|1m 8s/);
  methods.render();localize();
  assert.equal(find('[data-delete-edition="first"]').getAttribute('aria-label'),'Delete edition 1');
  assert.match(find('#brief-details-trigger').textContent,/7\/10 available · 2 failed.*Generation details/);
  fixture.reports=[];
 });
 await t.test('edition deletion confirms the displayed ID and number independently of task deletion and polling',()=>{
  const task=fixture.briefingTasks[0],panel=document.querySelector('#modal');
  panel.showModal=()=>{panel.open=true;};
  panel.close=()=>{panel.open=false;};
  const first={taskId:task.id,id:'one',text:'First',editionNumber:1,createdAt:'2026-12-17T13:00:00Z',timeZone:'UTC',citations:[]};
  const third={...first,id:'three',editionNumber:3,reusedEditionId:'one'};
  fixture.reports=[third,first];
  methods.openBriefing(task.id,third.id);
  assert.deepEqual([...document.querySelectorAll('#brief-edition [data-edition] b')].map(o=>o.textContent),['#3','#1']);
  const buttons=[...document.querySelectorAll('#brief-edition [data-delete-edition]')];
  assert.deepEqual(buttons.map(b=>b.dataset.deleteEdition),['three','one']);
  for(const button of buttons){
   const choice=button.previousElementSibling;
   assert.equal(choice.dataset.edition,button.dataset.deleteEdition);
   assert.equal(choice.lastElementChild.tagName,'TIME');
  }
  buttons[1].click();
  assert.match(panel.textContent,/#1 · .*1:00 PM/);
  assert.equal(panel.querySelector('[data-confirm-edition-delete]').dataset.confirmEditionDelete,'one');
  assert.equal(document.querySelector('#brief-edition [aria-current]').dataset.edition,'three');
  panel.querySelector('footer [data-action="close-modal"]').click();
  buttons[0].click();
  assert.match(panel.textContent,/#3 ·/);
  assert.equal(panel.querySelector('[data-confirm-briefing-delete], [name=cleanupProject]'),null);
  fixture.reports.unshift({...first,id:'four',editionNumber:4});
  methods.render();
  const confirm=panel.querySelector('[data-confirm-edition-delete]');
  assert.equal(confirm.dataset.confirmEditionDelete,'three');
  assert.equal(confirm.dataset.task,task.id);
  localize();
  assert.equal(confirm.textContent,'Delete this edition');
  panel.querySelector('footer [data-action="close-modal"]').click();
  assert.equal(panel.open,false);
  assert.equal(fixture.reports.length,3);
  fixture.jobs=[job];methods.openBriefing(task.id);
  assert.equal(document.querySelectorAll('#brief-edition [data-delete-edition]').length,3);
  assert.equal(document.querySelectorAll('#brief-edition [data-delete-edition]:disabled').length,3);
  fixture.jobs=[];fixture.reports=[first];
  methods.openBriefing(task.id);
  assert.equal(document.querySelector('[data-delete-edition]').dataset.deleteEdition,'one');
  fixture.jobs=[job];methods.openBriefing(task.id,first.id);
  assert.equal(document.querySelector('[data-delete-edition]').disabled,true);
  fixture.reports=[];
 });
 await t.test('deleting another row keeps the selected edition and its expanded details',async t=>{
  const task=fixture.briefingTasks[0],panel=document.querySelector('#modal');
  panel.showModal=()=>{panel.open=true;};
  panel.close=()=>{panel.open=false;};
  t.mock.timers.enable({apis:['setTimeout']});
  fixture.jobs=[];
  fixture.reports=['third','second','first'].map((id,i)=>({id,taskId:task.id,text:id,editionNumber:3-i,createdAt:'2026-12-17T13:00:00Z',citations:[]}));
  const removed=[];
  t.mock.method(globalThis,'fetch',async(path,options)=>{
   if(path==='/api/state')return {ok:true,json:async()=>fixture};
   assert.equal(path,'/api/briefings/delete-edition');
   const data=JSON.parse(options.body);
   removed.push(data);
   fixture.reports=fixture.reports.filter(r=>r.id!==data.editionId);
   return {ok:true,json:async()=>data};
  });
  methods.openBriefing(task.id,'second');
  document.querySelector('#brief-details-trigger').click();
  document.querySelector('[data-delete-edition="first"]').click();
  panel.querySelector('[data-confirm-edition-delete]').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(removed,[{id:task.id,editionId:'first'}]);
  assert.equal(document.querySelector('[data-delete-edition="first"]'),null);
  assert.equal(document.querySelector('#brief-edition [aria-current]').dataset.edition,'second');
  assert.equal(document.querySelector('.report-content').textContent,'second');
  assert.equal(document.querySelector('.brief-generation-details').hidden,false);
  document.querySelector('[data-delete-edition="second"]').click();
  panel.querySelector('[data-confirm-edition-delete]').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(document.querySelector('#brief-edition [aria-current]').dataset.edition,'third');
  assert.equal(document.querySelector('.brief-generation-details').hidden,true);
  fixture.reports=[];
 });
 await t.test('tracking keeps the complete edition separate from daily updates and their per-day history',()=>{
  const task={id:'tracked',name:'Tracked',status:'completed',templateId:'default',schedule:{time:'08:00'},trackingStatus:'active',focus:'<focus>',nextRunAt:'2026-12-20T00:00:00Z'};
  const full={id:'base',taskId:task.id,kind:'full',date:'2026-12-17',createdAt:'2026-12-17T15:00:00Z',text:'Full briefing',documentIds:['doc1'],citations:[]};
  const day={...full,kind:'delta',id:'day',date:'2026-12-18',templateName:'Daily update',templateId:'removed',documentCount:3,dayVersion:1,text:'Daily changes',comparisons:[
   {type:'known',firstSeen:'2026-12-17',previousReportId:full.id,docId:'doc1',paragraphId:'p11',text:'Earlier <event>'}
  ]};
  const revised={...day,id:'second',dayVersion:2,text:'Second version'};
  const empty={...day,id:'none',date:'2026-12-19',documentCount:0,documentIds:[],emptyReason:'no_news',text:''};
  fixture.briefingTasks=[task];fixture.reports=[revised,empty,day,full];
  const find=selector=>document.querySelector(selector);
  const body=()=>find('.report-content')?.textContent;
  methods.openBriefing(task.id);
  assert.equal(body(),full.text);
  assert.equal(find('.brief-scope>span').textContent,task.focus);
  assert.ok(find('[data-tracking-command=pause]'));
  assert.ok(find('[data-tracking-command=end]'));
  find('#brief-delta').click();
  assert.equal(find('#brief-day').value,empty.date);
  assert.equal(find('.brief-day-empty h2').textContent,'No relevant stories were collected that day');
  assert.equal(find('[data-query-scope=report]'),null);
  empty.emptyReason='no_match';methods.render();
  assert.match(find('.brief-day-empty h2').textContent,/focus/i);
  methods.openBriefing(task.id,'','delta',day.date);
  assert.equal(body(),revised.text);
  assert.equal(find('#brief-full').getAttribute('aria-pressed'),'false');
  assert.equal(find('#brief-day').value,day.date);
  assert.match(find('#brief-day').textContent,/2026-12-18 · 3 stories/);
  assert.equal(find('#brief-choice-none'),null);
  assert.equal(find('#brief-choice-base'),null);
  assert.match(find('#brief-version-trigger').textContent,/Edition 2/);
  find('#brief-choice-day').click();
  assert.equal(body(),day.text);
  assert.equal(find('[data-query-scope=report]').dataset.queryKey,day.id);
  assert.equal(find('.brief-comparisons [data-open]').dataset.paragraph,'p11');
  assert.ok(find('.brief-comparisons').textContent.includes('Earlier <event>'));
  find('[data-action=run-briefing]').click();
  assert.equal(find('#brief-regenerate').dataset.edition,day.id);
  assert.equal(find('#brief-regenerate select').value,day.templateId);
  assert.equal(find('#brief-regenerate [name=days]'),null);
  find('#modal').close();
  find('.brief-comparisons [data-briefing-open]').click();
  assert.equal(body(),full.text);
  assert.equal(find('#brief-full').getAttribute('aria-pressed'),'true');
  task.trackingStatus='paused';methods.render();
  assert.ok(find('[data-tracking-command=resume]'));
  task.trackingStatus='ended';methods.render();
  assert.ok(find('[data-action=start-tracking]'));
  assert.ok(find('#brief-delta'));
  fixture.reports=[full];task.trackingStatus='off';task.schedule=null;methods.render();
  assert.equal(find('#brief-delta'),null);
  assert.ok(find('[data-action=start-tracking]'));
  fixture.reports=[];
 });
 await t.test('an older-day replay stays selected across failure, reentry, retry and success',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const date='2026-12-18',later='2026-12-19';
  const task={id:'tracked',status:'running',name:'Tracked',templateId:'default',trackingStatus:'active',lastKind:'delta',lastAttemptDate:date,pendingRun:{kind:'delta',date}};
  const day={id:'today',taskId:task.id,kind:'delta',date,templateName:'每日动态',dayVersion:1,text:'Dec 18',documentCount:1,citations:[]};
  fixture.briefingTasks=[task];fixture.reports=[{...day,id:'none',date:later,documentCount:0,emptyReason:'no_news'},day];
  fixture.preferences.reportLanguage='中文';
  const find=selector=>document.querySelector(selector);
  const reopen=()=>{methods.openBriefing();find('[data-briefing-open=tracked]').click();find('#brief-delta').click();};
  reopen();
  assert.equal(find('#brief-day').value,date);
  assert.equal(find('.report-content'),null);
  task.status='failed';task.error='Citation failed';methods.render();
  assert.equal(find('#brief-day').value,date);
  assert.match(find('.briefing-error').textContent,/Updates 2026-12-18/);
  assert.equal(find('.report-content').textContent,day.text);
  methods.openBriefing(task.id,'none');
  assert.equal(find('#brief-day').value,later);
  task.status='interrupted';reopen();
  assert.equal(find('#brief-day').value,date);
  const toast=find('#toast');toast.dataset.failureTask=task.id;toast.textContent=task.error;toast.classList.add('show');
  const requests=[];
  t.mock.method(globalThis,'fetch',async(path,options)=>{
   if(path==='/api/state')return {ok:true,json:async()=>fixture};
   requests.push([path,JSON.parse(options.body)]);
   task.status='running';task.error='';
   return {ok:true,json:async()=>({id:'retry'})};
  });
  find('[data-action=retry-briefing]').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(requests,[['/api/briefings/run',{id:task.id,retry:true}]]);
  assert.equal(toast.textContent,'');
  assert.equal(toast.classList.contains('show'),false);
  reopen();
  task.status='completed';delete task.pendingRun;
  fixture.reports.unshift({...day,id:'new',dayVersion:2,text:'Dec 18 · retry'});
  methods.render();
  assert.equal(find('#brief-day').value,date);
  assert.equal(find('.report-content').textContent,'Dec 18 · retry');
  reopen();
  assert.equal(find('#brief-day').value,date);
  fixture.reports=[];
 });
 await t.test('the template library separates the two kinds, permits preset copies and protects their originals',()=>{
  const prior=fixture.templates;
  fixture.templates=[...prior,{id:'daily',name:'每日动态',kind:'delta',builtIn:true,question:'What changed?',sections:['来源'],sectionsEnglish:['Sources'],prompt:'Summarize new stories'},
   {id:'custom',kind:'delta',name:'User <template>',question:'My focus',prompt:'My instructions'}];
  methods.openBriefing();
  const find=selector=>document.querySelector(selector);
  find('[data-action=manage-templates]').click();
  assert.ok(find('[data-template-copy=default]'));
  assert.equal(find('[data-template-edit=default]'),null);
  find('[data-template-kind=delta]').click();
  assert.equal(find('[data-template-copy=default]'),null);
  assert.ok(find('[data-template-edit=custom]'));
  assert.ok(find('[data-template-delete=custom]'));
  assert.match(find('.brief-template-library').textContent,/What changed\?/);
  assert.equal(find('.brief-template-library ol').textContent,'Sources');
  assert.equal(find('.brief-template-library details p').textContent,'Summarize new stories');
  find('[data-template-copy=daily]').click();
  assert.equal(find('#template-form').dataset.base,'daily');
  assert.equal(find('#template-form').dataset.id,'');
  assert.equal(find('#template-form [name=kind]').value,'delta');
  assert.equal(find('#template-form [name=prompt]').value,'Summarize new stories');
  assert.equal(find('#template-form [name=templateProjects]'),null);
  find('#modal').close();
  fixture.templates=prior;
 });
 fixture.jobs=[];fixture.briefingTasks=[];
 methods.go('inbox');assert.equal(document.querySelector('#inbox-topic'),null);localize();assert.equal(document.querySelector('.story-title').textContent,'收藏');
 assert.equal(document.querySelector('.news-meta [data-content]').textContent,'Source');
 assert.equal(fixture.documents[0].sourceName,'来源名称');
 await t.test('inbox labels both timestamps and never substitutes collection time or the first paragraph',()=>{
  const original=fixture.documents[0];
  assert.equal(document.querySelector('.news-excerpt'),null);
  assert.doesNotMatch(document.querySelector('.news-row').textContent,/原始新闻正文/);
  const times=()=>[...document.querySelectorAll('.news-row .story-time')];
  assert.match(times()[0].textContent,/Published/);
  assert.match(times()[1].textContent,/Collected/);
  fixture.documents[0]={...original,publishedAt:'',collectedAt:'2026-11-06T04:13:00Z'};
  methods.render();
  assert.equal(times()[0].textContent,'Published Not provided');
  assert.match(times()[1].textContent,/Collected .*12:13/);
  assert.equal(times()[1].querySelector('time').getAttribute('datetime'),'2026-11-06T04:13:00Z');
  fixture.documents[0]=original;
 });
 await t.test('inbox day counts follow the display time zone and the active read filter',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-17T04:00:00Z')});
  const original=fixture.documents;
  fixture.documents=[
   {...original[0],id:'today',publishedAt:'2026-12-17T01:00:00Z'},
   {...original[0],id:'midnight',publishedAt:'',collectedAt:'2026-12-16T16:00:00Z',read:true},
   {...original[0],id:'yesterday',publishedAt:'2026-12-16T15:59:00Z',read:true}
  ];
  const days=()=>[...document.querySelectorAll('#inbox-results .day-divider')].map(el=>el.textContent.trim());
  methods.go('inbox');
  assert.deepEqual(days(),['Today · 2026-12-17 2 stories','2026-12-16 1 story']);
  localize();
  assert.deepEqual([...document.querySelectorAll('.day-count')].map(el=>el.textContent),['2 stories','1 story']);
  methods.go('inbox','unread');
  assert.deepEqual(days(),['Today · 2026-12-17 1 story']);
  fixture.documents=original;methods.go('inbox');
 });
 await t.test('the inbox navigation counts unread stories and more filters excludes project scope',()=>{
  const original=fixture.documents;
  const unread=()=>document.querySelector('.press-nav [data-go="inbox"] small');
  const count=()=>document.querySelector('[data-result-count]').textContent;
  const badge=()=>document.querySelector('.inbox-toolbar .filter-count')?.textContent;
  try{
   fixture.documents=['a','b'].map(id=>({...original[0],id,read:id==='b',
    smartMatches:{[id]:{subscriptionId:id,subscriptionName:id,labels:['G20']}}}));
   methods.go('inbox');
   assert.equal(count(),'2 stories');
   assert.equal(unread().textContent,'1');
   assert.equal(unread().title,'Unread');
   localize();
   assert.equal(unread().title,'Unread');
   methods.go('inbox','all','b');
   assert.equal(count(),'1 story');
   assert.equal(unread().textContent,'1');
   assert.equal(badge(),undefined);
   methods.go('inbox','all',['a','b']);
   assert.equal(count(),'2 stories');
   assert.equal(badge(),undefined);
   const from=document.querySelector('#inbox-from');
   from.value='2026-11-01';
   from.dispatchEvent(new window.Event('change',{bubbles:true}));
   assert.equal(badge(),'1');
   for(const [id,expected] of [['inbox-publisher','2'],['inbox-smart-label','3']]){
    const select=document.getElementById(id);
    select.options[1].selected=true;
    select.dispatchEvent(new window.Event('change',{bubbles:true}));
    assert.equal(badge(),expected);
   }
   fixture.documents[0].read=true;
   methods.render();
   assert.equal(unread().textContent,'0');
   assert.equal(count(),'2 stories');
  }finally{
   fixture.documents=original;methods.go('inbox');
  }
 });
 await t.test('inbox filters retain dates, publisher and project labels without a collection method',()=>{
  const filters=document.querySelector('#more-filters');
  assert.ok(filters.querySelector('#inbox-from'));
  assert.ok(filters.querySelector('#inbox-to'));
  assert.ok(filters.querySelector('#inbox-publisher'));
  assert.equal(filters.querySelector('#inbox-source-kind'),null);
  const labeled=smartUI.smartInboxFilters({documents:[{sourceName:'BBC',smartMatches:{a:{labels:['G20']}}}]},{subscription:'a',label:'G20'});
  const {document:options}=parseHTML(labeled);
  assert.equal(options.querySelector('#inbox-smart-label [selected]').value,'G20');
  assert.equal(options.querySelector('#inbox-source-kind'),null);
 });
 await t.test('inbox patches the summary next to the full text state without replacing the story',()=>{
  methods.render();
  const row=document.querySelector('.news-row');
  const progress=document.querySelector('#inbox-progress');
  assert.equal(progress.getAttribute('aria-expanded'),'false');
  assert.equal(document.querySelector('#inbox-coverage').hidden,true);
  assert.equal(document.querySelector('.inbox-task-status').textContent,'');
  assert.equal(document.querySelector('[data-action=delete-selected]'),null);
  assert.ok(document.querySelector('#inbox-select-all'));
  const label=row.querySelector('[data-summary-for="doc1"]');
  assert.equal(label.previousElementSibling.textContent,'Full text available');
  for(const [summaryState,text] of [['queued','Summary queued'],['running','Generating summary'],['failed','Summary failed'],['ready','Summary ready']]){
   const previous=fixture.documents;
   fixture.documents=[{...previous[0],summaryState,summaryPreview:summaryState==='ready'?'收藏 <em>内容</em>':undefined}];
   methods.refreshSummaryStates(previous);
   assert.equal(document.querySelector('.news-row'),row);
   assert.equal(label.textContent,text);
   assert.equal(row.querySelector('.news-excerpt')?.textContent,fixture.documents[0].summaryPreview);
   assert.equal(row.querySelector('.news-excerpt em'),null);
   assert.equal(document.querySelector('#inbox-progress'),progress);
   if(summaryState==='running')assert.equal(progress.textContent.trim(),'Summarizing 1/1');
   if(summaryState==='failed')assert.equal(progress.dataset.tone,'failed');
   if(summaryState==='ready')assert.match(document.querySelector('#inbox-coverage').textContent,/Summaries ready 1 \/ 1 story/);
  }
  localize();
  assert.equal(label.textContent,'Summary ready');
  assert.equal(row.querySelector('.news-excerpt').textContent,'收藏 <em>内容</em>');
  assert.match(document.querySelector('#inbox-coverage').textContent,/Summaries ready 1 \/ 1 story/);
  assert.doesNotMatch(document.querySelector('#inbox-coverage').textContent,/篇/);
  for(const summaryPreview of ['Revised summary',undefined]){
   const previous=fixture.documents;
   fixture.documents=[{...previous[0],summaryPreview}];
   methods.refreshSummaryStates(previous);
   assert.equal(row.querySelector('.news-excerpt')?.textContent,summaryPreview);
  }
 });
 await t.test('reader shows the original with its summary and citation, even with a saved translation',()=>{
  const saved={id:'analysis1',mode:'summary',text:'已经保存的摘要内容',citations:[]};
  const translated={mode:'translation',text:'Saved translation',segments:[{paragraphId:'p1',text:'Saved translation'}]};
  storage.setItem('news-desk-reading:doc1',JSON.stringify({mode:'translation',language:'English'}));
  methods.setReader({...fixture.documents[0],kind:'file',version:'v123456789',paragraphs:[{id:'p1',text:'收藏'}],savedAnalyses:{saved},analyses:{translated},originalName:'收藏.txt'},'p1');
  methods.renderReader();localize();
  const reader=document.querySelector('#reader');
  assert.ok(reader.querySelector('.reader-header .context-query'));
  assert.ok(reader.querySelector('.reader-header [data-save]'));
  assert.ok(reader.querySelector('.reader-header [download]'));
  assert.equal(reader.querySelector('.news-meta .tag'),null);
  assert.match(reader.querySelector('.story-summary').textContent,/已经保存的摘要内容/);
  assert.equal(reader.querySelector('#paragraph-p1.highlight .article-text').textContent,'收藏');
  assert.equal(reader.querySelector('.reader-modes,.reading-tools,[data-mode],.analysis-controls,.analysis-result,[data-action="run-analysis"]'),null);
  assert.doesNotMatch(reader.textContent,/Saved translation/);
  assert.equal(reader.querySelector('.reader-origin').textContent,'Original file: 收藏.txt');
  reader.scrollTop=240;methods.renderReader();assert.equal(reader.scrollTop,240);
 });
 methods.renderChat();assert.equal(document.querySelector('#chat-query').value,'');assert.equal(document.querySelectorAll('[data-chat-fill]').length,3);
 await t.test('the interface stays in English without a language switch in navigation or dialogs',()=>{
  assert.equal(document.documentElement.lang,'en');
  assert.equal(document.querySelector('[data-ui-language]'),null);
  assert.equal(document.querySelectorAll('.language-control').length,0);
  for(const id of ['modal','reader','chat']){
   const panel=document.getElementById(id);
   assert.ok(panel.querySelector('.dialog-header [data-action="close-'+id+'"]'));
   assert.equal(panel.querySelector('[data-ui-language]'),null);
  }
 });
 const composerButtons=document.querySelectorAll('#chat-form button');
 assert.equal(composerButtons.length,1);
 assert.equal(composerButtons[0].getAttribute('type'),'submit');
 assert.ok(composerButtons[0].querySelector('img[src="/icons/arrow-up.svg"]'));
 await t.test('top Chat returns to the last viewed conversation, its scope and draft after switching pages or reloading',()=>{
  const panel=document.querySelector('#chat');
  panel.showModal=()=>{panel.open=true;};
  const previous={id:'old',scope:{type:'single',ids:['doc1']},draft:'继续追问',updated:1,turns:[{role:'user',text:'上次的问题'}]};
  const latest={id:'new',scope:{type:'all',ids:[]},draft:'刚才的草稿',updated:2,turns:[]};
  for(const chat of [latest,previous])methods.conversations.set(chat.id,chat);
  const reopen=()=>document.querySelector('.press-nav [data-action="resume-chat"]').click();
  methods.go('inbox');
  reopen();
  assert.equal(document.querySelector('#chat-query').value,latest.draft);
  panel.open=false;
  methods.resetChat();
  storage.setItem('newstrack-last-chat',JSON.stringify({id:previous.id,scroll:72}));
  methods.go('report');
  reopen();
  assert.equal(document.querySelector('.chat-user').textContent,'上次的问题');
  assert.equal(document.querySelector('#chat-query').value,previous.draft);
  assert.equal(document.querySelector('#chat-messages').scrollTop,72);
  assert.deepEqual(methods.chatFilters().documentIds,['doc1']);
  panel.open=false;
  methods.go('sources');
  reopen();
  assert.equal(document.querySelector('#chat-query').value,previous.draft);
  panel.open=false;
 });
 await t.test('chat fallback closes only on a backdrop click and restores the unsent draft',()=>{
  const panel=document.querySelector('#chat');
  panel.showModal=()=>{panel.open=true;};
  panel.close=()=>{panel.open=false;};
  panel.getBoundingClientRect=()=>({left:500});
  const point=(type,clientX)=>panel.dispatchEvent(Object.assign(new window.Event(type,{bubbles:true}),{clientX,button:0}));
  const open=()=>document.querySelector('.press-nav [data-action="resume-chat"]').click();
  methods.go('sources');open();
  panel.querySelector('#chat-query').value='尚未发送';
  point('pointerdown',600);point('click',600);
  assert.equal(panel.open,true);
  point('pointerdown',600);point('click',100);
  assert.equal(panel.open,true);
  point('pointerdown',100);point('click',100);
  assert.equal(panel.open,false);
  open();
  assert.equal(panel.querySelector('#chat-query').value,'尚未发送');
  panel.close();
 });
 await t.test('empty Chat offers three distinct general prompts per opening and preserves them during redraws',()=>{
  const panel=document.querySelector('#chat');
  const open=()=>document.querySelector('.press-nav [data-action="resume-chat"]').click();
  const prompts=()=>[...panel.querySelectorAll('[data-chat-fill]')].map(b=>b.dataset.chatFill);
  open();
  panel.querySelector('[data-action="chat-history"]').click();
  panel.querySelector('[data-action="new-chat"]').click();
  const first=prompts();
  assert.equal(first.length,3);
  assert.equal(new Set(first).size,3);
  assert.ok(first.every(q=>q.trim()&&!/\p{Script=Han}/u.test(q)&&q!=='Search: AI'));
  methods.renderChat();
  assert.deepEqual(prompts(),first);
  panel.querySelector('[data-chat-fill]').click();
  assert.equal(panel.querySelector('#chat-query').value,translateUI(first[0]));
  panel.querySelector('[data-action="close-chat"]').click();
  open();
  assert.notDeepEqual(prompts().sort(),first.sort());
  assert.equal(new Set(prompts()).size,3);
  panel.close();
 });

});
test('citation controls and publisher labels use English while conclusions and excerpts retain their language',()=>{
 const citation={number:1,docId:'doc1',paragraphId:'p12',sourceName:'来源',title:'收藏',text:'这是新闻原始选段。'};
 const {document}=environment('<div class="prose" data-content>'+markdown('收藏[1]',[citation])+'</div>');
 localize();assert.equal(document.querySelector('.evidence-mark>span').textContent,'收藏');assert.equal(document.querySelector('.quote-text').textContent,'这是新闻原始选段。');assert.equal(document.querySelector('.evidence-popover strong').textContent,'收藏');assert.equal(document.querySelector('.evidence-popover [data-content]').textContent,'Source');assert.match(document.querySelector('.evidence-popover').textContent,/Citation 1/);assert.match(document.querySelector('.evidence-popover').textContent,/Paragraph p12 · Open source passage/);
 localize();
 assert.match(document.querySelector('.evidence-popover').textContent,/Paragraph p12 · Open source passage/);
 assert.equal(citation.sourceName,'来源');
});

test('chat timelines separate date headings, list items and numbered source links',()=>{
 const citation={number:1,docId:'story',paragraphId:'p2',title:'Filed story',text:'Source passage'};
 const html=markdown('* **2026年12月8日（周二）**：首份报道。 [1]\n* **背景**：记者采访了两位目击者。 [1]\n\n1. **Next steps**\n1. Read the filing [1]',[citation],true,{chat:true});
 const {document}=environment(html);
 assert.equal(document.querySelector('.chat-date').textContent,'2026年12月8日（周二）');
 assert.equal(document.querySelector('ul li strong').textContent,'背景');
 assert.equal(document.querySelector('h3').textContent,'Next steps');
 assert.equal(document.querySelectorAll('ol li').length,1);
 assert.equal(document.querySelector('.evidence-mark > span').textContent,'[1]');
 assert.equal(document.querySelector('.evidence-mark').dataset.paragraph,'p2');
});
