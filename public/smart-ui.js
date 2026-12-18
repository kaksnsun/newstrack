import {escapeHTML as e} from './citations.js';
export const smartStatus=s=>({completed:'已完成',preparing:'准备中',running:'采集中',waiting:'等待下次采集',paused:'已暂停',failed:'采集未完成',partial:'部分完成'}[s]||s);
const date=(value,db)=>value?new Intl.DateTimeFormat(document.documentElement.lang,{timeZone:db.preferences?.timeZone||'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value)):'—';
export function smartBadges(doc,projects=[]){return `<div class="project-badges">${Object.values(doc.smartMatches||{}).map(m=>`<button data-project-select="${e(m.subscriptionId)}" data-content>${e(projects.find(p=>p.id===m.subscriptionId)?.name||m.subscriptionName)}${m.labels?.length?' · '+m.labels.map(e).join(' / '):''}</button>`).join('')}</div>`;}
export function smartInboxFilters(db,{subscription='',label='',publisher=''}={}){const labels=[...new Set(db.documents.flatMap(d=>(subscription?[d.smartMatches?.[subscription]]:Object.values(d.smartMatches||{})).flatMap(m=>m?.labels||[])))];return `<div class="smart-inbox-filters"><select id="inbox-publisher" aria-label="按信息来源筛选"><option value="">全部信息来源</option>${[...new Set(db.documents.map(d=>d.sourceName))].sort().map(name=>`<option data-content value="${e(name)}" ${publisher===name?'selected':''}>${e(name)}</option>`).join('')}</select>${labels.length?`<select id="inbox-smart-label" aria-label="按项目标签筛选"><option value="">全部项目标签</option>${labels.map(l=>`<option data-content value="${e(l)}" ${label===l?'selected':''}>${e(l)}</option>`).join('')}</select>`:''}</div>`;}
function outcomeButton(run,type,label){
 const text=label+' '+run[type];
 if(!run[type])return `<span>${text}</span>`;
 const panel='outcome-'+run.id+'-'+type;
 return `<button type="button" class="outcome-count" data-outcome aria-controls="${e(panel)}" aria-expanded="false">${text}</button>`;
}
function outcomeItems(run,type,projectId,entries){
 return entries.map(item=>{
  let href='';try{const u=new URL(item.url);if(['https:','http:'].includes(u.protocol)&&!u.username&&!u.password)href=u.href;}catch{}
  return `<li>${item.provenance?`<small>${item.provenance==='inferred'?'推定标题 · 未核实':'事后复核'}</small>`:''}
   ${href?`<a href="${e(href)}" target="_blank" rel="noopener noreferrer" data-content>${e(item.title||href)} ↗</a>`:`<strong data-content>${e(item.title||'')}</strong>`}
   ${item.snippet?`<p class="muted" data-content>${e(item.snippet)}</p>`:''}
   <p ${item.excluded||item.reason==='标题和摘要未通过相关性审核'||item.reason==='标题和摘要缺少相关线索'?'':'data-content'}>${e(item.reason)}</p>
   ${href&&!item.excluded?`<div class="review-actions" data-review-project="${e(projectId)}" data-review-run="${e(item.sliceId||run.id)}" data-review-type="${type}" data-review-url="${e(item.url)}">
   ${item.documentId?`<button class="text-btn" data-open="${e(item.documentId)}">阅读新闻</button>`:''}
   ${item.documentId&&run.status!=='running'?'<button class="text-btn" data-review-action="suggest">调整项目规则</button>':''}
   ${!item.documentId&&(type==='filtered'||item.archiveKey)?'<button class="btn secondary small" data-review-action="include">加入收件箱</button>':''}
   ${(!item.documentId&&type==='failed')||item.pendingFullText?'<button class="text-btn" data-review-action="retry">重新获取正文</button>':''}
   ${!item.documentId?'<button class="text-btn" data-review-action="link">仅保存链接</button>':''}<span role="status"></span></div>`:''}</li>`;
 }).join('');
}
const pendingDetails='<p data-pending-details>部分明细将在本批筛选结束后显示。</p>';
function outcomePanel(run,type,projectId){
 if(!run[type])return '';
 const entries=run.details?.[type]||[];
 const items=outcomeItems(run,type,projectId,entries);
 const pending=run.status==='running'&&entries.length<run[type];
 const empty=pending?pendingDetails:items?'':'<p>这次采集未保存逐条明细。</p>';
 return `<div class="outcome-panel" id="outcome-${e(run.id)}-${type}" hidden><ul>${items}</ul>${empty}</div>`;
}
function runMode(run,project){
 if(run.screeningMode)return run.screeningMode;
 // Legacy records predate the mode snapshot. Only use matching revisions or mode-specific decisions.
 if(run.queryRevision!=null&&run.queryRevision===project.revision&&project.spec)
  return project.spec.screeningMode==='title'?'title':'full';
 const reasons=run.details?.filtered||[];
 if(reasons.some(item=>/^标题未匹配关注需求|^标题缺少关注对象/.test(item.reason)))return 'title';
 if(reasons.some(item=>/^(Jev 初筛未通过|LLM 复核)：/.test(item.reason)))return 'full';
}
function runTimes(run,project,db){
 const mode=runMode(run,project);
 const label=mode==='title'?'快速采集':mode==='full'?'精准采集':'模式未记录';
 const start=Date.parse(run.startedAt),end=Date.parse(run.finishedAt);
 if(!Number.isFinite(start))return '<span class="caption-5 muted">—</span>';
 const stamp=`<time datetime="${e(run.startedAt)}">${date(run.startedAt,db)}</time>`;
 let elapsed='';
 if(Number.isFinite(end)&&end>=start){
  const seconds=Math.floor((end-start)/1000);
  const units=[[Math.floor(seconds/3600),'小时'],[Math.floor(seconds/60)%60,'分钟'],[seconds%60,'秒']];
  const value=units.filter(([n])=>n>0).map(([n,unit])=>`${n} <span>${unit}</span>`).join(' ');
  const label=run.id===project.screeningRunId&&run.pending?'截至上批耗时':'耗时';
  elapsed=` · <span class="run-duration"><span>${label}</span> <time datetime="PT${seconds}S">${value||'<span>不足 1 秒</span>'}</time></span>`;
 }
 return `<span class="caption-5 muted">${stamp} · <strong>${label}</strong>${elapsed}</span>`;
}
function runStoryButton(db,project,run,type,label){
 const total=run[type]||0;
 const count=total?runStories(db,project,run,type).length:0;
 const button=count?`<button type="button" class="outcome-count" data-run-stories="${e(run.id)}" data-run-kind="${type}"><span>${label}</span> ${count}</button>`:`<span><span>${label}</span> 0</span>`;
 if(count>=total)return button;
 const ids=run.documentIds?.[type];
 const deletedIds=new Set(db.documents.filter(d=>d.deletedAt).map(d=>d.id));
 const deleted=ids?.length===total&&ids.filter(id=>deletedIds.has(id)).length===total-count;
 return `${button}<span class="muted"><span>${deleted?'已删除':'不可查看'}</span> ${total-count}</span>`;
}
export function runStories(db,project,run,type){
 if(!['accepted','updated'].includes(type))return [];
 const ids=run.documentIds?.[type];
 if(ids){
  const byId=new Map(db.documents.map(d=>[d.id,d]));
  return [...new Set(ids)].map(id=>byId.get(id)).filter(d=>d&&!d.deletedAt&&!d.readerOnly);
 }
 // Old records have only counters. Recover available versions from their
 // project match and archive timestamps, and label these results accordingly.
 return db.documents.filter(d=>{
  const matched=d.smartMatches?.[project.id]?.createdAt;
  return !d.deletedAt&&!d.readerOnly&&matched>=run.startedAt&&matched<=run.finishedAt
   && d.collectedAt>=run.startedAt&&d.collectedAt<=run.finishedAt
   && (type==='updated'?!!d.previousVersion:!d.previousVersion&&d.sourceId===project.sourceId);
 });
}
export function liveRunNumbers(run,db,project){
 if(run.discovered==null)return '<span>正在查找候选报道</span>';
 const count=(label,value)=>`<span><span>${label}</span> ${value}</span>`;
 return [
  count('候选',run.candidates),count('已处理',run.processed),
  runStoryButton(db,project,run,'accepted','新增'),runStoryButton(db,project,run,'updated','更新'),
  outcomeButton(run,'filtered','过滤'),count('未变化',run.unchanged),
  outcomeButton(run,'failed','失败'),count('待筛选',run.pending),
  run.cacheHits?count('复用审核',run.cacheHits):''
 ].join('');
}
function currentRun(project){
 const run=project.currentRun;
 // A preview already running during an upgrade only serves completed slices.
 if(!run||run.details)return run;
 return {...run,details:project.history?.find(r=>r.id===run.id)?.details};
}
export function refreshLiveRun(row,db,project){
 const run=currentRun(project);
 if(!run||row.dataset.currentRun!==run.id)return false;
 const counters=row.querySelector('.smart-run-meta');
 const html=liveRunNumbers(run,db,project);
 const snapshot=[html,run.details?.filtered?.length,run.details?.failed?.length].join('|');
 if(counters.dataset.snapshot===snapshot)return false;
 const focused=counters.contains(row.ownerDocument.activeElement)?row.ownerDocument.activeElement.getAttribute('aria-controls'):null;
 counters.innerHTML=html;
 counters.dataset.snapshot=snapshot;
 if(run.discovered==null)return true;
 for(const type of ['filtered','failed']){
  if(!run[type])continue;
  const id='outcome-'+run.id+'-'+type;
  const panel=row.ownerDocument.getElementById(id);
  if(!panel){
   row.insertAdjacentHTML('beforeend',outcomePanel(run,type,project.id));
   continue;
  }
  // Outcomes are appended in screening order. Keep the open panel and its
  // existing controls in place while the next decisions arrive.
  const list=panel.querySelector('ul');
  const added=run.details?.[type]?.slice(list.children.length);
  if(added?.length)list.insertAdjacentHTML('beforeend',outcomeItems(run,type,project.id,added));
  const notice=panel.querySelector('[data-pending-details]');
  if(list.children.length>=run[type])notice?.remove();
  else if(!notice)panel.insertAdjacentHTML('beforeend',pendingDetails);
  const button=counters.querySelector('[aria-controls="'+id+'"]');
  if(!panel.hidden)button.setAttribute('aria-expanded','true');
  if(focused===id)button.focus({preventScroll:true});
 }
 return true;
}
function runIssues(run,project){
 const problems=new Set(run.channelErrors||[]);
 for(const c of run.channels||[])if(c.reason)problems.add(c.channel+' · '+c.reason);
 const error=run.error||(!problems.size&&!run.failed&&run===project.history?.[0]&&!project.currentRun&&project.error);
 if(error&&!problems.has(error)&&error!==[...problems].join(' · '))problems.add(error);
 for(const {channel,reason} of run.channels||[]){
  const prefix=channel+' · ';
  if(reason?.startsWith(prefix)&&problems.delete(prefix+reason))problems.add(reason);
 }
 if(!problems.size)return '';
 return `<details class="run-channels run-issues"><summary><span>异常详情</span> · ${problems.size}</summary>${[...problems].map(reason=>`<div data-content>${e(reason)}</div>`).join('')}</details>`;
}
function channelRow(c){
 const status=({ok:'已完成',partial:'部分完成',empty:'无匹配结果',limited:'请求限流',failed:'连接失败'})[c.status]||'';
 const label=`<span ${/^https?:/.test(c.channel)?'data-content':''}>${e(c.channel)}</span> · <span>${status}</span> <small>${e(c.count)}</small>`;
 if(!c.publishers?.length)return `<div>${label}</div>`;
 const counts=(p,k,name)=>p[k]==null?'':`<span><span>${name}</span> ${e(p[k])}${p[k+'Error']?' · <span>读取失败</span>':''}</span>`;
 return `<details class="publisher-counts"><summary>${label}</summary>
 <p>以下为合并渠道前的候选数，入箱数以筛选结果为准。</p>
 ${c.publishers.map(p=>`<div><span data-content>${e(p.domain)}</span>${counts(p,'site','站内搜索')}${counts(p,'index','新闻索引')}</div>`).join('')}</details>`;
}
export function smartHistoryBody(db,s){
 const live=currentRun(s);
 const history=(s.history||[]).filter(r=>r.id!==live?.id);
 const current=live?`<article class="current-run" data-current-run="${e(live.id)}"><div class="smart-title-row">${runTimes(live,s,db)}<span class="smart-status">采集中</span></div><div class="smart-run-meta caption-5">${liveRunNumbers(live,db,s)}</div>${outcomePanel(live,'filtered',s.id)}${outcomePanel(live,'failed',s.id)}</article>`:'';
 return `<div class="smart-history"><p class="caption-5 muted">保留最近 20 次执行记录。内容没有变化时，不会重复入箱。</p>${current}${history.length?history.map(r=>`<article><div class="smart-title-row">${runTimes(r,s,db)}${r.continuation?'<small>继续筛选</small>':''}<span class="smart-status">${smartStatus(r.id===s.screeningRunId&&s.enabled&&['running','preparing'].includes(s.status)?'running':r.id===s.screeningRunId&&s.queuedForScreening&&s.enabled?'等待续筛':r.status==='completed'?'已完成':r.status)}</span></div><div class="smart-run-meta caption-5"><span>候选 ${r.candidates}</span>${Number.isFinite(r.discovered)?`<span><span>本轮发现</span> ${r.discovered}</span><span><span>已处理</span> ${r.accepted+r.updated+r.unchanged+r.filtered+r.failed}</span>`:''}${runStoryButton(db,s,r,'accepted','新增')}${runStoryButton(db,s,r,'updated','更新')}${outcomeButton(r,'filtered','过滤')}<span>未变化 ${r.unchanged}</span>${r.cacheHits?`<span><span>复用审核</span> ${r.cacheHits}</span>`:''}${outcomeButton(r,'failed','失败')}${r.pending?`<span><span>待筛选</span> ${r.pending}</span>`:''}</div>${runIssues(r,s)}${r.channels?.length?`<details class="run-channels"><summary>渠道状态</summary>${r.channels.map(channelRow).join('')}</details>`:''}${outcomePanel(r,'filtered',s.id)}${outcomePanel(r,'failed',s.id)}</article>`).join(''):live||(db.jobs||[]).some(j=>j.kind==='smart'&&j.status==='running'&&(j.subscriptionId||j.key)===s.id)?'':'<p class="body-6 muted">还没有执行记录。</p>'}</div>`;}
export function smartReaderPanel(doc,projects=[]){const matches=Object.values(doc.smartMatches||{});return matches.length?`<section class="smart-reader-panel"><h2 class="title-3">项目入选依据</h2>${matches.map(m=>`<article>${smartBadges({smartMatches:{one:m}},projects)}<p class="body-6" data-content>${e(m.summary)}</p><p class="caption-5 muted" data-content>${e(m.reason)}</p><div class="smart-evidence">${(m.evidence||[]).map(q=>`<button data-open="${e(m.documentId||doc.parentId||doc.id)}" data-paragraph="${e(q.paragraphId)}"><span class="caption-5">查看原文依据 →</span><q data-content>${e(q.quote)}</q></button>`).join('')}</div></article>`).join('')}</section>`:'';}
