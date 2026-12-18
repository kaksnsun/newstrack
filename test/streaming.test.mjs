import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {modelCall} from '../core.mjs';
import {createApp} from '../server.mjs';
const frame=(content,finish)=>'data: '+JSON.stringify({choices:[{delta:{content},finish_reason:finish||null}]})+'\n\n';
async function mock(t,handler){const server=http.createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;await handler(JSON.parse(raw),res);});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.closeAllConnections());t.after(()=>server.close());return {baseURL:`http://127.0.0.1:${server.address().port}/v1`,model:'local-test',maxTokens:2048};}

test('model deltas arrive before completion, hide reasoning and handle split UTF8 bytes',async t=>{
 let release,first;const gate=new Promise(r=>release=r),partial=new Promise(r=>first=r);let finished=false;
 const config=await mock(t,async(body,res)=>{assert.equal(body.stream,true);res.writeHead(200,{'Content-Type':'text/event-stream'});res.write('data: '+JSON.stringify({choices:[{delta:{reasoning_content:'不可展示的推理'}}]})+'\n\n');res.write(frame('<think>思考细节</think>第一段'));await gate;const bytes=Buffer.from(frame('，继续输出。[1]'));for(let i=0;i<bytes.length;i++)res.write(bytes.subarray(i,i+1));res.end(frame('', 'stop')+'data: [DONE]\n\n');});
 const seen=[];const answer=modelCall(config,[{role:'user',content:'摘要'}],{onText:text=>{seen.push(text);if(text.includes('第一段'))first();}}).then(text=>{finished=true;return text;});
 await partial;assert.equal(finished,false);assert.equal(seen.at(-1),'第一段');assert.ok(seen.every(s=>!s.includes('思考')&&!s.includes('推理')));release();assert.equal(await answer,'第一段，继续输出。[1]');
});
test('plain JSON and unsupported stream servers remain compatible; truncated streams never become complete answers',async t=>{
 let calls=0;const config=await mock(t,async(body,res)=>{calls++;if(body.stream){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:'Unsupported parameter stream'}}));}else res.end(JSON.stringify({choices:[{message:{content:'普通完整回答。[1]'},finish_reason:'stop'}]}));});const seen=[];assert.equal(await modelCall(config,[{role:'user',content:'摘要'}],{onText:text=>seen.push(text)}),'普通完整回答。[1]');assert.equal(calls,2);assert.equal(seen.at(-1),'普通完整回答。[1]');
 const incomplete=await mock(t,async(_,res)=>{res.writeHead(200,{'Content-Type':'text/event-stream'});res.end(frame('尚未完成'));});await assert.rejects(modelCall(incomplete,[{role:'user',content:'摘要'}],{onText(){}}),/提前结束/);
});
test('analysis event stream publishes drafts, reconnects from snapshot, then saves a cited final result',async t=>{
 let release,started;const gate=new Promise(r=>release=r),ready=new Promise(r=>started=r);
 const config=await mock(t,async(body,res)=>{assert.equal(body.stream,true);res.writeHead(200,{'Content-Type':'text/event-stream'});res.write(frame('已经收到的第一段'));started();await gate;res.end(frame('，完整分析。[1]')+frame('', 'stop')+'data: [DONE]\n\n');});
 const dir=await mkdtemp(join(tmpdir(),'news-stream-'));t.after(()=>rm(dir,{recursive:true,force:true}));const {server,desk,workflow}=await createApp({dir,autoSync:false});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.closeAllConnections());t.after(()=>server.close());const base=`http://127.0.0.1:${server.address().port}`;
 await workflow.saveProfile({...config,name:'测试模型',isDefault:true});const source=await desk.addSource({type:'file',name:'材料'});const doc=await desk.addDocument({sourceId:source.id,title:'新闻',text:'原始证据段落',originalName:'source.txt'});const job=await workflow.analyze({documentId:doc.id,mode:'summary'});await ready;
 const response=await fetch(base+'/api/jobs/stream?id='+job.id);assert.match(response.headers.get('content-type'),/text\/event-stream/);const reader=response.body.getReader();let accumulated='';const decoder=new TextDecoder();while(!accumulated.includes('已经收到的第一段')){const chunk=await reader.read();accumulated+=decoder.decode(chunk.value,{stream:true});}assert.equal(job.status,'running');assert.equal(doc.analyses,undefined);assert.ok(!('previewText' in workflow.state().jobs[0]));await reader.cancel();
 const reconnect=await fetch(base+'/api/jobs/stream?id='+job.id);const r=reconnect.body.getReader();const snapshot=decoder.decode((await r.read()).value);assert.match(snapshot,/已经收到的第一段/);release();await job.promise;
 let final=snapshot;while(true){const chunk=await r.read();if(chunk.done)break;final+=decoder.decode(chunk.value,{stream:true});}assert.match(final,/"status":"completed"/);const saved=Object.values(doc.analyses)[0];assert.equal(saved.text,'已经收到的第一段，完整分析。[1]');assert.equal(saved.citations[0].paragraphId,'p1');assert.equal((await workflow.analyze({documentId:doc.id,mode:'summary'})).cached,true);
});
