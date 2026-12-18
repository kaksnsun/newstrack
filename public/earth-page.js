import {escapeHTML as e,markdown} from './citations.js';
import {createWorldMap} from './world-map.js';
import {localize,sourceLabel,translateUI,uiMessage,storyCount} from './i18n.js';
import {briefingProjectIds} from './briefing-time.js';
let cleanup=null;
function latestMapReport(reports,projectIds,range){
 let latest=null,latestTime=-Infinity;
 for(const report of reports){
  if(!report.text?.trim()||report.deletedAt||(report.status&&report.status!=='completed'))continue;
  // A regenerated edition keeps the original briefing date.
  const date=report.date||report.createdAt?.slice(0,10);
  if(range&&(!date||date<range.from||date>range.to))continue;
  if(projectIds.length&&!briefingProjectIds(report).some(id=>projectIds.includes(id)))continue;
  const time=Date.parse(report.createdAt||date);
  if(time>latestTime){latest=report;latestTime=time;}
 }
 return latest;
}
export function destroyEarth(){cleanup?.();cleanup=null;}
const loadingText='Connecting stories and places…';
function mapFilters(projects,projectIds){
 const chosen=new Set(projectIds),single=projects.find(p=>chosen.has(p.id));
 const caption=chosen.size>1?chosen.size+' projects selected':single?e(single.name):'All projects';
 const option=p=>`<label><input type="checkbox" data-map-project value="${e(p.id)}" ${chosen.has(p.id)?'checked':''}><span data-content>${e(p.name)}</span></label>`;
 return `<div class="layer-heading" id="map-project-label">Projects</div>
 <details class="map-projects" id="radar-project">
  <summary aria-labelledby="map-project-label map-project-value"><span id="map-project-value" ${chosen.size===1?'data-content':''}>${caption}</span></summary>
  <div class="map-project-list" role="group" aria-labelledby="map-project-label">
   <label><input type="checkbox" data-map-project value="" ${chosen.size?'':'checked'}><span>All projects</span></label>
   ${projects.map(option).join('')}
  </div>
 </details>
 <div class="layer-heading" id="map-location-label">Locations</div>
 <div class="map-location-levels" role="group" aria-labelledby="map-location-label">
  <label><input type="checkbox" data-layer="city" checked><span class="layer-symbol city">●</span><span>Cities</span><strong data-city-count title="Number of cities">0</strong></label>
  <label><input type="checkbox" data-layer="country" checked><span class="layer-symbol country">◆</span><span>Countries and regions</span><strong data-country-count title="Number of countries and regions">0</strong></label>
 </div>
 <div class="layer-heading" id="map-reading-label">Reading status</div>
 <div class="map-reading" role="radiogroup" aria-labelledby="map-reading-label">
  <label><input type="radio" name="map-reading" value="all" checked><span>All</span></label>
  <label><input type="radio" name="map-reading" value="saved" data-layer="saved"><span>Saved</span></label>
 </div>
 <div class="layer-status" role="status">
  <span data-earth-count>Loading…</span>
  <button type="button" data-earth-focus="unlocated" data-earth-unlocated hidden></button>
 </div>`;
}
export function earthPage({chatBar='',projects=[],projectId='',projectIds=projectId?[projectId]:[]}){
 return `<section class="earth-page"><h1 class="sr-only">News Map</h1><section class="earth-world monitor-panel"><div class="monitor-panel-head"><h2>GLOBAL SITUATION</h2><span data-monitor-clock data-content></span>${chatBar}<div class="monitor-actions"><button data-map-refresh class="map-tool" aria-label="Refresh news" title="Refresh news"><img src="/icons/arrows-clockwise.svg" alt=""></button></div></div><div class="earth-globe" data-earth-globe><canvas tabindex="0" role="img" aria-label="World news map. Drag or use the arrow keys to pan. Use plus and minus to zoom."></canvas><button class="map-layers-toggle" data-map-layers aria-expanded="false" aria-controls="monitor-layers">Layers</button><aside class="map-layers" id="monitor-layers"><div class="monitor-range"><button data-earth-range="today">Today</button><button data-earth-range="yesterday">Yesterday</button><button data-earth-range="week">7 days</button><button data-earth-range="all">All</button></div><details class="monitor-custom-date"><summary>Custom dates</summary><div class="date-range"><input type="date" data-earth-from aria-label="Start date" ><input type="date" data-earth-to aria-label="End date" ></div></details>${mapFilters(projects,projectIds)}</aside><section class="map-preview" data-earth-detail aria-live="polite" hidden></section><div class="map-zoom"><button data-map-zoom="in" aria-label="Zoom in">+</button><button data-map-zoom="out" aria-label="Zoom out">−</button><button data-map-reset aria-label="Reset map">⌂</button></div><div class="map-legend"><span>Legend</span><span><i class="city"></i>City stories</span><span><i class="country"></i>Countries and regions</span></div><span class="map-credit">Natural Earth · World Atlas</span><div class="earth-loading" data-earth-loading>${loadingText}</div></div><div class="monitor-map-foot"><details class="map-method"><summary aria-label="About map locations" title="About map locations"><img src="/icons/info.svg" alt=""></summary><p>Markers show where an event happened or a policy applies. Each number counts stories. A story can appear in more than one location.</p></details><details class="map-location-index"><summary>Browse all places</summary><div class="earth-place-index" data-earth-places></div></details></div></section><div class="monitor-bottom"><section class="monitor-panel monitor-news"><div class="monitor-panel-head"><h2>NEWS FEED</h2><span class="panel-status" data-feed-count></span><button class="monitor-link" data-go="inbox" aria-label="Open inbox" title="Open inbox"><img src="/icons/arrow-right.svg" alt=""></button></div><div class="monitor-project-tabs" role="group" aria-label="Project scope"><button data-radar-project="" aria-pressed="${!projectIds.length}">All projects</button>${projects.map(p=>`<button data-radar-project="${e(p.id)}" aria-pressed="${projectIds.includes(p.id)}" data-content>${e(p.name)}</button>`).join('')}</div><div class="monitor-feed" data-monitor-feed></div></section><section class="monitor-panel monitor-visuals"><div class="monitor-panel-head"><h2>IN PICTURES</h2></div><div class="monitor-image-grid" data-monitor-images></div></section><aside class="monitor-panel earth-summary">
 <div class="monitor-panel-head"><h2>LATEST BRIEF</h2><button class="monitor-full-report" data-earth-report hidden>Read full edition →</button></div>
 <div class="monitor-brief" aria-live="polite"></div></aside></div></section>`;
}
export function mountEarth(root,{today,timeZone,onReport,getReports=()=>[],filters={},documents=[],projectId='',projectIds=projectId?[projectId]:[]}){
 destroyEarth();const controller=new AbortController(),meta=new Map(documents.map(d=>[d.id,d]));let map=null,data=null,view=null,disposed=false,sequence=0,loadSequence=0;
 let period=filters.preset||'all';
 const custom=period==='custom';
 let range=custom?filters.range:preset(period);
 const fromInput=root.querySelector('[data-earth-from]'),toInput=root.querySelector('[data-earth-to]');
 fromInput.value=range.from;toInput.value=range.to;toInput.min=range.from;
 root.querySelector('.monitor-custom-date').open=custom;
 const layers=[...root.querySelectorAll('[data-layer]')];
 for(const layer of layers)layer.checked=filters.layers?.[layer.dataset.layer]??(layer.dataset.layer!=='saved');
 root.querySelector('[name=map-reading][value=all]').checked=!root.querySelector('[data-layer=saved]').checked;
 function remember(){
  filters.preset=period;
  filters.range=range;
  filters.layers=Object.fromEntries(layers.map(el=>[el.dataset.layer,el.checked]));
 }
 let report;
 function updateSummary(){
  if(disposed)return;
  const next=latestMapReport(getReports(),projectIds,period==='all'?null:range);
  if(next===report||next&&next.id===report?.id)return;
  report=next;
  const panel=root.querySelector('.earth-summary'),body=panel.querySelector('.monitor-brief');
  panel.querySelector('[data-earth-report]').hidden=!report;
  if(report){
   const snapshot=report.templateSnapshot;
   const template=snapshot?.builtIn===false?report.templateName:snapshot?.english||translateUI(report.templateName||'');
   const title=[report.projectName,template].filter(Boolean).join(' · ');
   body.innerHTML=`<div class="monitor-brief-meta" data-content><strong>${e(title)}</strong><time>${e(report.date||report.createdAt.slice(0,10))}</time></div>
    <div class="prose earth-report-preview" data-content>${markdown(report.text.slice(0,1800),report.citations,true,{numbered:true})}</div>`;
  }else{
   body.innerHTML='<div class="monitor-empty"><p>No briefings match the selected projects and dates.</p><button data-earth-report>View all briefings →</button></div>';
  }
  body.scrollTop=0;
  localize(panel);
 }
 const loading=root.querySelector('[data-earth-loading]'),detail=root.querySelector('[data-earth-detail]'),index=root.querySelector('[data-earth-places]');
 const allArticles=()=>{const unique=new Map();for(const a of [...data.groups.flatMap(g=>g.articles),...data.unlocated])unique.set(a.id,{...meta.get(a.id),...a});return [...unique.values()].sort((a,b)=>Date.parse(b.publishedAt||b.collectedAt||b.day)-Date.parse(a.publishedAt||a.collectedAt||a.day));};
 const checked=name=>root.querySelector('[data-layer="'+name+'"]').checked;
 function eligible(a){return !checked('saved')||meta.get(a.id)?.saved;}
 const publisher=article=>e(sourceLabel(article.sourceName,article.url||meta.get(article.id)?.url));
 function story(article){return `<button class="earth-story" data-open="${e(article.evidenceDocId||article.id)}" ${article.paragraphId?`data-paragraph="${e(article.paragraphId)}"`:''}><span class="monitor-story-meta" data-content>${publisher(article)} · ${e(article.day)}</span><strong data-content>${e(article.title)}</strong>${article.evidence?`<small><span>${article.relation==='applies'?'Policy jurisdiction':'Event location'}</span> · <span data-content>${e(article.evidence)}</span></small>`:article.pendingLocation?'<small>Location awaiting review</small>':''}</button>`;}
 function show(place){
  root.querySelector('[data-earth-globe]').classList.remove('layers-open');
  root.querySelector('[data-map-layers]').setAttribute('aria-expanded','false');
  detail.hidden=false;const articles=place.id==='unlocated'?view.unlocated:place.articles;detail.innerHTML=`<button class="map-preview-close" data-map-close aria-label="Close regional stories">×</button><h2><span data-content>${e(place.id==='unlocated'?'Unlocated':place.en)}</span> <span>${storyCount(articles.length)}</span></h2><p>${place.id==='unlocated'?'Stories without a clear location stay off the map.':place.level==='city'?'City stories':'Country or region'}</p><div class="earth-detail-stories">${articles.map(story).join('')||'<p class="monitor-empty">No stories in this date range.</p>'}</div>`;localize(root);}
 function feed(){const articles=allArticles().filter(eligible);root.querySelector('[data-feed-count]').textContent=storyCount(articles.length);root.querySelector('[data-monitor-feed]').innerHTML=articles.length?articles.slice(0,40).map(a=>`<button class="monitor-feed-item" data-open="${e(a.id)}"><span class="feed-dot ${a.read?'read':''}"></span><div><span class="monitor-story-meta" data-content>${publisher(a)} <time>${e((a.publishedAt||a.collectedAt)?new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(a.publishedAt||a.collectedAt)):'')}</time></span><strong data-content>${e(a.title)}</strong></div><span class="feed-arrow">↗</span></button>`).join(''):'<div class="monitor-empty">No stories match these filters.</div>';
 const images=articles.filter(a=>a.thumbnail?.available).slice(0,8);root.querySelector('[data-monitor-images]').innerHTML=images.length?images.map(a=>`<button class="monitor-image" data-open="${e(a.id)}"><img src="/api/thumbnail?id=${encodeURIComponent(a.id)}" alt="" loading="lazy"><span data-content><small>${publisher(a)}</small><strong>${e(a.title)}</strong></span></button>`).join(''):'<div class="monitor-empty"><p>No story images</p></div>';}
 function showError(error){
  const fallback='Could not load the news map.';
  loading.hidden=false;
  loading.innerHTML=`<span>${e(uiMessage(error,fallback)||fallback)}</span><button data-earth-retry>Reload</button>`;
  localize(root);
 }
 let worldPromise;function worldData(){return worldPromise??=fetch('/data/world-countries.json',{signal:controller.signal}).then(r=>{if(!r.ok)throw new Error('Could not load map data.');return r.json();}).catch(error=>{worldPromise=null;throw error;});}
 async function apply(){
  if(!data)return;
  const current=++sequence;
  map?.destroy();map=null;detail.hidden=true;
  const groups=data.groups.map(g=>({...g,articles:g.articles.filter(eligible)})).filter(g=>g.articles.length);
  // Layer visibility changes markers, not whether a story has a known location.
  const located=new Set(groups.flatMap(g=>g.articles.map(a=>a.id)));
  const visible=groups.filter(g=>checked(g.level==='city'?'city':'country'));
  view={groups:visible.map(g=>({...g,count:g.articles.length})),unlocated:data.unlocated.filter(eligible)};
  root.querySelector('[data-earth-count]').textContent=storyCount(located.size,'located');
  const unknown=root.querySelector('[data-earth-unlocated]');
  unknown.hidden=false;unknown.disabled=!view.unlocated.length;
  unknown.textContent=storyCount(view.unlocated.length,'unlocated');
  root.querySelector('[data-city-count]').textContent=groups.filter(g=>g.level==='city').length;
  root.querySelector('[data-country-count]').textContent=groups.filter(g=>g.level!=='city').length;
  index.innerHTML=view.groups.map(g=>`<button class="earth-place-chip" data-earth-focus="${e(g.id)}"><span data-content>${e(g.en)}</span><strong>${g.count}</strong></button>`).join('')+`<button class="earth-place-chip" data-earth-focus="unlocated"><span>Unlocated</span><strong>${view.unlocated.length}</strong></button>`;
  feed();
 try{const world=await worldData();if(disposed||current!==sequence)return;map=createWorldMap(root.querySelector('[data-earth-globe]'),world,view.groups,{onSelect:show});loading.hidden=true;localize(root);}catch(error){if(error.name==='AbortError'||disposed)return;showError(error);}}
 function preset(name){
  const end=new Date(today+'T12:00:00Z');
  if(name==='yesterday')end.setUTCDate(end.getUTCDate()-1);
  const start=new Date(end);
  if(name==='week')start.setUTCDate(start.getUTCDate()-6);
  return {from:name==='all'?'':start.toISOString().slice(0,10),to:end.toISOString().slice(0,10)};
 }
 async function load(){
  const ticket=++loadSequence;sequence++;data=null;
  loading.hidden=false;loading.textContent=loadingText;
  for(const b of root.querySelectorAll('[data-earth-range]')){
   const active=b.dataset.earthRange===period;
   b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));
  }
  updateSummary();
  try{
   const params=new URLSearchParams(period==='all'?{range:'all',timeZone}:{...range,timeZone});
   for(const id of projectIds)params.append('projectId',id);
   const r=await fetch('/api/earth?'+params,{signal:controller.signal}),value=await r.json();
   if(!r.ok)throw new Error(value.error);
   if(disposed||ticket!==loadSequence)return;
   data=value;
   root.querySelector('[data-monitor-clock]').textContent=new Intl.DateTimeFormat('en-GB',{timeZone,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date())+' · '+timeZone;
   await apply();
  }catch(error){
   if(error.name==='AbortError'||disposed||ticket!==loadSequence)return;
   showError(error);
  }
 }
 function change(event){if(event.target.matches('[data-earth-from],[data-earth-to]')){const from=root.querySelector('[data-earth-from]').value,to=root.querySelector('[data-earth-to]').value;toInput.min=from;if(from&&to&&from<=to){period='custom';range={from,to};remember();load();}else if(from&&to){toInput.setCustomValidity('The end date must be on or after the start date.');toInput.reportValidity();toInput.setCustomValidity('');}}else if(event.target.matches('[data-layer],[name=map-reading]')){remember();apply();}}
 function click(event){const b=event.target.closest('button');if(!b)return;if(b.hasAttribute('data-map-layers')){const open=root.querySelector('[data-earth-globe]').classList.toggle('layers-open');b.setAttribute('aria-expanded',String(open));}if(b.dataset.mapZoom)map?.zoom(b.dataset.mapZoom==='in'?1.3:1/1.3);if(b.hasAttribute('data-map-reset')){map?.reset();detail.hidden=true;}if(b.hasAttribute('data-map-close'))detail.hidden=true;if(b.hasAttribute('data-earth-report'))onReport(report);if(b.hasAttribute('data-earth-retry')||b.hasAttribute('data-map-refresh'))load();if(b.dataset.earthFocus&&view){const place=view.groups.find(g=>g.id===b.dataset.earthFocus);root.querySelector('.map-location-index').open=false;if(place){show(place);map?.focus(place);}else show({id:'unlocated'});}if(b.dataset.earthRange){period=b.dataset.earthRange;range=preset(period);toInput.min=range.from;remember();root.querySelector('[data-earth-from]').value=range.from;root.querySelector('[data-earth-to]').value=range.to;load();}}
 root.addEventListener('click',click);root.addEventListener('change',change);load();cleanup=()=>{disposed=true;controller.abort();map?.destroy();root.removeEventListener('click',click);root.removeEventListener('change',change);};
 return updateSummary;
}
