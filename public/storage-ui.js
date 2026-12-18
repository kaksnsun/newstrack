import {escapeHTML as e} from './citations.js';
import {translateUI as t} from './i18n.js';

export function storageRow(storage,ic) {
  return `<section class="local-library" aria-labelledby="library-title">
    <header>
      <h2 id="library-title">本机储存</h2>
      <p>项目、新闻、简报、聊天记录和草稿都保存在以下文件夹。</p>
    </header>
    <div class="library-folder">
      ${ic('folder')}
      <div><h3>文件夹</h3>
        <button class="library-path" data-storage-action="reveal" title="打开文件夹"><span data-content>${e(storage?.directory||'—')}</span>${ic('arrow-up-right')}</button>
      </div>
      <button class="btn secondary" data-storage-action="choose">更改文件夹</button>
    </div>
    <details id="backup-history">
      <summary>${ic('clock-counter-clockwise')}<span>备份历史</span>${ic('caret-down')}</summary>
      <div class="backup-body">
        <div class="backup-tools"><p>备份包含聊天记录和草稿，不含模型配置和密钥。每次备份都会占用额外的本机空间。</p>
          <button class="btn secondary" data-storage-action="backup">${ic('archive')}<span>立即备份</span></button>
        </div>
        <div class="backup-results" aria-live="polite"></div>
      </div>
    </details>
  </section>`;
}

function fileSize(bytes) {
  const unit=Math.min(3,Math.floor(Math.log2(Math.max(1,bytes))/10));
  return Number((bytes/1024**unit).toFixed(1))+' '+['B','KB','MB','GB'][unit];
}

export async function loadHistory(panel,api,ic) {
  const container=panel.querySelector('.backup-results');
  container.innerHTML='<p>正在读取备份…</p>';
  try {
    const {backups}=await api('backups');
    container.innerHTML=backups.length?`<ul>${backups.map(item=>{
      const kind=item.kind==='legacy'?'旧版备份':item.kind==='manual'?'手动备份':'更改前备份';
      const date=new Date(item.createdAt);
      const local=new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(date);
      return `<li>
        <time datetime="${e(item.createdAt)}" data-content>${local}</time>
        <span class="backup-type">${kind}</span>
        <span class="backup-name" title="${e(item.name)}">${item.files?item.files+' 个文件':'<span data-content>'+e(item.name)+'</span>'}</span>
        <span class="backup-size" data-content>${fileSize(item.bytes)}</span>
        <button class="icon-btn" data-storage-action="reveal" data-backup="${e(item.name)}" title="查看备份位置" aria-label="查看备份位置">${ic('folder-open')}</button>
      </li>`;
    }).join('')}</ul>`:'<p>暂无备份</p>';
  } catch {
    container.innerHTML='<p>无法读取备份历史。 <button class="text-btn" data-storage-action="refresh">重试</button></p>';
  }
}

export function recoveryPage(wordmark,changed=false) {
  return `<main class="project-onboarding library-recovery">
    <header><span class="press-brand">${wordmark}</span></header>
    <h1 class="heading-5">${changed?'存储位置已变更':'无法访问数据文件夹'}</h1>
    <p>${changed?'请刷新页面，打开当前资料库。':'定时任务已暂停。请确认文件夹仍在原位并允许读写，然后重新连接。'}</p>
    <button class="btn primary" data-storage-retry>${changed?'刷新页面':'重新连接'}</button>
  </main>`;
}

export async function storageAction(button,{id,api,ic,openModal,flush,toast}) {
  const action=button.dataset.storageAction;
  const panel=button.closest('#backup-history');
  if(action==='refresh')return loadHistory(panel,api,ic);
  if(action==='reveal')return api('storage',{action,id,name:button.dataset.backup});
  if(action==='backup'){
    if(!await flush())return toast('请先保存尚未写入的聊天记录。');
    button.querySelector('span').textContent=t('正在备份…');
    await api('storage',{action,id});
    await loadHistory(panel,api,ic);
    toast('备份已创建');
    return;
  }
  if(action!=='choose')return;
  const choice=await api('storage',{id,action});
  if(choice.cancelled||!button.isConnected)return;
  openModal('storage',`<div class="library-dialog">
    <p>新的数据文件夹</p>
    <div class="library-target" data-content>${e(choice.directory)}</div>
    <p>将复制所有资料、备份历史和模型配置（含密钥）。请仅使用你信任的私人文件夹。</p>
    <p class="muted">复制完成后，新数据只写入新文件夹。原文件夹会保留。</p>
    <div class="form-error" role="alert"></div>
    <footer class="dialog-footer">
      <button class="btn secondary" data-action="close-modal">取消</button>
      <button class="btn primary" data-confirm-move>复制并切换</button>
    </footer>
  </div>`,'更改文件夹');
  const dialog=document.querySelector('#modal');
  const confirm=dialog.querySelector('[data-confirm-move]');
  const error=dialog.querySelector('.form-error');
  confirm.onclick=async()=>{
    const cancel=event=>event.preventDefault();
    dialog.addEventListener('cancel',cancel);
    const controls=dialog.querySelectorAll('button');
    controls.forEach(el=>el.disabled=true);
    error.textContent='';
    confirm.textContent=t('正在复制资料…');
    try {
      if(!await flush())throw Error('请先保存尚未写入的聊天记录。');
      await api('storage',{id,action:'move',ticket:choice.ticket});
      location.reload();
    } catch(err) {
      error.textContent=t(err.message);
      confirm.textContent=t('复制并切换');
      controls.forEach(el=>el.disabled=false);
    } finally { dialog.removeEventListener('cancel',cancel); }
  };
}
