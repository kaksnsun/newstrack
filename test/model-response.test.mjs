import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { modelCall } from '../core.mjs';
import { parseModelResponse,decodeModelBody,qwenCanDisableThinking } from '../model-response.mjs';

async function stub(t,respond){
 const requests=[];const server=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);requests.push(body);await respond(body,res,requests.length);});
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());return {requests,config:{baseURL:`http://127.0.0.1:${server.address().port}/v1`,model:'test-model',maxTokens:2048}};
}
function reply(res,message,finish='stop'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message,finish_reason:finish}]}));}
const messages=[{role:'user',content:'总结测试材料并引用 [1]'}];

test('text blocks are supported, thinking blocks are excluded, and unfinished thinking never becomes an answer',()=>{
 assert.equal(parseModelResponse({choices:[{message:{content:[{type:'text',text:'第一段。'},{type:'reasoning',text:'私有思考'},{type:'text',text:{value:'第二段。[1]'}}]}}]}).text,'第一段。第二段。[1]');
 assert.equal(parseModelResponse({choices:[{message:{content:'<think>内部分析</think>\n最终答案。[1]'}}]}).text,'最终答案。[1]');
 assert.equal(parseModelResponse({choices:[{message:{content:'隐式思考</think>最终答案。'}}]}).text,'最终答案。');
 assert.equal(parseModelResponse({choices:[{message:{content:'<think>没有完成的思考'}}]}).text,'');
 assert.equal(qwenCanDisableThinking('Qwen/Qwen3.6-35B-A3B'),true);assert.equal(qwenCanDisableThinking('Qwen3-235B-A22B-Thinking-2507'),false);
});
test('hybrid Qwen requests disable thinking while retaining the configured output budget',async t=>{
 const f=await stub(t,(body,res)=>reply(res,{content:'有依据的答案。[1]'}));f.config.model='Qwen/Qwen3.6-35B-A3B';
 assert.equal(await modelCall(f.config,messages),'有依据的答案。[1]');assert.equal(f.requests[0].enable_thinking,false);assert.equal(f.requests[0].chat_template_kwargs.enable_thinking,false);assert.equal(f.requests[0].max_tokens,2048);
});
test('server-default output length omits max_tokens and reports upstream truncation',async t=>{
 const f=await stub(t,(_,res,n)=>reply(res,{content:'回答'},n===1?'stop':'length'));
 f.config.maxTokens=null;
 assert.equal(await modelCall(f.config,messages),'回答');
 await assert.rejects(modelCall(f.config,messages),/当前使用服务默认长度/);
 assert.ok(f.requests.every(request=>!Object.hasOwn(request,'max_tokens')));
});
test('strict compatible servers can reject Qwen extensions and fall back without mutating user messages',async t=>{
 const f=await stub(t,(body,res,n)=>{if(n===1){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({error:{message:'unknown parameter: chat_template_kwargs'}}));}reply(res,{content:'直接回答。[1]'});});f.config.model='Qwen3.6-35B-A3B';
 const original=structuredClone(messages);assert.equal(await modelCall(f.config,messages),'直接回答。[1]');assert.equal(f.requests.length,2);assert.equal('enable_thinking' in f.requests[1],false);assert.match(f.requests[1].messages.at(-1).content,/no_think/);assert.deepEqual(messages,original);
});
test('reasoning-only truncated output gets a bounded direct-answer retry, never exposed as final text',async t=>{
 const f=await stub(t,(_,res,n)=>n===1?reply(res,{content:null,reasoning_content:'不能显示为答案的内部思考'},'length'):reply(res,{content:'已完成的回答。[1]'}));
 assert.equal(await modelCall(f.config,messages),'已完成的回答。[1]');assert.equal(f.requests.length,2);assert.equal(f.requests[1].max_tokens,2048);
});
test('persistent reasoning exhaustion and truncated answers have accurate actionable errors',async t=>{
 const f=await stub(t,(_,res)=>reply(res,{content:'',reasoning_content:'仅思考'},'length'));
 await assert.rejects(modelCall(f.config,messages),/仅返回思考过程.*2048 tokens/);assert.equal(f.requests.length,2);
 const g=await stub(t,(_,res)=>reply(res,{content:'未写完的报告'},'length'));await assert.rejects(modelCall(g.config,messages),/内容未完成/);assert.equal(g.requests.length,1);
});
test('unexpected SSE is decoded, malformed output is explicit, and HTTP/auth errors are not retried',async t=>{
 const f=await stub(t,(_,res)=>{res.setHeader('Content-Type','text/event-stream');res.end('data: '+JSON.stringify({choices:[{delta:{reasoning_content:'不显示'}}]})+'\n\ndata: '+JSON.stringify({choices:[{delta:{content:'正文。[1]'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');});assert.equal(await modelCall(f.config,messages),'正文。[1]');
 assert.throws(()=>decodeModelBody('<html>wrong endpoint</html>'),/未返回 JSON/);assert.throws(()=>decodeModelBody('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'),/提前结束/);
 const auth=await stub(t,(_,res)=>{res.writeHead(401,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:'Unauthorized'}}));});await assert.rejects(modelCall(auth.config,messages),/401/);assert.equal(auth.requests.length,1);
});
test('plain-text 405 falls back to standard POST with bounded retries and never switches to GET',async t=>{
 const f=await stub(t,(body,res,n)=>{if(n===1){res.writeHead(405,{'Content-Type':'text/plain','Allow':'GET, HEAD'});return res.end('Method Not Allowed');}reply(res,{content:'日报批次完成。[1]'});});f.config.model='Qwen3.6-35B-A3B';
 assert.equal(await modelCall(f.config,messages),'日报批次完成。[1]');assert.equal(f.requests.length,2);assert.equal('chat_template_kwargs' in f.requests[1],false);assert.match(f.requests[1].messages[0].content,/no_think/);
 const permanent=await stub(t,(_,res)=>{res.writeHead(405,{'Allow':'GET, HEAD'});res.end('Method Not Allowed');});await assert.rejects(modelCall(permanent.config,messages),/拒绝 POST.*允许 GET, HEAD.*重试后仍失败/);assert.equal(permanent.requests.length,4);
});
test('same-origin redirects preserve POST, body and auth, and cross-origin redirects never receive credentials',async t=>{
 const seen=[];const server=http.createServer(async(req,res)=>{let body='';for await(const c of req)body+=c;seen.push({method:req.method,auth:req.headers.authorization,body});if(req.url==='/v1/chat/completions'){res.writeHead(302,{Location:'/real/chat/completions'});return res.end();}reply(res,{content:'重定向后仍是 POST。[1]'});});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const config={baseURL:`http://127.0.0.1:${server.address().port}/v1`,model:'test',apiKey:'fixture-secret'};assert.match(await modelCall(config,messages),/仍是 POST/);assert.deepEqual(seen.map(r=>r.method),['POST','POST']);assert.equal(seen[1].auth,'Bearer fixture-secret');assert.equal(seen[0].body,seen[1].body);
 let leaked=0;const other=http.createServer((req,res)=>{leaked++;res.end();});other.listen(0,'127.0.0.1');await once(other,'listening');t.after(()=>other.close());
 const origin=http.createServer((req,res)=>{res.writeHead(307,{Location:`http://127.0.0.1:${other.address().port}/v1/chat/completions`});res.end();});origin.listen(0,'127.0.0.1');await once(origin,'listening');t.after(()=>origin.close());
 await assert.rejects(modelCall({...config,baseURL:`http://127.0.0.1:${origin.address().port}/v1`},messages),/停止转发密钥/);assert.equal(leaked,0);
});
