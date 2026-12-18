import {wizard,workspace,taskStatus,inboxProgress} from '../public/projects-ui.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {openModelEditor} from '../public/model-editor.js';
import {smartReaderPanel,smartInboxFilters,smartHistoryBody,refreshLiveRun} from '../public/smart-ui.js';
import {localize} from '../public/i18n.js';
test('in-progress outcome panels track counts, keep their open state and retain existing actions',()=>{
 const {document}=parseHTML('<html><body></body></html>');
 globalThis.document=document;
 const db={documents:[]};
 const run={id:'round',status:'running',discovered:5,candidates:5,processed:0,accepted:0,updated:0,unchanged:0,
  filtered:0,failed:0,pending:5,details:{filtered:[],failed:[]}};
 const project={id:'project',history:[{...run}],currentRun:run};
 document.body.innerHTML=smartHistoryBody(db,project);
 const row=document.querySelector('.current-run');
 assert.equal(document.querySelectorAll('.smart-history article').length,1);
 assert.equal(row.querySelector('[data-outcome]'),null);
 const add=(type,title)=>{
  run.details[type].push({title,url:'https://example.org/'+run.processed,reason:'Not a match',sliceId:'slice'});
  run[type]++;run.processed++;run.pending--;
  refreshLiveRun(row,db,project);
 };
 add('filtered','First <script>bad()</script>');
 const button=()=>row.querySelector('[aria-controls="outcome-round-filtered"]');
 const panel=document.getElementById(button().getAttribute('aria-controls'));
 assert.equal(panel.hidden,true);
 assert.equal(panel.querySelector('script'),null);
 const action=panel.querySelector('[data-review-action="include"]');
 assert.equal(action.closest('[data-review-run]').dataset.reviewRun,'slice');
 panel.hidden=false;button().setAttribute('aria-expanded','true');
 add('filtered','Next');
 add('failed','Failed to load');
 assert.equal(button().getAttribute('aria-expanded'),'true');
 assert.equal(button().textContent,'Filtered 2');
 assert.equal(panel.hidden,false);
 assert.equal(panel.querySelectorAll('li').length,2);
 assert.equal(panel.querySelector('[data-review-action="include"]'),action);
 assert.match(panel.textContent,/Next/);
 assert.match(panel.textContent,/Not a match/);
 assert.equal(document.getElementById('outcome-round-failed').hidden,true);
 assert.equal(refreshLiveRun(row,db,project),false);
 // An older service may supply the count one poll before the details.
 run.filtered++;run.processed++;run.pending--;
 refreshLiveRun(row,db,project);
 assert.ok(panel.querySelector('[data-pending-details]'));
 run.details.filtered.push({title:'Last',reason:'Another reason'});
 assert.equal(refreshLiveRun(row,db,project),true);
 assert.equal(panel.querySelector('[data-pending-details]'),null);
 assert.equal(panel.querySelectorAll('li').length,3);
 assert.equal(panel.hidden,false);
});
test('JEV settings and project pages show English controls while preserving prompts, labels and news evidence',()=>{
 const prompt='每20分钟搜索收藏，按正向/负向分类，保留原文依据。',doc={id:'a',sourceName:'Publisher',smartMatches:{one:{subscriptionName:'我的关注',labels:['正向'],summary:'收藏是原始新闻里的词。<script>never execute</script>',reason:'原文依据',evidence:[{paragraphId:'p2',quote:'收藏这个词是原文。'}]}}},db={preferences:{timeZone:'Asia/Shanghai'},profiles:[{id:'p',name:'本地模型'}],smartSettings:{jev:{baseURL:'http://localhost:9000/v1',model:'test',hasKey:true}},documents:[doc],smartSubscriptions:[{id:'s',name:'我的关注',prompt,enabled:false,status:'paused',history:[]}],jobs:[]};
 const {document}=parseHTML('<html lang="zh-CN"><body><dialog></dialog>'+wizard(db,db.smartSubscriptions[0],[])+workspace(db,{id:"s",tab:"rules",archive:false})+smartReaderPanel(doc)+smartInboxFilters(db)+'</body></html>');globalThis.document=document;globalThis.NodeFilter={SHOW_TEXT:4};
 openModelEditor('jev',db,{openModal(_kind,html){
  const dialog=document.querySelector('dialog');
  dialog.innerHTML=html;
  const form=dialog.querySelector('form');
  form.elements=Object.fromEntries([...form.querySelectorAll('[name]')].map(el=>[el.name,el]));
  // The DOM shim has no input validation. Keep automatic network detection off.
  form.elements.baseURL.validity={valid:false};
 }});
 assert.equal(document.querySelector('[name=baseURL]').value,db.smartSettings.jev.baseURL);
 assert.equal(document.querySelectorAll('script').length,0);
 assert.equal(document.querySelector('[name=apiKey]').value,'');
 assert.equal(document.querySelector('[name=prompt]'),null);assert.ok(document.querySelector('.project-rules').textContent.includes(prompt));assert.ok(document.querySelector('[data-open=a][data-paragraph=p2]'));assert.ok(document.querySelector('#inbox-publisher'));
 assert.equal(document.querySelector('[data-picker]').textContent,'Model');
 localize();
 assert.equal(document.querySelector('[data-picker]').textContent,'Model');
 assert.match(document.body.textContent,/Verify and save/);assert.equal(document.querySelector('[name=prompt]'),null);assert.ok(document.querySelector('.project-rules').textContent.includes(prompt));assert.match(document.querySelector('.project-badges button').textContent,/正向/);assert.equal(document.querySelector('.smart-evidence q').textContent,'收藏这个词是原文。');
});

test('source pickers show English names while keeping legacy publisher filter values',()=>{
 const url='https://www.theguardian.com/world/rss',name='The Guardian 卫报';
 const db={
  catalog:[{type:'rss',name,url,country:'United Kingdom'}],
  documents:[{sourceName:name,url},{sourceName:'自定义来源',url:'https://local.example/news'}],
  smartSubscriptions:[{id:'p',name:'World',spec:{feeds:[url],sites:[],topics:[]}}]
 };
 const html=wizard(db)+workspace(db,{id:'p',tab:'rules'});
 assert.doesNotMatch(html,/\p{Script=Han}/u);
 const page=parseHTML(html).document;
 assert.equal(page.querySelector('[data-source-name]').textContent,'The Guardian');
 assert.match(page.querySelector('.project-rules').textContent,/The Guardian/);
 const filters=parseHTML(smartInboxFilters(db,{publisher:name})).document;
 const selected=filters.querySelector('#inbox-publisher option[selected]');
 assert.equal(selected.value,name);
 assert.equal(selected.textContent,'The Guardian');
 assert.equal(filters.querySelector('#inbox-publisher option[value="自定义来源"]').textContent,'local.example');
 assert.equal(db.documents[0].sourceName,name);
});

test('service messages in collection progress, history and reader use English before localization',()=>{
 const run={
  id:'r',startedAt:'2026-12-15T12:15:00Z',finishedAt:'2026-12-15T12:16:12Z',
  candidates:1,accepted:0,updated:0,unchanged:0,filtered:1,failed:0,status:'completed',
  details:{filtered:[{title:'A test story',reason:'标题和摘要缺少相关线索'}]},
  channels:[{channel:'官网搜索与新闻索引',status:'partial',count:1,reason:'服务异常 HTTP 502'}]
 };
 const project={id:'p',name:'World',history:[run]};
 const db={documents:[],smartSubscriptions:[project],jobs:[{kind:'smart',subscriptionId:'p',status:'running',progress:'筛选新闻 4/5'}]};
 const html=workspace(db,{tab:'history',id:'p'})+smartReaderPanel({smartMatches:{p:{subscriptionName:'World',reason:'关键线索经正文复核确认'}}});
 assert.doesNotMatch(html,/\p{Script=Han}/u);
 assert.match(html,/4\/5/);
 assert.match(html,/HTTP 502/);
 assert.match(html,/No relevant clues in the headline or snippet/);
 assert.match(html,/Confirmed by full-text evidence/);
});

test('collection elapsed and estimated total stay scoped to the same run across slices',()=>{
 const start='2026-12-08T09:00:00Z',now=Date.parse(start)+120000;
 const project={id:'a',name:'A',enabled:true,screeningRunId:'run',queuedForScreening:40,screeningResumeAt:now+15000,
  history:[{id:'run',startedAt:start,candidates:100,msPerStory:2000}]};
 const timing={startedAt:start,total:100,completed:60,msPerStory:2000};
 const db={jobs:[{kind:'smart',status:'running',subscriptionId:'a',createdAt:new Date(now-1000).toISOString(),collectionTiming:timing}],smartSubscriptions:[project]};
 for(const only of [false,true]){
  assert.match(taskStatus(db,'a',only,now),/Elapsed 2m 0s/);
  assert.match(taskStatus(db,'a',only,now),/Estimated total 4 min/);
 }
 delete timing.msPerStory;
 assert.match(taskStatus(db,'a',true,now),/Estimating/);
 db.jobs=[];
 assert.match(taskStatus(db,'a',true,now),/Elapsed 2m 0s/);
 assert.match(taskStatus(db,'a',true,now),/Estimated total 4 min/);
 assert.doesNotMatch(taskStatus(db,'other',false,now),/task-timing/);
 project.history[0].error='HTTP 503';
 assert.match(taskStatus(db,'a',true,now),/Estimating/);
});

test('new projects default to headline screening and edits preserve the existing mode',()=>{
 const form=parseHTML(wizard({catalog:[]})).document;
 assert.equal(form.querySelector('legend .required-mark').textContent,'*');
 assert.equal(form.querySelector('legend .required-mark').getAttribute('aria-hidden'),'true');
 assert.ok(form.querySelector('textarea[name=keywords][required]'));
 const selected=p=>parseHTML(wizard({catalog:[]},p)).document.querySelector('[name=screeningMode][checked]').value;
 const spec={feeds:[],sites:[],topics:[],interval:60};
 assert.equal(selected(null),'title');
 assert.equal(selected({name:'Existing',spec}),'full');
 assert.equal(selected({name:'Fast',spec:{...spec,screeningMode:'title'}}),'title');
});

test('the disclosure shows scoped batch progress without a duplicate summary task',()=>{
 const stories=Array.from({length:10},(_,i)=>({id:'a'+i,title:'Private title',summaryState:'queued',smartMatches:{A:{}}}));
 stories[0].fullTextId='body';
 const db={documents:[...stories,{...stories[0],id:'body',readerOnly:true},{...stories[1],deletedAt:'deleted'},
  {...stories[1],supersededBy:'new'},{id:'b',summaryState:'queued',smartMatches:{B:{}}}]};
 const line=id=>{
  const visible=db.documents.filter(d=>!d.deletedAt&&!d.readerOnly&&!d.supersededBy&&(!id||d.smartMatches[id]));
  const {label,value}=inboxProgress(visible,db.summaryProcessed);
  return [label,value].join(' ').trim();
 };
 assert.equal(line('A'),'Summarizing 0/10');
 stories[0].summaryState='running';
 assert.equal(line('A'),'Summarizing 1/10');
 assert.equal(line(''),'Summarizing 1/11');
 assert.equal(line('B'),'Summarizing 0/1');
 assert.equal(taskStatus(db,'A',true),'');
 assert.equal(taskStatus(db,'A'),'');
 stories[0].summaryState='ready';
 db.summaryProcessed=['body'];
 assert.equal(line('A'),'Summarizing 1/10');
 stories[1].summaryState='running';
 assert.equal(line('A'),'Summarizing 2/10');
 stories[1].summaryState='failed';
 db.summaryProcessed.push(stories[1].id);
 assert.equal(line('A'),'Summarizing 2/10');
 for(const story of stories.slice(2,-1)){story.summaryState='ready';db.summaryProcessed.push(story.id);}
 stories.at(-1).summaryState='running';
 assert.equal(line('A'),'Summarizing 10/10');
 stories.at(-1).summaryState='ready';
 assert.equal(line('A'),'Summary failed 1 story');
 assert.equal(taskStatus(db,'A'),'');
 assert.equal(line('B'),'Summarizing 0/1');
 db.documents.at(-1).summaryState='ready';
 assert.equal(taskStatus(db,''),'');
});

test('inbox distinguishes downloaded text, full summaries and indexed articles',()=>{
 const stories=Array.from({length:235},(_,i)=>({id:i,fullTextState:'ready',knowledgeReady:true,summaryState:i<233?'ready':'missing'}));
 const progress=inboxProgress(stories);
 assert.equal(progress.label,'Summaries ready');
 assert.equal(progress.value,'233/235');
 assert.match(progress.details,/data-retry-incomplete[^]*Retry 2 stories/);
 const metrics=parseHTML(progress.details).document.querySelectorAll('.coverage-metric');
 assert.deepEqual([...metrics].map(m=>m.textContent),['Full text available 235 / 235 stories','Summaries ready 233 / 235 stories','Indexed 235 / 235 stories']);
 assert.doesNotMatch(progress.details,/coverage-note|Indexed means/);
 assert.equal(inboxProgress([]),null);
 const first=stories[0];
 assert.equal(inboxProgress([first]).tone,'ready');
 assert.doesNotMatch(inboxProgress([first]).details,/data-retry-incomplete/);
 for(const active of [{summaryState:'queued'},{summaryState:'running'},{fullTextState:'pending'}]){
  assert.doesNotMatch(inboxProgress([...stories,active]).details,/data-retry-incomplete/);
 }
 const failed={fullTextState:'failed',url:'https://example.org/a'};
 const retry=inboxProgress([first,failed,{fullTextState:'feed'},{...first,knowledgeReady:false,summaryState:'failed'},{...first,knowledgeReady:false},{...first,isDemo:true,summaryState:'missing'}]);
 assert.match(retry.details,/Retry 3 stories/);
 assert.equal(inboxProgress([{...first,knowledgeReady:false}]).value,'0/1');
 assert.equal(inboxProgress([{...first,summaryState:'snippet'}]).value,'0/1');
 const mixed=inboxProgress([first,{fullTextState:'failed'},{fullTextState:'feed',summaryState:'snippet'}]);
 assert.equal(mixed.tone,'failed');
 assert.match(mixed.details,/data-failed-articles=""/);
 assert.match(mixed.details,/Summaries ready.*1 \/ 1 story/);
 assert.match(mixed.details,/Full text available.*1 \/ 3 stories/);
});

test('source wizard keeps bulk actions outside collapsible lists, and separates custom addresses from publisher search',()=>{
 const custom='https://custom.example/rss',site='https://custom.example/';
 const catalog=[{type:'rss',name:'BBC News',region:'United Kingdom',url:'https://bbc.example/feed'}];
 const html=wizard({catalog},{spec:{feeds:[catalog[0].url,custom],sites:[site],engines:['brave'],topics:[],publisherSearch:false}});
 const {document}=parseHTML(html);
 assert.doesNotMatch(html,/Search publishers or regions|Select this group|Search selected publishers|Web search|Configured search service|搜索媒体或地区|选择此组|定向搜索所选媒体|全网搜索|已配置的搜索服务|Brave|Bing|DuckDuckGo|Google News/i);
 const group=document.querySelector('[data-picker=media]');
 assert.ok(group.querySelector('.source-picker-head [data-pick-group]'));
 assert.equal(group.querySelector('.source-choices [data-pick-group]'),null);
 assert.equal(document.querySelectorAll('[data-picker=web],[name=legacySearch],[name=engines]').length,0);
 assert.equal(document.querySelector('[name=publisherSearch][checked]').value,'latest');
 assert.equal(document.querySelectorAll('[data-source-panel=custom] .custom-source').length,2);
 assert.equal(document.querySelector('.custom-source [name=feeds]').value,custom);
 assert.equal(document.querySelector('.custom-source [name=sites]').value,site);
 assert.equal(document.querySelectorAll('.source-choices [name=feeds]').length,1);
 assert.ok(document.querySelector('[data-source-tab=builtin][aria-pressed=true]'));
 const customOnly=parseHTML(wizard({catalog},{spec:{feeds:[custom],sites:[site],topics:[]}})).document;
 assert.ok(customOnly.querySelector('[data-source-tab=custom][aria-pressed=true]'));
 assert.ok(customOnly.querySelector('[data-source-panel=builtin][hidden]'));
 assert.ok(customOnly.querySelector('[data-source-panel=custom]:not([hidden])'));
 assert.equal(customOnly.querySelectorAll('.custom-source').length,2);
});

test('the project count and new project action share the sidebar header above the list',()=>{
 const projects=['Environment','G20','Jacky'].map(id=>({id,name:id,history:[]}));
 for(const list of [projects,[]]){
  const page=parseHTML(workspace({smartSubscriptions:list},{tab:'history'})).document;
  const header=page.querySelector('.project-index > header');
  assert.equal(header.querySelector('h1').textContent,'Projects '+list.length);
  assert.ok(header.querySelector('h1 + [data-project-new].primary'));
  assert.equal(header.nextElementSibling.className,'project-index-items');
  assert.equal(page.querySelector('.projects-head'),null);
  assert.equal(page.querySelectorAll('.project-index [data-project-select]').length,list.length);
 }
});

test('hour intervals appear between minutes and days and round trip through the project editor and rules',()=>{
 const units=parseHTML(wizard({})).document.querySelector('[name=intervalUnit]');
 assert.deepEqual([...units.querySelectorAll('option')].map(o=>[o.value,o.textContent]),[
  ['minutes','Minutes'],['hours','Hours'],['days','Days']
 ]);
 assert.ok(units.hasAttribute('disabled'));
 const spec={feeds:[],sites:[],topics:[],interval:360};
 const project={id:'hourly',name:'G20',collectionMode:'scheduled',intervalUnit:'hours',spec};
 const form=parseHTML(wizard({},project)).document;
 assert.equal(form.querySelector('[name=intervalUnit] [selected]').value,'hours');
 const input=form.querySelector('#project-interval');
 assert.equal(input.value,'6');
 assert.equal(input.dataset.unit,'hours');
 assert.equal(input.getAttribute('max'),'720');
 assert.equal(input.getAttribute('step'),'1');
 assert.equal(input.hasAttribute('disabled'),false);
 const view=parseHTML(workspace({smartSubscriptions:[project]},{id:project.id,tab:'rules'})).document;
 assert.match(view.querySelector('.project-rules').textContent,/6 hours/);
});

test('project interval units, 14-day window and project heading survive editing',()=>{
 const spec={feeds:[],sites:[],topics:[],interval:2880,lookbackDays:14};
 const p={id:'daily',name:'G20',collectionMode:'scheduled',intervalUnit:'days',spec};
 const form=parseHTML(wizard({},p)).document;
 assert.equal(form.querySelector('[name=lookbackDays] [selected]').value,'14');
 assert.equal(form.querySelector('[name=intervalUnit] [selected]').value,'days');
 assert.equal(form.querySelector('[name=interval]').value,'2');
 assert.equal(form.querySelector('[name=interval]').getAttribute('max'),'30');
 const legacy=parseHTML(wizard({},{...p,intervalUnit:undefined})).document;
 assert.equal(legacy.querySelector('[name=interval]').value,'2880');
 const view=parseHTML(workspace({smartSubscriptions:[p]},{id:p.id,tab:'rules'})).document;
 assert.equal(view.querySelector('.project-mast').firstElementChild.tagName,'H2');
 assert.match(view.querySelector('.project-rules').textContent,/14 days/);
 assert.match(view.querySelector('.project-rules').textContent,/2 days/);
});

test('each collection keeps its own escaped, initially collapsed issues',async()=>{
 const {smartHistoryBody}=await import('../public/smart-ui.js');
 const run={startedAt:Date.now(),accepted:0,updated:0,failed:0,filtered:0,unchanged:0,status:'partial'};
 const error='bing news · bing news · parsing error';
 const html=smartHistoryBody({preferences:{timeZone:'UTC'}},{id:'s',error,history:[
  {...run,id:'new',channels:[{channel:'bing news',reason:'bing news · parsing error',status:'partial',count:10}],channelErrors:[error]},
  {...run,id:'old',error:'HTTP 401 <script>unsafe</script>'}
 ]});
 const rows=parseHTML(html).document.querySelectorAll('article');
 assert.equal(rows.length,2);
 assert.equal(rows[0].querySelector('.run-issues').hasAttribute('open'),false);
 assert.equal(rows[0].querySelector('.run-issues div').textContent,'bing news · parsing error');
 assert.doesNotMatch(rows[0].textContent,/401/);
 assert.match(rows[1].querySelector('.run-issues').textContent,/401/);
 assert.equal(rows[1].querySelector('script'),null);
});

test('collection rows show their own screening mode, including old decisions and unknown runs',async()=>{
 const {smartHistoryBody}=await import('../public/smart-ui.js');
 globalThis.document=parseHTML('<html lang="zh-CN"></html>').document;
 const row={startedAt:'2026-12-15T12:15:00Z',accepted:0,updated:0,filtered:0,failed:0,unchanged:0};
 const project={id:'s',revision:4,spec:{screeningMode:'title'},currentRun:{...row,id:'now',screeningMode:'title'},
 history:[{...row,id:'a',screeningMode:'full'},{...row,id:'b',queryRevision:4},
 {...row,id:'c',details:{filtered:[{reason:'LLM 复核：无关'}]}},{...row,id:'d'}]};
 const html=smartHistoryBody({documents:[]},project);
 assert.deepEqual([...parseHTML(html).document.querySelectorAll('.smart-title-row strong')].map(n=>n.textContent),
 ['Quick collection','Precise collection','Quick collection','Precise collection','Mode not recorded']);
});

test('preset names, existing subscriptions and citation popovers use English publisher labels',async()=>{
 const {CATALOG}=await import('../catalog.mjs');
 const {sourceLabel,projectLabel,uiMessage}=await import('../public/i18n.js');
 const {inlineWithCitations}=await import('../public/citations.js');
 for(const {name,description,region} of CATALOG){
  assert.doesNotMatch([name,description,region].join(' '),/\p{Script=Han}/u);
  assert.equal(sourceLabel(name),name);
 }
 const oldNames=[
  ['guardian','The Guardian 卫报'],['npr','NPR 美国公共广播'],['dw','DW 德国之声'],
  ['france24','France 24 法兰西24'],['aljazeera','Al Jazeera 半岛电视台'],
  ['abc','ABC 澳大利亚广播公司'],['cna','CNA 亚洲新闻台'],
  ['japantimes','The Japan Times 日本时报'],['independent','The Independent 独立报'],
  ['euronews','Euronews 欧洲新闻台']
 ];
 for(const [id,old] of oldNames)assert.equal(sourceLabel(old),CATALOG.find(item=>item.id===id).name);
 assert.equal(projectLabel({legacy:true,name:'The Guardian 卫报'}),'The Guardian');
 assert.equal(projectLabel({name:'用户新闻项目'}),'用户新闻项目');
 assert.equal(uiMessage('DW 德国之声 · 读取失败'),'DW · Fetch failed');
 assert.equal(sourceLabel('产品使用示例'),'Newstrack demo');
 assert.equal(sourceLabel('The New York Times 纽约时报'),'The New York Times');
 const citation={docId:'a',paragraphId:'p1',number:1,page:2,sourceName:'DW 德国之声',title:'Story',text:'Original passage'};
 const html=inlineWithCitations('A fact [1]',[citation]);
 assert.doesNotMatch(html,/\p{Script=Han}/u);
 assert.match(html,/DW<\/span>/);
 assert.match(html,/Page 2 · Paragraph p1/);
 assert.equal(citation.sourceName,'DW 德国之声');
});

test('Issue details translate saved publisher search warnings and keep the cause of each failure',()=>{
 const reason='brave · too many requests · 无法确认部分报道的原文地址';
 const old='媒体定向搜索';
 const current='官网搜索与新闻索引';
 const run={
  id:'historical',startedAt:Date.now(),accepted:0,updated:0,failed:0,filtered:0,status:'partial',
  channelErrors:[old+' · '+reason,old+' · 无法确认部分报道的原文地址'],
  channels:[
   {channel:old,reason,status:'partial',count:3},
   {channel:current,reason:'bbc.com 超时 · example.org 读取失败',status:'partial',count:0},
   {channel:'媒体公开索引',reason:'来源返回 HTTP 429',status:'limited',count:0}
  ]
 };
 const html=smartHistoryBody({preferences:{timeZone:'UTC'}},{id:'project',history:[run]});
 const issues=parseHTML(html).document.querySelector('.run-issues');
 assert.match(issues.textContent,/Issue details · 4/);
 assert.doesNotMatch(html,/\p{Script=Han}|Collection failed\. Please try again|Something went wrong/u);
 const rows=[...issues.querySelectorAll('div')].map(row=>row.textContent);
 assert.equal(rows[0],'Targeted publisher search · brave · too many requests · Could not verify the original URLs for some stories.');
 assert.equal(rows[1],'Targeted publisher search · Could not verify the original URLs for some stories.');
 assert.match(rows[2],/Publisher sites and news indexes.*bbc.com.*Timed out.*example.org.*Fetch failed/);
 assert.match(rows[3],/Public publisher index.*HTTP 429/);
 assert.equal(run.channels[0].reason,reason);
});
