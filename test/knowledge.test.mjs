import {test} from 'node:test';
import assert from 'node:assert/strict';
import {knowledgeMaterials,prepareKnowledge} from '../knowledge.mjs';
import {verifyBriefing} from '../workflow.mjs';
import {Desk} from '../core.mjs';
import {fullTextSummary} from '../public/projects-ui.js';

function story(id){
  return {id,kind:'web',title:'Transit review',version:'v1',paragraphs:[
    {id:'p1',text:'On December 5 Alice Jones disputed the timeline set out in the preliminary report.'},
    {id:'p2',text:'The commission planned a hearing on December 14 before any decision.'},
    {id:'p3',text:'The first appeal raised $1 million in support. '+'Another fund reported $2 million according to its filing. '.repeat(7)}
  ]};
}
test('memory survives serialization, isolates scoped links and invalidates changed facts',()=>{
 const originals=[story('a'),story('b')];
 const first=knowledgeMaterials(originals,'Transit');
 assert.equal(first.stats.indexedStories,2);
 assert.ok(first.links.some(([tag])=>tag==='Alice Jones'));
 assert.ok(first.stories[0].paragraphs.some(p=>p.text.includes('$1 million')&&p.text.includes('$2 million')));
 const saved=structuredClone(originals);
 const second=knowledgeMaterials(saved,'Transit');
 assert.equal(second.stats.cachedStories,2);
 assert.deepEqual(second.links,first.links);
 assert.deepEqual(second.stories.map(s=>s.paragraphs),first.stories.map(s=>s.paragraphs));
 assert.equal(knowledgeMaterials(saved.slice(1),'Transit').links.length,0);
 saved[0].paragraphs[0].text='Local residents asked for an independent inquiry into the incident.';
 const next=knowledgeMaterials([...saved,story('c')],'Transit');
 assert.equal(next.stats.indexedStories,2);
 assert.equal(next.stats.cachedStories,1);
 assert.deepEqual(next.links.find(([tag])=>tag==='Alice Jones')[1].map(ref=>ref[0]),['b','c']);
});

test('background memory counts the full-text child once, keeps private indexes out of state',async()=>{
 const desk=new Desk('unused');
 let saves=0;
 desk.persist=async()=>{saves++};
 desk.db.documents=[{...story('parent'),fullTextId:'a'}, {...story('a'),readerOnly:true},
   {...story('gone'),deletedAt:'yesterday'},{...story('pending'),pendingFullText:true}];
 desk.db.verifiedFacts={secret:true};desk.db.research=[];
 assert.equal(await prepareKnowledge(desk),1);
 assert.equal(await prepareKnowledge(desk),0);
 assert.equal(saves,1);
 const state=desk.state();
 assert.equal(state.verifiedFacts,undefined);
 assert.equal(state.documents[1].knowledge,undefined);
 assert.equal(state.documents[0].knowledgeReady,true);
 assert.match(fullTextSummary([state.documents[0]]),/Indexed.*1 \/ 1/);
});

test('verified claims can change citation numbers but not supporting text or wording',async()=>{
 const verified={};let calls=0;
 const checkpoint={verified,key:JSON.stringify,parts:{},persist:async()=>{},accept:id=>verified[id]=true};
 const verify=(row,number,text)=>verifyBriefing(row,[{docId:'a',paragraphId:'p1',number,text}],'',async()=>{
   calls++;return '{"edits":[]}';
 },checkpoint);
 await verify('A [1]',1,'first');
 await verify('A [8]',8,'first');
 assert.equal(calls,1);
 await verify('A [8]',8,'second');
 await verify('B [8]',8,'second');
 assert.equal(calls,3);
});

test('conflicting values in a second source invalidate a previously checked line',async()=>{
 const verified={},first={number:1,docId:'first',paragraphId:'p1',text:'The 42-year-old chef died on December 4.'};
 const alternate={...first,docId:'other',number:2,text:'The 26-year-old chef died on December 4.'};
 const settings={verified,compact:true,key:JSON.stringify,parts:{},persist:async()=>{},accept:key=>verified[key]=true};
 const line='The chef was 42 [1]';
 await verifyBriefing(line,[first],'',async()=>'{"edits":[]}',settings);
 const result=await verifyBriefing(line,[first,alternate],'',async messages=>{
   assert.ok(messages.at(-1).content.includes(alternate.text));
   return '{"edits":[{"line":1,"text":"One source says 42 [1], another 26 [2]."}]}';
 },settings);
 assert.match(result,/26 \[2\]/);
});
