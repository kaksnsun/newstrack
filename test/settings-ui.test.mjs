import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {uiMessage} from '../public/i18n.js';
import {openModelEditor} from '../public/model-editor.js';
import {storageRow, loadHistory, recoveryPage} from '../public/storage-ui.js';

const han = /\p{Script=Han}/u;

test('both model pickers use English before and after detection and preserve model IDs', async t => {
  const {document} = parseHTML('<html><body><dialog></dialog></body></html>');
  const dialog = document.querySelector('dialog');
  dialog.open = true;
  globalThis.document = document;
  // linkedom has no Option constructor or writable select value.
  globalThis.Option = function(text, value) {
    const option = document.createElement('option');
    option.textContent = text;
    option.value = value;
    return option;
  };
  t.after(()=>{delete globalThis.document; delete globalThis.Option;});
  const model = '厂商/模型';
  const connection = {baseURL:'https://example.test/v1', hasKey:true, model};
  const db = {profiles:[connection], smartSettings:{jev:connection}};
  for (const role of ['llm','jev']) {
    const calls = [];
    openModelEditor(role, db, {
      openModal(_kind, html, title) {
        assert.equal(title, 'Edit '+role.toUpperCase()+' connection');
        assert.doesNotMatch(html, han);
        dialog.innerHTML = html;
        const form = dialog.querySelector('form');
        form.elements = Object.fromEntries([...form.querySelectorAll('[name]')].map(el=>[el.name,el]));
        form.elements.baseURL.validity = {valid:true};
        const choice = form.elements.choice;
        Object.defineProperty(choice,'value',{writable:true, value:''});
        choice.add = option=>choice.append(option);
      },
      async api(route, input) {
        calls.push({route,input});
        if (route==='model-connections/detect') return {models:['other',model]};
        throw new Error('请在模型连接中检查 API Key');
      }
    });
    assert.match(dialog.textContent, /Detecting models/);
    await new Promise(resolve=>setTimeout(resolve,0));
    const form = dialog.querySelector('form');
    const picker = form.querySelector('[data-picker]');
    assert.equal(picker.hidden, false);
    assert.equal(picker.firstChild.textContent, 'Model');
    assert.deepEqual([...picker.querySelectorAll('option')].map(el=>el.textContent), ['Select a model','other',model]);
    assert.equal(form.elements.choice.value, model);
    await form.onsubmit({preventDefault(){},stopPropagation(){}});
    assert.equal(calls[1].input.model, model);
    assert.equal(calls[1].input.role, role);
    assert.match(form.querySelector('[role=alert]').textContent, /API key/i);
    assert.doesNotMatch(form.querySelector('[role=alert]').textContent, han);
  }
});

test('local storage, backup history and recovery use English and keep original paths', async () => {
  const path = '/tmp/文件夹';
  const icon = ()=>'';
  const {document} = parseHTML('<html><body>'+storageRow({directory:path},icon)+'</body></html>');
  assert.equal(document.querySelector('.library-path').textContent,path);
  const panel = document.querySelector('#backup-history');
  const backup = {kind:'manual',createdAt:'2026-12-18T10:00:00Z',bytes:1024,name:'news'};
  await loadHistory(panel, async ()=>({backups:[{...backup,files:1},{...backup,files:2,kind:'legacy'}]}),icon);
  assert.match(panel.textContent,/Backup history/);
  assert.match(panel.textContent,/1 file\b/);
  assert.match(panel.textContent,/2 files/);
  assert.doesNotMatch(panel.innerHTML,han);
  await loadHistory(panel, async ()=>{throw new Error('请求失败');},icon);
  assert.match(panel.textContent,/Retry/);
  assert.doesNotMatch(panel.innerHTML + recoveryPage('Newstrack') + recoveryPage('Newstrack',true),han);
});

test('legacy API and status messages keep actionable details and HTTP codes in English', () => {
  assert.equal(uiMessage(''), '');
  assert.equal(uiMessage('Network offline'), 'Network offline');
  assert.match(uiMessage(new Error('接口地址需为不含鉴权参数的 HTTP(S) 地址')), /HTTP/);
  assert.match(uiMessage('服务返回 HTTP 429，请稍后重试或检查额度'), /429.*quota/);
  assert.match(uiMessage('整理报道失败（3 / 15 篇）：模型回答达到输出上限（4096 tokens），内容未完成。'), /3 of 15.*4096/);
  assert.match(uiMessage('Jev 初筛未通过：0.23'), /JEV.*0\.23/);
  assert.match(uiMessage('LLM 复核：无关'), /LLM review/);
  assert.match(uiMessage('未识别的错误 HTTP 503', 'Try later.'), /HTTP 503.*Try later/);
  for (const text of ['请选择有效的日期范围','媒体公开索引','来自所选渠道','结果超出指定来源范围','报道超出所选时间范围','无法访问数据文件夹。请检查位置和读写权限后重试。']) {
    const translated = uiMessage(text,'');
    assert.ok(translated);
    assert.doesNotMatch(translated,han);
  }
});
