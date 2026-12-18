import {escapeHTML as e} from './citations.js';
import {uiMessage} from './i18n.js';

const savedKeyHint = 'Key saved. Leave blank to keep it.';

export function openModelEditor(role, db, {openModal, api, saved}) {
  const llm = db.profiles.find(p=>p.isDefault) || db.profiles[0];
  const jev = db.smartSettings?.jev;
  const hasJev = db.jevStatus?.state !== 'unconfigured' && !!jev;
  const current = role === 'llm' ? llm : (hasJev ? jev : null);
  const baseURL = current?.baseURL || (role === 'jev' ? llm?.baseURL : hasJev && jev.baseURL) || '';
  openModal('model-connection', `<form id="model-connection">
    <fieldset class="model-fields">
    <label class="field">${role==='llm'?'OpenAI-compatible API URL':'API base URL'}<input name="baseURL" type="url" placeholder="http://localhost:1234/v1" autocomplete="off" required value="${e(baseURL)}"></label>
    <label class="field">API key<input type="password" name="apiKey" autocomplete="new-password" placeholder="${current?.hasKey?savedKeyHint:''}"></label>
    <label class="field" data-picker hidden>Model<select name="choice"></select></label>
    <div class="model-detection"><span role="status" aria-live="polite"></span><button type="button" class="text-btn" data-detect>Detect again</button></div>
    ${role==='llm'?`<details class="model-advanced"><summary>Advanced settings</summary>
      <label class="field">Maximum output tokens<input name="maxTokens" type="number" min="256" max="16384" placeholder="Use model server default" value="${e(current?.maxTokens??'')}"></label>
    </details>`:''}</fieldset>
    <p class="form-error" role="alert"></p>
    <footer class="dialog-footer"><button class="btn primary" type="submit" disabled>Verify and save</button></footer>
    </form>`, role==='llm'?'Edit LLM connection':'Edit JEV connection');
  const form = document.querySelector('#model-connection');
  const dialog = form.closest('dialog');
  const {baseURL:address, apiKey:key, choice} = form.elements;
  const picker = form.querySelector('[data-picker]'), submit = form.querySelector('[type=submit]');
  const status = form.querySelector('[role=status]'), error = form.querySelector('.form-error');
  let timer, revision=0, saving=false, controller;
  const live = () => form.isConnected && dialog.open;
  const config = () => ({role,baseURL:address.value.trim(),apiKey:key.value});
  const update = () => {submit.disabled=saving || !address.validity.valid || !choice.value;};
  function detect(delay=0) {
    const previous = choice.value, version=++revision;
    clearTimeout(timer);controller?.abort();
    picker.hidden=true;choice.replaceChildren();error.textContent='';update();
    if(!address.validity.valid){status.textContent='';return;}
    status.textContent='Detecting models…';
    timer=setTimeout(async()=>{
      controller=new AbortController();
      try {
        const {models}=await api('model-connections/detect',config(),controller.signal);
        if(version!==revision||!live())return;
        const preferred=previous || (baseURL===address.value.trim()?current?.model:'');
        const model=models.length===1?models[0]:models.includes(preferred)?preferred:'';
        if(models.length){
          if(models.length>1)choice.add(new Option('Select a model',''));
          for(const id of models){const option=new Option(id,id);option.dataset.content='';choice.add(option);}
          choice.value=model;picker.hidden=false;status.textContent='';
        }else status.textContent=`No ${role.toUpperCase()} models detected. Check the service and try again.`;
      }catch(err){
        if(version!==revision||!live())return;
        error.textContent=uiMessage(err, 'Could not load the model list. Check the API address and try again.');status.textContent='';
      }finally{if(version===revision && live())update();}
    },delay);
  }
  form.addEventListener('input',event=>{
    if(event.target===address||event.target===key){
      if(event.target===address){key.value='';
        const retain=current?.hasKey&&address.value.trim().replace(/\/+$/,'')===current.baseURL;
        key.placeholder=retain?savedKeyHint:'';
      }
      detect(400);
    }else {error.textContent='';update();}
  });
  form.querySelector('[data-detect]').onclick=()=>detect();
  form.onsubmit=async event=>{
    event.preventDefault();event.stopPropagation();if(saving||!choice.value)return;
    const payload={...config(), model:choice.value,maxTokens:form.elements.maxTokens?.value||null};
    saving=true;revision++;clearTimeout(timer);controller?.abort();
    form.querySelector('fieldset').disabled=true;update();
    error.textContent='';status.textContent='Verifying connection…';
    try{
      await api('model-connections/save',payload);
      if(live())dialog.close();
      await saved(role);
    }catch(err){error.textContent=uiMessage(err, 'Could not verify the connection. Check the model settings and try again.');}
    finally{saving=false;form.querySelector('fieldset').disabled=false;status.textContent='';update();}
  };
  dialog.addEventListener('close',()=>{revision++;clearTimeout(timer);controller?.abort();},{once:true});
  detect();
}
