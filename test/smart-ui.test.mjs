import {wizard,workspace,taskStatus,inboxProgress} from '../public/projects-ui.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {openModelEditor} from '../public/model-editor.js';
import {smartReaderPanel,smartInboxFilters,smartHistoryBody,refreshLiveRun} from '../public/smart-ui.js';
import {localize,setLanguage} from '../public/i18n.js';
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
 assert.equal(button().textContent,'过滤 2');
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
test('Jev settings and smart subscription pages localize chrome while preserving prompts, labels and news evidence',()=>{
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
 setLanguage('en');localize();assert.match(document.body.textContent,/Verify and save/);assert.equal(document.querySelector('[name=prompt]'),null);assert.ok(document.querySelector('.project-rules').textContent.includes(prompt));assert.match(document.querySelector('.project-badges button').textContent,/正向/);assert.equal(document.querySelector('.smart-evidence q').textContent,'收藏这个词是原文。');setLanguage('zh');
});

test('collection elapsed and estimated total stay scoped to the same run across slices',()=>{
 const start='2026-12-08T09:00:00Z',now=Date.parse(start)+120000;
 const project={id:'a',name:'A',enabled:true,screeningRunId:'run',queuedForScreening:40,screeningResumeAt:now+15000,
  history:[{id:'run',startedAt:start,candidates:100,msPerStory:2000}]};
 const timing={startedAt:start,total:100,completed:60,msPerStory:2000};
 const db={jobs:[{kind:'smart',status:'running',subscriptionId:'a',createdAt:new Date(now-1000).toISOString(),collectionTiming:timing}],smartSubscriptions:[project]};
 setLanguage('en');
 for(const only of [false,true]){
  assert.match(taskStatus(db,'a',only,now),/Elapsed 2m 0s/);
  assert.match(taskStatus(db,'a',only,now),/Estimated total 4 min/);
 }
 delete timing.msPerStory;
 assert.match(taskStatus(db,'a',true,now),/Estimating/);
 db.jobs=[];setLanguage('zh');
 assert.match(taskStatus(db,'a',true,now),/已耗时 2分0秒/);
 assert.match(taskStatus(db,'a',true,now),/预计总耗时 4 分钟/);
 assert.doesNotMatch(taskStatus(db,'other',false,now),/task-timing/);
 project.history[0].error='HTTP 503';
 assert.match(taskStatus(db,'a',true,now),/估算中/);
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
 assert.equal(line('A'),'生成摘要中 0/10');
 stories[0].summaryState='running';
 assert.equal(line('A'),'生成摘要中 1/10');
 assert.equal(line(''),'生成摘要中 1/11');
 assert.equal(line('B'),'生成摘要中 0/1');
 assert.equal(taskStatus(db,'A',true),'');
 assert.equal(taskStatus(db,'A'),'');
 stories[0].summaryState='ready';
 db.summaryProcessed=['body'];
 assert.equal(line('A'),'生成摘要中 1/10');
 stories[1].summaryState='running';
 assert.equal(line('A'),'生成摘要中 2/10');
 stories[1].summaryState='failed';
 db.summaryProcessed.push(stories[1].id);
 assert.equal(line('A'),'生成摘要中 2/10');
 for(const story of stories.slice(2,-1)){story.summaryState='ready';db.summaryProcessed.push(story.id);}
 stories.at(-1).summaryState='running';
 assert.equal(line('A'),'生成摘要中 10/10');
 stories.at(-1).summaryState='ready';
 assert.equal(line('A'),'摘要生成失败 1 篇');
 assert.equal(taskStatus(db,'A'),'');
 assert.equal(line('B'),'生成摘要中 0/1');
 db.documents.at(-1).summaryState='ready';
 assert.equal(taskStatus(db,''),'');
});

test('inbox distinguishes downloaded text, full summaries and indexed articles',()=>{
 const stories=Array.from({length:235},(_,i)=>({id:i,fullTextState:'ready',knowledgeReady:true,summaryState:i<233?'ready':'missing'}));
 const progress=inboxProgress(stories);
 assert.equal(progress.label,'已生成摘要');
 assert.equal(progress.value,'233/235');
 assert.match(progress.details,/data-retry-incomplete[^]*重试 2 篇/);
 const metrics=parseHTML(progress.details).document.querySelectorAll('.coverage-metric');
 assert.deepEqual([...metrics].map(m=>m.textContent),['已下载正文 235 / 235 篇','已生成摘要 233 / 235 篇','知识已就绪 235 / 235 篇']);
 assert.doesNotMatch(progress.details,/coverage-note|知识已就绪表示/);
 assert.equal(inboxProgress([]),null);
 const first=stories[0];
 assert.equal(inboxProgress([first]).tone,'ready');
 assert.doesNotMatch(inboxProgress([first]).details,/data-retry-incomplete/);
 for(const active of [{summaryState:'queued'},{summaryState:'running'},{fullTextState:'pending'}]){
  assert.doesNotMatch(inboxProgress([...stories,active]).details,/data-retry-incomplete/);
 }
 const failed={fullTextState:'failed',url:'https://example.org/a'};
 const retry=inboxProgress([first,failed,{fullTextState:'feed'},{...first,knowledgeReady:false,summaryState:'failed'},{...first,knowledgeReady:false},{...first,isDemo:true,summaryState:'missing'}]);
 assert.match(retry.details,/重试 3 篇/);
 assert.equal(inboxProgress([{...first,knowledgeReady:false}]).value,'0/1');
 assert.equal(inboxProgress([{...first,summaryState:'snippet'}]).value,'0/1');
 const mixed=inboxProgress([first,{fullTextState:'failed'},{fullTextState:'feed',summaryState:'snippet'}]);
 assert.equal(mixed.tone,'failed');
 assert.match(mixed.details,/data-failed-articles=""/);
 assert.match(mixed.details,/已生成摘要.*1 \/ 1 篇/);
 assert.match(mixed.details,/已下载正文.*1 \/ 3 篇/);
});

test('source wizard keeps bulk actions outside collapsible lists, and separates custom addresses from publisher search',()=>{
 const custom='https://custom.example/rss',site='https://custom.example/';
 const catalog=[{type:'rss',name:'BBC News',region:'United Kingdom',url:'https://bbc.example/feed'}];
 const html=wizard({catalog},{spec:{feeds:[catalog[0].url,custom],sites:[site],engines:['brave'],topics:[],publisherSearch:false}});
 const {document}=parseHTML(html);
 assert.doesNotMatch(html,/搜索媒体或地区|选择此组|定向搜索所选媒体|全网搜索|已配置的搜索服务|Brave|Bing|DuckDuckGo|Google News/i);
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
 const projects=['Environment','G20','Emrin'].map(id=>({id,name:id,history:[]}));
 for(const list of [projects,[]]){
  const page=parseHTML(workspace({smartSubscriptions:list},{tab:'history'})).document;
  const header=page.querySelector('.project-index > header');
  assert.equal(header.querySelector('h1').textContent,'项目 '+list.length);
  assert.ok(header.querySelector('h1 + [data-project-new].primary'));
  assert.equal(header.nextElementSibling.className,'project-index-items');
  assert.equal(page.querySelector('.projects-head'),null);
  assert.equal(page.querySelectorAll('.project-index [data-project-select]').length,list.length);
 }
});

test('hour intervals appear between minutes and days and round trip through the project editor and rules',()=>{
 const units=parseHTML(wizard({})).document.querySelector('[name=intervalUnit]');
 assert.deepEqual([...units.querySelectorAll('option')].map(o=>[o.value,o.textContent]),[
  ['minutes','分钟'],['hours','小时'],['days','天']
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
 assert.match(view.querySelector('.project-rules').textContent,/6 小时/);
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
 assert.match(view.querySelector('.project-rules').textContent,/14 天/);
 assert.match(view.querySelector('.project-rules').textContent,/2 天/);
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
 ['快速采集','精准采集','快速采集','精准采集','模式未记录']);
});
