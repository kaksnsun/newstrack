import {escapeHTML as e} from './citations.js';
import {localize, translateUI} from './i18n.js';

export function openModelEditor(role, db, {openModal, api, saved}) {
  const llm = db.profiles.find(p=>p.isDefault) || db.profiles[0];
  const jev = db.smartSettings?.jev;
  const hasJev = db.jevStatus?.state !== 'unconfigured' && !!jev;
  const current = role === 'llm' ? llm : (hasJev ? jev : null);
  const baseURL = current?.baseURL || (role === 'jev' ? llm?.baseURL : hasJev && jev.baseURL) || '';
  openModal('model-connection', `<form id="model-connection">
    <fieldset class="model-fields">
    <label class="field">${role==='llm'?'OpenAI-compatible API URL':'API 根地址'}<input name="baseURL" type="url" placeholder="http://localhost:1234/v1" autocomplete="off" required value="${e(baseURL)}"></label>
    <label class="field">API Key<input type="password" name="apiKey" autocomplete="new-password" placeholder="${current?.hasKey?'已保存密钥；留空保持不变':''}"></label>
    <label class="field" data-picker hidden>模型<select name="choice"></select></label>
    <div class="model-detection"><span role="status" aria-live="polite"></span><button type="button" class="text-btn" data-detect>重新检测</button></div>
    ${role==='llm'?`<details class="model-advanced"><summary>高级设置</summary>
      <label class="field">最大输出 tokens<input name="maxTokens" type="number" min="256" max="16384" placeholder="使用模型服务默认值" value="${e(current?.maxTokens??'')}"></label>
    </details>`:''}</fieldset>
    <p class="form-error" role="alert"></p>
    <footer class="dialog-footer"><button class="btn primary" type="submit" disabled>验证并保存</button></footer>
    </form>`, role==='llm'?'编辑 LLM 连接':'编辑 JEV 连接');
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
    status.textContent=translateUI('正在检测模型…');
    timer=setTimeout(async()=>{
      controller=new AbortController();
      try {
        const {models}=await api('model-connections/detect',config(),controller.signal);
        if(version!==revision||!live())return;
        const preferred=previous || (baseURL===address.value.trim()?current?.model:'');
        const model=models.length===1?models[0]:models.includes(preferred)?preferred:'';
        if(models.length){
          if(models.length>1)choice.add(new Option(translateUI('请选择模型'),''));
          for(const id of models){const option=new Option(id,id);option.dataset.content='';choice.add(option);}
          choice.value=model;picker.hidden=false;status.textContent='';
        }else status.textContent=translateUI(role.toUpperCase()+' 模型未检测到，请检查服务后重新检测');
      }catch(err){
        if(version!==revision||!live())return;
        error.textContent=translateUI(err.message);status.textContent='';
      }finally{if(version===revision && live())update();}
    },delay);
  }
  form.addEventListener('input',event=>{
    if(event.target===address||event.target===key){
      if(event.target===address){key.value='';
        const retain=current?.hasKey&&address.value.trim().replace(/\/+$/,'')===current.baseURL;
        key.placeholder=retain?translateUI('已保存密钥；留空保持不变'):'';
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
    error.textContent='';status.textContent=translateUI('正在验证连接…');
    try{
      await api('model-connections/save',payload);
      if(live())dialog.close();
      await saved(role);
    }catch(err){error.textContent=translateUI(err.message);}
    finally{saving=false;form.querySelector('fieldset').disabled=false;status.textContent='';update();}
  };
  dialog.addEventListener('close',()=>{revision++;clearTimeout(timer);controller?.abort();},{once:true});
  localize(form);detect();
}
