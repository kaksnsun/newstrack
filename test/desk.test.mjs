import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { Desk, day, retrieve, citeAnswer, modelURL, textBlocks } from '../core.mjs';
import { isPublic, publicURL } from '../network.mjs';
import { createApp } from '../server.mjs';

const fixture=`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Test Wire</title><link>https://example.com</link><description>Test</description><item><title>人工智能芯片政策发布</title><link>https://example.com/chips</link><guid>chips</guid><pubDate>Wed, 04 Nov 2026 18:00:00 GMT</pubDate><description><![CDATA[<p>监管机构发布人工智能芯片政策。</p><p>政策将在下一季度实施，具体日期尚未公布。</p>]]></description></item></channel></rss>`;
async function temp(t){const dir=await mkdtemp(join(tmpdir(),'news-desk-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));return dir;}
async function listen(server){server.listen(0,'127.0.0.1');await once(server,'listening');return `http://127.0.0.1:${server.address().port}`;}

test('paragraphs strip executable elements and preserve real text; dates use Shanghai',()=>{
  assert.deepEqual(textBlocks('<p>一手材料</p><script>attack()</script><p>第二段</p>'),['一手材料','第二段']);
  assert.equal(day('2026-11-04T18:00:00Z'),'2026-11-05');assert.equal(day(''),'');
});
test('public source fetch validation excludes private and rebinding targets',()=>{
  for(const ip of ['127.0.0.1','10.0.0.1','169.254.169.254','192.168.1.1','::1','::ffff:127.0.0.1'])assert.equal(isPublic(ip),false,ip);
  assert.equal(isPublic('8.8.8.8'),true);assert.throws(()=>publicURL('file:///etc/passwd'));assert.throws(()=>publicURL('https://example.com:8080'));
  assert.equal(modelURL('http://127.0.0.1:1234/v1/','chat/completions').href,'http://127.0.0.1:1234/v1/chat/completions');
});
test('RSS import is idempotent and retains prior version evidence across refresh',async t=>{
  const dir=await temp(t);let xml=fixture;
  const desk=await new Desk(dir,{fetcher:async()=>({text:xml,bytes:Buffer.from(xml),url:'https://example.com/rss',type:'application/rss+xml'})}).init();
  const source=await desk.addSource({type:'rss',url:'https://example.com/rss'});
  assert.equal((await desk.sync(source.id)).count,1);const old=desk.db.documents[0];assert.equal(old.publishedDay,'2026-11-05');assert.equal(old.paragraphs[1].id,'p2');
  const original=await readFile(join(dir,'originals',old.originalFile),'utf8');assert.match(original,/政策将在下一季度/);
  assert.equal((await desk.sync(source.id)).count,0);
  xml=fixture.replace('下一季度','下个月');assert.equal((await desk.sync(source.id)).count,1);
  assert.equal(desk.db.documents.length,2);assert.ok(old.supersededBy);assert.match(old.paragraphs[1].text,/下一季度/);
  assert.deepEqual(retrieve(desk.db.documents,'芯片').map(r=>r.docId).filter((v,i,a)=>a.indexOf(v)===i),[desk.db.documents[0].id]);
  assert.ok(desk.db.documents.every(doc=>!Object.hasOwn(doc,'topic')));
  old.topic='政策与社会';
  old.smartMatches={project:{labels:['芯片政策']}};
  await desk.persist();
  const reopened=await new Desk(dir).init();assert.equal(reopened.db.documents.length,2);assert.equal(reopened.db.documents[1].paragraphs[1].id,'p2');
  const archived=JSON.parse(await readFile(join(dir,'desk.json'),'utf8')).documents[1];
  assert.equal(Object.hasOwn(archived,'topic'),false);
  assert.deepEqual(archived.smartMatches,old.smartMatches);
});
test('retrieval honors saved, source and date scope; invented citations cannot resolve',()=>{
  const documents=[{id:'one',sourceId:'a',title:'人工智能芯片',publishedDay:'2026-11-04',saved:false,paragraphs:[{id:'p1',text:'芯片监管政策发生变化'}]},{id:'two',sourceId:'b',title:'人工智能芯片',publishedDay:'2026-11-05',saved:true,paragraphs:[{id:'p1',text:'芯片监管政策更新'}]}];
  const evidence=retrieve(documents,'芯片政策',{saved:true,from:'2026-11-05'});assert.equal(evidence.length,1);assert.equal(evidence[0].docId,'two');
  assert.equal(retrieve(documents,'芯片',{source:'a',from:'2026-11-05'}).length,0);
  const answer=citeAnswer('有报道依据 [1]，不存在的材料 [999]',evidence);assert.match(answer.text,/引用不可用/);assert.equal(answer.citations.length,1);assert.ok(answer.warning);
  assert.ok(citeAnswer('没有引用',evidence).warning);
  assert.equal(citeAnswer('Sources [1, 2]',[{number:1},{number:2}]).text,'Sources [1][2]');
});
test('map and search share the project union and keep labels inside that selection',async t=>{
  const {server,desk}=await createApp({dir:await temp(t),autoSync:false});
  const base=await listen(server);t.after(()=>server.close());
  const story=(id,smartMatches,saved=false)=>({id,smartMatches,saved,title:'Floods in Miami',publishedAt:'2026-12-17T11:00:00Z',publishedDay:'2026-12-17',paragraphs:[{id:'p1',text:'Floods in Miami'}]});
  desk.db.documents=[story('one',{a:{labels:['x']}}),story('two',{b:{}},true),story('shared',{a:{},b:{},c:{labels:['x']}}),story('other',{c:{}})];
  const map=await (await fetch(base+'/api/earth?from=2026-12-17&projectId=a&projectId=b&projectId=a')).json();
  assert.equal(map.total,3);
  desk.db.documents.push({...story('old',{a:{}}),title:'Older article',publishedAt:'2023-03-02T00:00:00Z',paragraphs:[]});
  const all=await (await fetch(base+'/api/earth?range=all&projectId=a')).json();
  assert.equal(all.total,3);
  assert.equal((await (await fetch(base+'/api/earth?range=all')).json()).total,5);
  desk.db.documents.pop();
  const search=filters=>fetch(base+'/api/search',{method:'POST',body:JSON.stringify({query:'Miami',filters})});
  const ids=async filters=>(await (await search(filters)).json()).results.map(hit=>hit.docId).sort();
  const selected={subscriptionIds:['a','b','a']};
  assert.deepEqual(await ids(selected),['one','shared','two']);
  assert.deepEqual(await ids({...selected,saved:true}),['two']);
  assert.deepEqual(await ids({...selected,smartLabel:'x'}),['one']);
  assert.deepEqual(await ids({subscriptionId:'a'}),['one','shared']);
  assert.deepEqual(await ids({subscriptionIds:['missing']}),[]);
  for(const subscriptionIds of [[],null,'a',['a',false],['a','  ']]){
    assert.equal((await search({subscriptionIds})).status,400);
    assert.deepEqual(retrieve(desk.db.documents,'Miami',{subscriptionIds}),[]);
  }
});

test('HTTP flow: import → search → source-position → original; local model protocol, save, errors',async t=>{
  const dir=await temp(t);const {server,desk}=await createApp({dir,autoSync:false});const base=await listen(server);t.after(()=>server.close());
  const post=async(path,body,headers={})=>{const res=await fetch(base+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});return {status:res.status,body:await res.json()};};
  assert.equal((await fetch(base)).status,200);assert.equal((await fetch(base+'/vendor/lucide.js')).status,200);
  const text='人工智能芯片政策发布。\n\n监管机构说明政策的具体日期尚未公布。';
  const imported=await post('import',{name:'证据.txt',text,publishedAt:'2026-11-04'});assert.equal(imported.status,200);const doc=imported.body.document;
  await post('documents/update',{id:doc.id,topic:'旧标签'});
  assert.equal(Object.hasOwn(desk.db.documents[0],'topic'),false);
  const matches=await post('search',{query:'芯片',filters:{topic:'旧标签'}});assert.equal(matches.body.results[0].docId,doc.id);
  const located=await(await fetch(base+'/api/document?id='+doc.id)).json();assert.equal(located.paragraphs[1].id,'p2');
  assert.equal(await(await fetch(base+'/api/original?id='+doc.id)).text(),text);
  const denied=await post('models',{baseURL:'http://127.0.0.1:1'},{Origin:'https://untrusted.example'});assert.equal(denied.status,403);
  assert.equal((await post('research',{query:'芯片',config:{}})).status,400);
  const requests=[];
  const mock=http.createServer(async(req,res)=>{let raw='';for await(const b of req)raw+=b;requests.push({url:req.url,auth:req.headers.authorization,body:raw?JSON.parse(raw):null});res.setHeader('Content-Type','application/json');if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'local-test'}]}));const planned=JSON.parse(raw).messages[0].content.includes('检索计划');res.end(JSON.stringify({choices:[{message:{content:planned?'{"keywords":"芯片 政策","from":"","to":""}':'政策日期尚未公布。[2]'}}]}));});
  const mockBase=await listen(mock);t.after(()=>mock.close());
  const config={baseURL:mockBase+'/v1/',model:'local-test',apiKey:'test-token'};
  assert.equal((await post('models',config)).body.models[0],'local-test');
  const response=await post('research',{query:'芯片政策有哪些进展？',config});assert.equal(response.status,200);assert.ok(response.body.citations.length,JSON.stringify(response.body));assert.equal(response.body.citations[0].docId,doc.id);assert.equal(response.body.citations[0].paragraphId,'p2');
  const calls=requests.filter(r=>r.body);assert.equal(calls.length,2);assert.equal(calls[1].body.model,'local-test');assert.equal(calls[1].body.stream,false);assert.equal(calls[1].auth,'Bearer test-token');assert.match(calls[1].body.messages.at(-1).content,/日期尚未公布/);
  await post('research/save',{title:'芯片专题',text:response.body.text,citations:response.body.citations});assert.equal(desk.db.research.length,1);
  assert.equal((await post('search',{query:'芯片',filters:{saved:true}})).body.results.length,0);await post('documents/update',{id:doc.id,saved:true});assert.ok((await post('search',{query:'芯片',filters:{saved:true}})).body.results.length);
  const persisted=await readFile(join(dir,'desk.json'),'utf8');assert.equal(persisted.includes('test-token'),false);
});

test('PDF import retains original bytes and page positions for references',async t=>{
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 7 0 R >> >> /Contents 4 0 R >>',
    null,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  for(const [i,text] of [[3,'First page evidence.'],[5,'Second page policy evidence.']]){const stream=`BT /F1 14 Tf 50 700 Td (${text}) Tj ET`;objects[i]=`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;}
  let pdf='%PDF-1.4\n';const offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf));pdf+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}
  const start=Buffer.byteLength(pdf);pdf+=`xref\n0 8\n0000000000 65535 f \n`+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  const dir=await temp(t);const {server}=await createApp({dir,autoSync:false});const base=await listen(server);t.after(()=>server.close());
  const res=await fetch(base+'/api/import',{method:'POST',body:JSON.stringify({name:'evidence.pdf',base64:Buffer.from(pdf).toString('base64')})});const data=await res.json();assert.equal(res.status,200,JSON.stringify(data));
  assert.deepEqual(data.document.paragraphs.map(p=>p.page),[1,2]);assert.match(data.document.paragraphs[1].text,/Second page/);
  const raw=Buffer.from(await(await fetch(base+'/api/original?id='+data.document.id)).arrayBuffer());assert.equal(raw.toString(),pdf);
});
