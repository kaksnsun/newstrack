import {escapeHTML as e} from './citations.js';
import {uiMessage} from './i18n.js';

export function storageRow(storage,ic) {
  return `<section class="local-library" aria-labelledby="library-title">
    <header>
      <h2 id="library-title">Local storage</h2>
      <p>Your projects, stories, briefings, chats and drafts are saved in this folder.</p>
    </header>
    <div class="library-folder">
      ${ic('folder')}
      <div><h3>Folder</h3>
        <button class="library-path" data-storage-action="reveal" title="Open folder"><span data-content>${e(storage?.directory||'—')}</span>${ic('arrow-up-right')}</button>
      </div>
      <button class="btn secondary" data-storage-action="choose">Change folder</button>
    </div>
    <details id="backup-history">
      <summary>${ic('clock-counter-clockwise')}<span>Backup history</span>${ic('caret-down')}</summary>
      <div class="backup-body">
        <div class="backup-tools"><p>Each backup uses additional disk space and includes chats and drafts. Model settings and keys are excluded.</p>
          <button class="btn secondary" data-storage-action="backup">${ic('archive')}<span>Back up now</span></button>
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
  container.innerHTML='<p>Loading backups…</p>';
  try {
    const {backups}=await api('backups');
    container.innerHTML=backups.length?`<ul>${backups.map(item=>{
      const kind=item.kind==='legacy'?'Legacy backup':item.kind==='manual'?'Manual backup':'Before change';
      const date=new Date(item.createdAt);
      const local=new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(date);
      return `<li>
        <time datetime="${e(item.createdAt)}" data-content>${local}</time>
        <span class="backup-type">${kind}</span>
        <span class="backup-name" title="${e(item.name)}">${item.files?e(item.files)+(item.files===1?' file':' files'):'<span data-content>'+e(item.name)+'</span>'}</span>
        <span class="backup-size" data-content>${fileSize(item.bytes)}</span>
        <button class="icon-btn" data-storage-action="reveal" data-backup="${e(item.name)}" title="Show in folder" aria-label="Show in folder">${ic('folder-open')}</button>
      </li>`;
    }).join('')}</ul>`:'<p>No backups yet</p>';
  } catch {
    container.innerHTML='<p>Could not load backup history. <button class="text-btn" data-storage-action="refresh">Retry</button></p>';
  }
}

export function recoveryPage(wordmark,changed=false) {
  return `<main class="library-recovery">
    <header><span class="press-brand">${wordmark}</span></header>
    <h1 class="heading-5">${changed?'Storage location changed':'Data folder unavailable'}</h1>
    <p>${changed?'Reload this page to open the active library.':'Scheduled tasks are paused. Check the folder location and permissions, then reconnect.'}</p>
    <button class="btn primary" data-storage-retry>${changed?'Reload':'Reconnect'}</button>
  </main>`;
}

export async function storageAction(button,{id,api,ic,openModal,flush,toast}) {
  const action=button.dataset.storageAction;
  const panel=button.closest('#backup-history');
  if(action==='refresh')return loadHistory(panel,api,ic);
  if(action==='reveal')return api('storage',{action,id,name:button.dataset.backup});
  if(action==='backup'){
    if(!await flush())return toast('Please save pending chats first.');
    button.querySelector('span').textContent='Backing up…';
    await api('storage',{action,id});
    await loadHistory(panel,api,ic);
    toast('Backup created');
    return;
  }
  if(action!=='choose')return;
  const choice=await api('storage',{id,action});
  if(choice.cancelled||!button.isConnected)return;
  openModal('storage',`<div class="library-dialog">
    <p>New data folder</p>
    <div class="library-target" data-content>${e(choice.directory)}</div>
    <p>All data, backups and model settings, including keys, will be copied. Choose a private folder you trust.</p>
    <p class="muted">Newstrack will save future changes in the new folder. Your original folder will stay intact.</p>
    <div class="form-error" role="alert"></div>
    <footer class="dialog-footer">
      <button class="btn secondary" data-action="close-modal">Cancel</button>
      <button class="btn primary" data-confirm-move>Copy and switch</button>
    </footer>
  </div>`,'Change folder');
  const dialog=document.querySelector('#modal');
  const confirm=dialog.querySelector('[data-confirm-move]');
  const error=dialog.querySelector('.form-error');
  confirm.onclick=async()=>{
    const cancel=event=>event.preventDefault();
    dialog.addEventListener('cancel',cancel);
    const controls=dialog.querySelectorAll('button');
    controls.forEach(el=>el.disabled=true);
    error.textContent='';
    confirm.textContent='Copying library…';
    try {
      if(!await flush())throw Error('Please save pending chats first.');
      await api('storage',{id,action:'move',ticket:choice.ticket});
      location.reload();
    } catch(err) {
      error.textContent=uiMessage(err, 'Could not copy the library. Check the folder permissions and try again.');
      confirm.textContent='Copy and switch';
      controls.forEach(el=>el.disabled=false);
    } finally { dialog.removeEventListener('cancel',cancel); }
  };
}
