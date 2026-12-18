import test from 'node:test';
import assert from 'node:assert/strict';
import {modelConnection} from '../model-connections.mjs';

for(const role of ['llm','jev'])test(role+' retains the key only at the saved URL and saves the detected model',async t=>{
 const saved={baseURL:'http://localhost:1234/v1',apiKey:'fixture-secret',model:'old'};
 let result;
 const workflow={activeProfile:()=>saved,runModel:(priority,run)=>{assert.equal(priority,'interactive');return run();},saveProfile:v=>{result=v}};
 const smart={connections:{jev:saved},testConnection:async()=>{},saveConnections:v=>{result=v.jev}};
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(String(url).endsWith('/models')){
   assert.equal(options.headers.Authorization,String(url).startsWith(saved.baseURL)?'Bearer fixture-secret':undefined);
   return Response.json({data:[{id:'new',type:role==='llm'?'chat':'jev'}]});
  }
  return Response.json({choices:[{message:{content:'OK'}}]});
 });
 const input={role,baseURL:saved.baseURL+'/',apiKey:''};
 const {models}=await modelConnection('detect',input,workflow,smart);
 assert.deepEqual(models,['new']);
 await modelConnection('save',{...input,model:models[0]},workflow,smart);
 assert.equal(result.model,'new');assert.equal(result.apiKey,saved.apiKey);
 await modelConnection('detect',{...input,baseURL:'http://localhost:9999/v1'},workflow,smart);
});
