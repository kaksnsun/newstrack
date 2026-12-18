import test from 'node:test';
import assert from 'node:assert/strict';
import {ArticleReader,collectionPace} from '../collection-performance.mjs';
const signal=new AbortController().signal;
test('article reads overlap across publishers with two per host and six total',async()=>{
 const reader=new ArticleReader(),hosts=new Map();
 let peak=0,active=0;
 await Promise.all(Array.from({length:24},(_,i)=>{
  const host=Math.floor(i/6);
  return reader.read({url:'https://news'+host+'.example/'+i},async()=>{
   hosts.set(host,(hosts.get(host)||0)+1);assert.ok(hosts.get(host)<=2);
   peak=Math.max(peak,++active);
   await new Promise(r=>setImmediate(r));active--;hosts.set(host,hosts.get(host)-1);
  },signal);
 }));
 assert.equal(peak,6);assert.equal(reader.active,0);assert.equal(reader.hosts.size,0);
});
test('failure retention expires, changed feed content bypasses cache and timeouts retry immediately',async()=>{
 let now=0,calls=0;
 const reader=new ArticleReader(()=>now),story={url:'https://news.example/story',entry:{summary:'short'}};
 const fail=async()=>{calls++;throw Error('来源返回 HTTP 403')};
 await assert.rejects(reader.read(story,fail,signal),/403/);
 await assert.rejects(reader.read(story,fail,signal),/近期读取失败/);
 assert.equal(calls,1);
 await reader.read({...story,entry:{summary:'updated'}},async()=>{calls++},signal);
 now+=300001;
 await assert.rejects(reader.read(story,async()=>{calls++;throw Error('timeout')},signal),/timeout/);
 await reader.read(story,async()=>{calls++},signal);
 assert.equal(calls,4);
});
test('G20-like mixed queue waits for RSS samples and keeps rates across continuations',()=>{
 const web={},rss={entry:{}},stats={};
 const queue=[...Array(16).fill(web),...Array(775).fill(rss)];
 const pace=collectionPace(queue,stats,90000);
 for(let i=0;i<16;i++)pace.record(web,9000);
 assert.equal(pace.estimate(),null);
 for(let i=0;i<8;i++)pace.record(rss,1000);
 assert.equal(pace.estimate(),767000+8*15000);
 const resume=collectionPace(queue.slice(24),structuredClone(stats),90000);
 assert.equal(resume.estimate(),pace.estimate());
});
