import test from 'node:test';
import assert from 'node:assert/strict';
import {publisherDomains,publisherQueries,archiveSearch} from '../publisher-search.mjs';
import {projectSpec} from '../projects.mjs';
import {wizard} from '../public/projects-ui.js';
import {CATALOG} from '../catalog.mjs';
const spec={keywords:'Emrin Wells',feeds:[CATALOG[0].url],interval:60};
const signal=new AbortController().signal;
test('built-in publishers default to direct discovery with an RSS-only opt-out',()=>{
 const db={catalog:CATALOG};
 const saved=projectSpec(spec);
 assert.ok(!('webSearch' in saved));
 assert.ok(publisherDomains(saved).includes('bbc.com'));
 assert.match(wizard(db),/name="publisherSearch" value="more" checked/);
 const off=projectSpec({...spec,publisherSearch:false});
 assert.deepEqual(publisherDomains(off),[]);
 assert.match(wizard(db,{spec:off}),/name="publisherSearch" value="latest" checked/);
 assert.deepEqual(publisherDomains({...spec,keywords:''}),[]);
 assert.deepEqual(publisherDomains({...spec,feeds:['https://example.org/feed']}),[]);
});
test('initial publisher queries reserve up to five distinct phrases after removing site filters',()=>{
 const plan={queries:['Emrin Wells site:other.example','Emrin  Wells','site:example.com','Wells chef','Wells Brooklyn','Wells subway','Wells family','Wells trial']};
 assert.deepEqual(publisherQueries(plan,false),['Emrin Wells','Wells chef','Wells Brooklyn','Wells subway','Wells family']);
 assert.deepEqual(publisherQueries(plan,false,false),['Emrin Wells','Wells chef']);
 assert.deepEqual(publisherQueries(plan,true),['Emrin Wells']);
});
test('publisher indexes reject off-site and opaque links before requesting article metadata',async()=>{
 const seen=[];
 const rows=await archiveSearch({domains:['cbsnews.com'],queries:['Emrin Wells'],signal,entry:{},days:5,now:new Date('2026-12-15'),
  read:async()=>({text:['https://cbsnews.com.evil.org/emrin-wells','https://other.org/emrin-wells','http://go/v1/emrin-wells'].map(url=>'<loc>'+url+'</loc>').join('')}),
  metadata:async url=>{seen.push(url);}
 });
 assert.deepEqual(rows,[]);
 assert.deepEqual(seen,[]);
});
test('index only reads matching URLs and requires actual recent publication metadata',async()=>{
 const seen=[];
 const rows=await archiveSearch({domains:['cbsnews.com'],queries:['Emrin Wells'],signal,entry:{},days:5,now:new Date('2026-12-15'),
 read:async()=>({text:['emrin-wells','wells-old','economy'].map(x=>'<loc>https://www.cbsnews.com/'+x+'</loc>').join('')+'<loc>https://fake.example/emrin</loc>'}),
 metadata:async(url,opts)=>{seen.push(url);assert.ok(opts.headOnly);return {url,text:'<html><head><title>Real title</title><meta property="article:published_time" content="'+(url.endsWith('old')?'2020':'2026')+'-12-14"></head></html>'}}});
 assert.equal(seen.length,2);
 assert.deepEqual(rows.map(x=>x.title),['Real title']);
});
