import assert from 'node:assert/strict';
import test from 'node:test';
import {searchInbox} from '../core.mjs';

function story(id,title,text,publishedDay='2026-12-17'){
  return {id,title,sourceName:'Desk',publishedDay,publishedAt:publishedDay+'T12:00:00Z',
    paragraphs:[{id:'p1',text}]};
}

test('numeric searches exclude larger numbers, decimals, grouped digits and alphanumeric codes in either field',()=>{
  const fragments=['620','$625','462','62.5','1.62','1,062','62,000','G62','62A'];
  const docs=fragments.flatMap(value=>[
    story('headline-'+value,value,'No number in the text.'),
    story('body-'+value,'Unrelated headline',value),
  ]);
  assert.deepEqual(searchInbox(docs,'62'),[]);
});

test('standalone numbers match in Chinese text, amounts, percentages, hyphenated ages and before punctuation',()=>{
  const examples=['至少62人受伤','It cost $62.','Up 62%','A 62-year-old','At least 62, officials said.'];
  const docs=examples.map(text=>story(text,'Update',text));
  const hits=searchInbox(docs,'62');
  assert.deepEqual(hits.map(hit=>hit.docId).sort(),[...examples].sort());
  assert.ok(hits.every(hit=>hit.matchType==='body'));
});

test('an older exact headline outranks newer body hits before applying the result limit',()=>{
  const docs=Array.from({length:85},(_,i)=>story('body-'+i,'Update','There were 62 casualties.'));
  const earthquake=story('quake','Rescue crews inspect 62 buildings after a local earthquake','Rescue efforts continue.','2026-12-14');
  earthquake.paragraphs.push({id:'p3',text:'The inspection list included 62 buildings.'});
  const hits=searchInbox([...docs,earthquake],'62',{},1);
  assert.deepEqual(hits.map(h=>[h.docId,h.matchType,h.paragraphId]),[['quake','title','p3']]);
});

test('exact words in headlines and bodies outrank partial word matches across dates',()=>{
  const docs=[
    story('partial','At least 62 killed','A killing was reported.'),
    story('body','Wildlife report','Predators kill prey.','2026-12-16'),
    story('headline','Can a frost KILL crops?','Farmers prepare for cold weather.','2026-12-15'),
  ];
  assert.deepEqual(searchInbox(docs,'kill').map(h=>[h.docId,h.matchType]),[
    ['headline','title'],['body','body'],['partial','related'],
  ]);
});

test('repeated passages do not crowd other stories out and headline-only hits do not invent a paragraph',()=>{
  const repeated=story('repeated','G20 summit','G20 summit coverage.');
  repeated.paragraphs.push({id:'p2',text:'More G20 summit news.'});
  const headline=story('headline','G20 summit update','A report.','2026-12-16');
  const body=story('body','Daily news','G20 summit opens.');
  const hits=searchInbox([repeated,headline,body],'G20 summit',{},3);
  assert.deepEqual(hits.map(h=>h.docId),['repeated','headline','body']);
  assert.equal(hits[1].titleOnly,true);
  assert.equal(hits[1].paragraphId,undefined);
});

test('project and reading filters apply before ranking and limiting inbox results',()=>{
  const docs=[
    {...story('other','62 km','Distance'),smartMatches:{other:{}}},
    {...story('read','62 injured','More to come.'),smartMatches:{g20:{}},read:true},
    {...story('unread','Summit update','62 delegates.'),smartMatches:{g20:{}},read:false},
  ];
  const ids=filters=>searchInbox(docs,'62',{subscriptionId:'g20',...filters},1).map(h=>h.docId);
  assert.deepEqual(ids({unread:true}),['unread']);
  assert.deepEqual(ids({read:true}),['read']);
});

test('both the visible feed title and updated headline find the same downloaded article',()=>{
  const feed={...story('feed','62 injured','Feed excerpt'),fullTextId:'full'};
  const full={...story('full','Rescue underway','Teams arrived.'),readerOnly:true,parentId:'feed'};
  for(const [query,title] of [['62',feed.title],['rescue',full.title]]){
    const hits=searchInbox([feed,full],query);
    assert.deepEqual(hits.map(h=>[h.docId,h.title,h.matchType]),[['full',title,'title']]);
  }
});
