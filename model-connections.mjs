import { modelCall, modelURL } from './core.mjs';

function classify(model) {
  const capabilities = [model.type, ...[model.capabilities, model.supported].flatMap(v => Array.isArray(v) ? v : [])].join(' ');
  if (/system[ -]?one|\bjev\b/i.test(capabilities + ' ' + model.id) || /vllm-sr\/d3/i.test(model.id)) return 'jev';
  if (model.supports_chat === true || /text.generation|text.to.text|\bchat\b/i.test(capabilities)) return 'llm';
  if (model.supports_chat === false || /embedding|rerank|\basr\b|\btts\b|speech|whisper|text.to.image|text.to.audio|songgeneration/i.test(capabilities + ' ' + model.id)) return 'other';
  return 'unknown';
}

export async function modelConnection(action, input, workflow, smart) {
  const { role } = input;
  if (!['llm', 'jev'].includes(role)) throw new Error('请选择模型类型');
  const saved = role === 'llm' ? workflow.activeProfile() : smart.connections.jev;
  const url = new URL(String(input.baseURL ?? saved?.baseURL ?? ''));
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('接口地址需为不含鉴权参数的 HTTP(S) 地址');
  const baseURL = url.href.replace(/\/+$/, '');
  const model = String(input.model ?? saved?.model ?? '').trim();
  const apiKey = input.clearKey ? '' : input.apiKey?.trim() || (saved?.baseURL.replace(/\/+$/, '') === baseURL ? saved.apiKey : '');
  const config = { baseURL, model, apiKey, maxTokens: input.maxTokens ?? null };
  try {
    if (action === 'detect') {
      const response = await fetch(modelURL(baseURL, 'models'), { headers: apiKey ? {Authorization: 'Bearer '+apiKey} : {}, redirect: 'error', signal: AbortSignal.timeout(10000) });
      if ([401,403].includes(response.status)) throw new Error('请在模型连接中检查 API Key');
      if (!response.ok) throw new Error('无法读取模型列表，请检查接口地址后重新检测');
      const data = await response.json().catch(() => ({}));
      if (!Array.isArray(data.data)) throw new Error('无法读取模型列表，请检查接口地址后重新检测');
      const catalog = data.data.filter(m => typeof m?.id === 'string' && m.id);
      const models = catalog.filter(m => classify(m) === role).map(m => m.id);
      const unknown = catalog.filter(m => classify(m) === 'unknown').map(m => m.id);
      if (role === 'llm') models.push(...unknown);
      else if (!models.length && unknown.length > 0 && unknown.length <= 3) {
        // Some local servers expose only IDs. Check the role-specific protocol.
        const checks = await Promise.allSettled(unknown.map(id => workflow.runModel('interactive',()=>smart.jev(
          {...config,model:id}, 'Connection test: a news article.',
          {relevant:{type:'noul',instructions:'Is this a news article?'}}, AbortSignal.timeout(6000)
        ))));
        models.push(...unknown.filter((_, index) => checks[index].status === 'fulfilled'));
      } else if (unknown.includes(saved?.model)) models.push(saved.model);
      return { models: [...new Set(models)] };
    }
    if (!model) throw new Error('请选择模型');
    if (role === 'jev') await smart.testConnection({ type:'jev', config:{...config, clearKey: !apiKey} });
    else {
      const priority=action==='verify'&&!Object.hasOwn(input,'baseURL')?'probe':'interactive';
      await workflow.runModel(priority,()=>modelCall({...config, maxTokens:null}, [{role:'user',content:'Reply with OK.'}], {signal:AbortSignal.timeout(45000)}));
    }
    if (action === 'save') {
      if (role === 'jev') {
        await smart.saveConnections({jev:{baseURL,model,apiKey,clearKey:!apiKey}});
      } else {
        await workflow.saveProfile({...config,clearKey:!apiKey,id:saved?.id,name:saved?.name||'LLM'});
      }
    }
    return {ok:true};
  } catch (error) {
    let message = String(error.message);
    if (apiKey) message = message.replaceAll(apiKey,'•••');
    if (/model_not_found|not loaded|model.*not found/i.test(message)) message = role.toUpperCase()+' 模型未加载';
    else if (/HTTP (401|403)/i.test(message)) message = '请在模型连接中检查 API Key';
    else if (/fetch failed|ECONNREFUSED/i.test(message)) message = '无法连接服务，请检查地址和服务状态';
    throw new Error(message);
  }
}
