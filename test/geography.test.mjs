import test from 'node:test';
import assert from 'node:assert/strict';
import {indexGeography,verifyGeography,locateNews,aggregateEarth} from '../geography.mjs';
const doc=(id,title,text='',date='2026-11-09T01:00:00Z')=>({id,title,paragraphs:[{id:'p1',text}],sourceName:'北京日报 · London office',publishedAt:date,collectedAt:date});
test('earth groups by explicit article places rather than publisher and avoids substring matches',()=>{
 assert.deepEqual(locateNews(doc('a','A new discovery','No location was provided.')),[]);
 const found=locateNews(doc('b','北京与Tokyo的研究团队','Researchers met in Beijing and Tokyo.'));assert.deepEqual(found.map(p=>p.id),['beijing','tokyo']);assert.equal(found[0].paragraphId,'p1');
 assert.deepEqual(locateNews(doc('c','Industry news','Tell us about markets.')),[]);assert.ok(!locateNews(doc('d','Washington state flooding','Rain in the state.')).some(p=>p.id==='washington'));
 const country=locateNews(doc('e','A policy change in France','French officials announced a change.'));assert.equal(country[0].level,'country');assert.equal(country[0].id,'france');
});
test('earth dates use user time zone, preserve unknown news and exclude retired/reader-only/demo entries',()=>{
 const list=[doc('a','Floods in Beijing'),doc('b','北京发生地震'),doc('c','No known location'),doc('d','Floods in Tokyo','','2026-11-08T17:00:00Z'),{...doc('e','London'),readerOnly:true},{...doc('f','London'),supersededBy:'g'},{...doc('h','London'),isDemo:true},doc('old','London','','2026-11-08T01:00:00Z')];
 const earth=aggregateEarth(list,{from:'2026-11-09',to:'2026-11-09',timeZone:'Asia/Shanghai'});assert.equal(earth.total,4);assert.equal(earth.located,3);assert.equal(earth.unlocated[0].id,'c');assert.equal(earth.groups.find(p=>p.id==='beijing').count,2);assert.equal(earth.groups.find(p=>p.id==='tokyo').count,1);
});
test('map uses event evidence, multilingual names, jurisdiction and exact cached versions',()=>{
 const ids=d=>locateNews(d).map(p=>p.id);
 assert.deepEqual(ids(doc('1','紐約地鐵遇襲','相關新聞：首爾')),['new-york']);
 assert.deepEqual(ids(doc('2','Asesinato en el metro de Nueva York')),['new-york']);
 assert.deepEqual(ids(doc('3','Washington State flooding')),['washington-state']);
 assert.deepEqual(ids(doc('4','China adopts national rules','In Beijing protests were held.')),['china']);
 assert.deepEqual(ids(doc('5','Merger talks end','The companies ended discussions, a U.S. filing said.')),[]);
 const story=doc('6','Chef killed in Brooklyn subway attack','The killing sparked protests in New York and a demand for punishment from Beijing.');
 story.paragraphs.push({id:'p2',text:'Recommended for you'},{id:'p3',text:'Floods in Seoul continued today.'});
 assert.deepEqual(ids(story),['new-york']);
 const full={...story,id:'full',readerOnly:true,title:'Research meeting',paragraphs:[{id:'p7',text:'Researchers met in Beijing and Tokyo.'}]};
 full.title='北京与Tokyo的研究团队';
 full.geography=indexGeography(full);
 const earth=aggregateEarth([{...story,fullTextId:'full'},full]);
 assert.equal(earth.located,1);assert.equal(earth.groups.length,2);
 for(const g of earth.groups){assert.equal(g.count,1);assert.equal(g.articles[0].id,'6');assert.equal(g.articles[0].evidenceDocId,'full');assert.equal(g.articles[0].paragraphId,'p7');}
});
test('ambiguous places are hidden until reviewed against a specific original sentence',async()=>{
 const story=doc('x','A change for commuters','London inspectors announced a revised timetable.');
 assert.equal(indexGeography(story).status,'pending');
 const answer=places=>async()=>JSON.stringify({locations:places});
 const selection={index:0,placeId:'london',relation:'event'};
 await assert.rejects(verifyGeography(story,answer([{...selection,placeId:'paris'}])),/evidence/);
 const result=await verifyGeography(story,answer([]));
 assert.equal(result.status,'ready');assert.deepEqual(result.locations,[]);
});
