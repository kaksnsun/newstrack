import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseHTML} from 'linkedom';
import {escapeHTML,markdown} from '../public/citations.js';
import {sourceLabel,translateUI,uiMessage,storyCount} from '../public/i18n.js';
import {briefingProjectIds} from '../public/briefing-time.js';
async function monitor(){
 const source=(await readFile(new URL('../public/earth-page.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replaceAll('export function ','function ');
 const create=new Function('fetch','createWorldMap','e','markdown','localize','sourceLabel','storyCount','translateUI','uiMessage','briefingProjectIds',source+';return {earthPage,mountEarth,destroyEarth};');
 return (fetch,map)=>create(fetch,map,escapeHTML,markdown,()=>{},sourceLabel,storyCount,translateUI,uiMessage,briefingProjectIds);
}
test('monitor filters real stories by project, saved status and layer without duplicate feed entries; disposal aborts requests',async()=>{
 const {document,window}=parseHTML('<html><body><main></main></body></html>');let calls=[],requests=[],aborted;
 const docs=[{id:'a',title:'Original A',sourceName:'The Guardian 卫报',url:'https://www.theguardian.com/story',publishedAt:'2026-11-10T01:00:00Z',day:'2026-11-10',topic:'AI',read:false,saved:true,thumbnail:{available:true}},{id:'b',title:'Original B',sourceName:'测试媒体',publishedAt:'2026-11-10T02:00:00Z',day:'2026-11-10',topic:'Economy',read:true,saved:false}];
 const data={groups:[{id:'london',label:'伦敦',en:'London',lon:0,lat:51,level:'city',articles:docs},{id:'uk',label:'英国',en:'UK',lon:0,lat:54,level:'country',articles:[docs[0]]}],unlocated:[]};
 const run=await monitor();
 const api=run(async(url,options)=>{requests.push(url);aborted=options.signal;return{ok:true,json:async()=>url.startsWith('/api/')?structuredClone(data):{}};},(root,t,groups)=>{calls.push(groups);return{destroy(){},focus(){},zoom(){},reset(){}};});
 const root=document.querySelector('main');const projects=[{id:'uk',name:'UK coverage'}];
 root.innerHTML=api.earthPage({today:'2026-11-10',report:null,projects,projectId:'uk'});
 assert.equal(root.querySelector('[data-radar-project="uk"]').getAttribute('aria-pressed'),'true');
 assert.equal(root.querySelector('[data-radar-project="uk"]').textContent,'UK coverage');for(const input of root.querySelectorAll('input[type=checkbox]'))input.checked=input.hasAttribute('checked');
 const flush=async()=>{await new Promise(setImmediate);};
 api.mountEarth(root,{today:'2026-11-10',timeZone:'Asia/Shanghai',onReport(){},documents:[docs[0],{...docs[1],url:'https://www.outlet.example/story'}],projectId:'uk'});await flush();assert.ok(requests.some(url=>url.includes('projectId=uk')));
 assert.equal(root.querySelectorAll('.monitor-feed-item').length,2);assert.equal(root.querySelectorAll('.monitor-image').length,1);assert.equal(calls.at(-1).length,2);
 assert.equal(root.querySelector('.monitor-image small').textContent,'The Guardian');
 assert.match(root.querySelector('.monitor-feed-item[data-open=a] .monitor-story-meta').textContent,/^The Guardian /);
 root.querySelector('[data-earth-focus=london]').click();
 assert.equal(root.querySelector('.map-preview h2').textContent,'London 2 stories');
 assert.match(root.querySelector('.earth-story .monitor-story-meta').textContent,/^The Guardian /);
 assert.match(root.querySelector('.earth-story[data-open=b] .monitor-story-meta').textContent,/^outlet\.example /);
 assert.doesNotMatch(root.innerHTML,/\p{Script=Han}/u);
 const saved=root.querySelector('[data-layer=saved]');saved.checked=true;saved.dispatchEvent(new window.Event('change',{bubbles:true}));await flush();assert.equal(root.querySelectorAll('.monitor-feed-item').length,1);assert.equal(calls.at(-1)[0].articles[0].id,'a');
 saved.checked=false;saved.dispatchEvent(new window.Event('change',{bubbles:true}));await flush(); const city=root.querySelector('[data-layer=city]');city.checked=false;city.dispatchEvent(new window.Event('change',{bubbles:true}));await flush();assert.equal(calls.at(-1).length,1);assert.equal(calls.at(-1)[0].id,'uk');assert.equal(root.querySelectorAll('.monitor-feed-item').length,2);
 root.querySelector('[data-earth-range=yesterday]').click();await flush();assert.ok(requests.some(url=>url.includes('from=2026-11-09')&&url.includes('to=2026-11-09')));
 api.destroyEarth();assert.equal(aborted.aborted,true);

 const projectIds=['uk','world'];
 projects.push({id:'world',name:'World news'});
 const third={...docs[0],id:'c',title:'No location',thumbnail:null};
 data.unlocated=[third];
 root.innerHTML=api.earthPage({today:'2026-11-10',projects,projectIds});
 assert.deepEqual([...root.querySelectorAll('.layer-heading')].map(el=>el.textContent),['Projects','Locations','Reading status']);
 assert.equal(root.querySelector('[data-layer=unread]'),null);
 assert.equal(root.querySelectorAll('[data-map-project][checked]').length,2);
 assert.equal(root.querySelector('#map-project-value').textContent,'2 projects selected');
 for(const input of root.querySelectorAll('input'))input.checked=input.hasAttribute('checked');
 api.mountEarth(root,{today:'2026-11-10',timeZone:'Asia/Shanghai',documents:[...docs,third],projectIds});
 await flush();
 const url=requests.filter(u=>u.startsWith('/api/earth?')).at(-1);
 assert.deepEqual(new URL(url,'http://localhost').searchParams.getAll('projectId'),projectIds);
 const counts=()=>['data-earth-count','data-earth-unlocated','data-feed-count'].map(key=>root.querySelector('['+key+']').textContent);
 assert.deepEqual(counts(),['2 located stories','1 unlocated story','3 stories']);
 const toggle=async(name,checked)=>{
  const el=root.querySelector('[data-layer='+name+']');
  el.checked=checked;el.dispatchEvent(new window.Event('change',{bubbles:true}));await flush();
 };
 await toggle('city',false);
 assert.deepEqual(counts(),['2 located stories','1 unlocated story','3 stories']);
 await toggle('saved',true);
 assert.deepEqual(counts(),['1 located story','1 unlocated story','2 stories']);
 root.querySelector('[data-earth-unlocated]').click();
 assert.equal(root.querySelector('.earth-story').dataset.open,'c');
 api.destroyEarth();
});

test('map starts unfiltered and opens the newest published edition matching the selected projects and briefing dates',async t=>{
 const {document,window}=parseHTML('<html><body><main></main></body></html>');
 const root=document.querySelector('main'),requests=[],opened=[];
 const run=await monitor();
 const api=run(async url=>{
  requests.push(url);
  return {ok:true,json:async()=>({groups:[],unlocated:[]})};
 },()=>({destroy(){}}));
 t.after(api.destroyEarth);
 const projects=[{id:'a',name:'A'},{id:'b',name:'B'},{id:'c',name:'C'}];
 const edition=(id,date,ids,hour='10')=>({id,text:id,projectIds:ids,templateProjectIds:[],date,createdAt:date+'T'+hour+':00:00Z'});
 const older=edition('old G20','2026-12-07',[]);
 delete older.templateProjectIds;older.projectId='a';
 const reports=[edition('first','2026-12-17',['b']),older,
  {...edition('latest','2026-12-17',['b','c'],'12'),kind:'delta'},
  {...edition('failed','2026-12-18',['b']),status:'failed'},edition('','2026-12-18',['a'])];
 const filters={};
 function mount(projectIds=[],state=filters){
  api.destroyEarth();
  root.innerHTML=api.earthPage({projects,projectIds});
  return api.mountEarth(root,{today:'2026-12-18',timeZone:'Asia/Shanghai',projectIds,filters:state,
   getReports:()=>reports,onReport:r=>opened.push(r?.id)});
 }
 const preview=()=>root.querySelector('.earth-report-preview')?.textContent;
 const clickPeriod=period=>root.querySelector('[data-earth-range='+period+']').click();
 const change=el=>el.dispatchEvent(new window.Event('change',{bubbles:true}));
 mount();
 assert.match(requests[0],/range=all/);
 assert.doesNotMatch(requests[0],/projectId/);
 assert.equal(root.querySelector('[data-earth-range=all]').getAttribute('aria-pressed'),'true');
 assert.equal(root.querySelector('[data-map-project][checked]').value,'');
 for(const layer of ['country','city'])assert.equal(root.querySelector('[data-layer='+layer+']').checked,true);
 assert.equal(root.querySelector('[name=map-reading][value=all]').checked,true);
 assert.equal(root.querySelector('.earth-summary h2').textContent,'LATEST BRIEF');
 assert.equal(preview(),'latest');
 assert.equal(root.querySelector('.monitor-brief time').textContent,'2026-12-17');
 root.querySelector('.monitor-full-report').click();assert.deepEqual(opened,['latest']);
 clickPeriod('today');
 assert.equal(preview(),undefined);
 assert.ok(root.querySelector('.monitor-full-report').hidden);
 assert.match(root.querySelector('.monitor-empty p').textContent,/No briefings match/);
 clickPeriod('yesterday');
 assert.equal(preview(),'latest');
 const city=root.querySelector('[data-layer=city]');city.checked=false;change(city);
 mount(['a']);
 assert.equal(preview(),undefined);
 assert.equal(root.querySelector('[data-layer=city]').checked,false);
 assert.equal(root.querySelector('[data-earth-range=yesterday]').getAttribute('aria-pressed'),'true');
 clickPeriod('week');assert.equal(preview(),undefined);
 clickPeriod('all');assert.equal(preview(),'old G20');
 const update=mount(['a','c']);
 assert.equal(preview(),'latest');
 reports.push({...edition('global','2026-12-18',[]),templateName:'综合总结',templateSnapshot:{builtIn:true,english:'Overview'},text:'**全球新闻。** 本日动态 [3]',citations:[{number:3,docId:'doc',paragraphId:'p1'}]});
 update();assert.equal(preview(),'latest');
 const replay={...edition('replay','2026-12-08',['a']),createdAt:'2026-12-18T11:00:00Z'};
 reports.push(replay);update();assert.equal(preview(),'replay');
 clickPeriod('week');assert.equal(preview(),'latest');
 const from=root.querySelector('[data-earth-from]'),to=root.querySelector('[data-earth-to]');
 from.value='2026-12-07';to.value='2026-12-08';change(to);
 assert.equal(preview(),'replay');
 root.querySelector('.monitor-full-report').click();assert.equal(opened.at(-1),'replay');
 reports.pop();update();assert.equal(preview(),'old G20');
 mount([],{});
 assert.equal(root.querySelector('.monitor-brief-meta strong').textContent,'Overview');
 assert.equal(root.querySelector('.earth-report-preview p > strong').textContent,'全球新闻。');
 assert.equal(root.querySelector('.earth-report-preview .evidence-mark > span').textContent,'[3]');
 assert.equal(root.querySelector('[data-layer=city]').checked,true);
});

test('map handles untranslated server errors with an English retry action',async t=>{
 const {document}=parseHTML('<html><body><main></main></body></html>');
 const root=document.querySelector('main'),run=await monitor();
 const api=run(async()=>({ok:false,json:async()=>({error:'后端错误'})}));
 t.after(api.destroyEarth);
 root.innerHTML=api.earthPage({projects:[]});
 api.mountEarth(root,{today:'2026-12-18',timeZone:'Asia/Shanghai'});
 await new Promise(setImmediate);
 assert.equal(root.querySelector('[data-earth-loading] span').textContent,'Could not load the news map.');
 assert.equal(root.querySelector('[data-earth-retry]').textContent,'Reload');
});
