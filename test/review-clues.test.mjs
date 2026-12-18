import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewClues} from '../review-clues.mjs';
import {headlineHints} from '../headline-screening.mjs';

const policy=(clues,keywords='Local reporting')=>reviewClues({spec:{keywords}},{headline:headlineHints({clues})});

test('eight kinds of clues distinguish specific identities from generic mentions',()=>{
 const cases=[
  [{people:['Marie Claire Durant']},'Marie Durant responds to questions','Durant signs with a new team','people'],
  [{places:['Brooklyn'],actions:['flooding']},'Major flooding in Brooklyn','A Brooklyn restaurant opens','places'],
  [{events:['G20 summit']},'G20 summit opens today','Leaders prepare for a summit','events'],
  [{organizations:['Northwind'],features:['satellites']},'Northwind builds satellites','Northwind holds annual party','organizations'],
  [{products:['RTX 5090']},'New RTX-5090 benchmarks','RTX prices rebound','products'],
  [{policies:['EU AI Act']},'The EU AI Act takes effect','The EU discusses new priorities','policies'],
  [{organizations:['Contoso'],actions:['acquisition']},'Contoso ends merger talks','A fashion brand ends merger talks','actions'],
  [{features:['chef','subway','attack']},'Chef injured in metro assault','A chef reviews a new recipe','features']
 ];
 for(const [clues,hit,miss,type] of cases){
  const p=policy(clues);
  assert.equal(p.trigger(hit,''),type,hit);
  assert.equal(p.trigger('Latest update',hit),type,hit);
  assert.equal(p.trigger(miss,''),undefined,miss);
 }
});
test('historical multiline plans recognize variants, combinations and specific slugs without admitting generic descriptors',()=>{
 const c=reviewClues({spec:{keywords:'Emrin Rui Ven Wells\nChinese Chef\nNew Subway Murder'}},
  {headline:{person:false,anchors:['emrin rui ven wells','chinese chef','subway murder']}});
 for(const title of ['Emrin Wells update','Wells Ruiven news','Wells Rui Ven case','Rui Ven Wells in Brooklyn'])assert.equal(c.trigger(title,''),'people');
 for(const title of ['Wells announces a new product','Chinese chef','Murder and killing','New York subway','Brooklyn'])assert.equal(c.trigger(title,''),undefined);
 assert.equal(c.trigger('NY subway attack',''),'features');
 assert.equal(c.trigger('A local story','','https://example.org/why-emrin-wells-matters'),'people');
 assert.equal(c.trigger('A local story','','https://example.org/story?utm_medium=emrin-wells'),undefined);
 assert.equal(c.trigger('A local story','','https://example.org/%xx'),undefined);
});
test('invalid hints are bounded and evidence points into the same paragraph chunks as storage',()=>{
 const hints=headlineHints({clues:{people:[false,'   ','X'.repeat(120), 'Jane Miller','Jane   Miller'],places:'Montana',actions:[3],invented:['anything']}});
 assert.deepEqual(hints.clues,{people:['jane miller']});
 const p=policy(hints.clues);
 const text='Jane Miller discussed the planned changes at the city council meeting.';
 const rows=p.passages(['x'.repeat(1801),'',...Array(12).fill('Other local reporting not about this person.'),{text}]);
 assert.deepEqual(rows.at(-1),{id:'p15',text});
 assert.ok(rows.length<=6);
});

test('a named meeting only in an itinerary is background, including spelling variants',()=>{
 const hints={aliases:['G7','G-7'],clues:{events:['G7 summit 2026']}};
 const p=reviewClues({spec:{keywords:'G7 summit 2026'}},{headline:hints});
 const lines=[
  'The minister, who was in Paris for the G-7 summit, ordered an investigation at home.',
  'The premier, while attending the G7, instructed rescuers to help local residents.',
 ];
 for(const line of lines){
  assert.ok(p.backgroundOnly({title:'Rescue efforts',blocks:[{text:line}]}));
  assert.ok(p.backgroundOnly({title:'Rescue efforts'},[{text:line}]));
  assert.ok(!p.backgroundOnly({title:'G7 summit security',blocks:[line]}));
  assert.ok(!p.backgroundOnly({title:'Responses',blocks:[line,'Later the G7 outlined its response.']},[{text:line}]));
 }
 assert.ok(!p.backgroundOnly({title:'Talks',blocks:['The minister, who was in Paris for the G7 summit, signed a joint declaration.']}));
 assert.ok(!p.backgroundOnly({title:'Changes',blocks:['The minister was to attend the G7 summit but cancelled her visit.']}));
 assert.ok(!p.backgroundOnly({title:'Responses',blocks:['The minister announced a deal on the sidelines of the G7 summit.']}));
});

test('do not veto a requested itinerary, a person or an unrelated event based on a travel clause',()=>{
 const item={title:'Minister responds',blocks:['Jane Miller, who was in London for the trade forum, ordered an investigation.']};
 for(const keywords of ['Jane Miller','Travel to the trade forum','参会行程','Peace summit']){
  const hints={person:keywords==='Jane Miller',clues:{events:['trade forum']}};
  if(keywords==='Peace summit')hints.clues.events=['Peace summit'];
  const p=reviewClues({spec:{keywords}},{headline:hints});
  assert.ok(!p.backgroundOnly(item),keywords);
 }
});

test('the shortlist includes the substantive meeting paragraph under a roundup heading',()=>{
 const p=reviewClues({spec:{keywords:'G7 summit 2026'}},{headline:{
  aliases:['G7'],clues:{events:['G7 summit 2026'],organizations:['G7'],actions:['summit','meeting']},
 }});
 const facts='Countries at the G7 summit discussed safeguards on exports and agreed to review the rules next year.';
 const blocks=[
  'This morning the cabinet held an emergency meeting on flood protection.',
  'An official said that a meeting of local representatives would follow.',
  'The latest meeting dealt with national relief efforts and emergency provisions.',
  'Meeting at city hall to address damage to local housing.',
  'G7 leaders warn of new trade risks',facts,
 ];
 const short=p.passages(blocks);
 assert.ok(short.some(row=>row.id==='p6'&&row.text===facts));
 assert.ok(short.some(row=>row.id==='p1'));
 assert.ok(short.length<=5);
});
