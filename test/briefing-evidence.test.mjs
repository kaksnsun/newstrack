import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceSentences, briefingMaterials, verifyClockReferences } from '../briefing-evidence.mjs';

function story(id) {
  const paragraphs = Array.from({length: 9}, (_, i) => ({id: 'p'+i, text: 'Archived detail '+i+' from '+id}));
  return {id, title:id, paragraphs, smartMatches:{project:{
    documentId:id, summary:'Collection summary', evidence:[{paragraphId:'p2', quote:paragraphs[2].text}]
  }}};
}

test('a briefing reuses the verified original and opens only requested neighboring paragraphs', async () => {
  const a=story('A'), b=story('B'), c=story('C');
  c.smartMatches.project.evidence[0].quote='no longer in the original';
  const result=await briefingMaterials([a,b,c],['project'],'Explain the change',async messages=>{
    assert.doesNotMatch(messages[0].content,/\p{Script=Han}/u);
    const input=JSON.parse(messages[1].content);
    assert.equal(input.stories.length,2);
    assert.equal(input.stories[0].summary,'Collection summary');
    assert.deepEqual(input.stories[0].quotes,[a.paragraphs[2].text]);
    return '{"reread":[{"story":2,"terms":["detail 7"]}]}';
  });
  assert.deepEqual(result.stories.map(d=>d.paragraphs.map(p=>p.id)),[
    ['p2'],['p2','p6','p7','p8'],c.paragraphs.map(p=>p.id)
  ]);
  assert.deepEqual(result.stats,{cachedStories:2,rereadStories:2,missingCards:1});
});

test('a stale, foreign or out-of-scope reference cannot qualify as evidence', async () => {
  const a=story('A');
  a.smartMatches.project.documentId='previous';
  a.smartMatches.other={...a.smartMatches.project,documentId:'A'};
  a.shortSummary={text:'cached summary [1]',citations:[{docId:'B',paragraphId:'p2',text:a.paragraphs[2].text}]};
  const none=await briefingMaterials([a],['project'],'',()=>assert.fail());
  assert.equal(none,null);
  a.shortSummary.citations[0].docId='A';
  const valid=await briefingMaterials([a],['project'],'',async()=>'{"reread":[]}');
  assert.deepEqual(valid.stories[0].paragraphs,[a.paragraphs[2]]);
});

test('an invalid review plan or unlocatable detail falls back to cached full text', async () => {
  for (const plan of ['malformed','{"reread":[{"story":8,"terms":[]}]}','{"reread":[{"story":1,"terms":["absent"]}]}']) {
    const a=story('A'), result=await briefingMaterials([a],[],'',async()=>plan);
    assert.deepEqual(result.stories[0].paragraphs,a.paragraphs);
    assert.equal(result.stats.rereadStories,1);
  }
});

test('a sentence address maps back to exact wording and its original paragraph number', () => {
  const rows=sourceSentences([{number:17,text:'The hearing was proposed. No ruling has been issued.'}]);
  assert.deepEqual(rows.map(r=>[r.id,r.number,r.text]),[
    ['17.1',17,'The hearing was proposed.'],['17.2',17,'No ruling has been issued.']
  ]);
});

test('review timeouts reread only the affected group from the archive and later groups still run',async()=>{
  const docs=Array.from({length:18},(_,i)=>story(String(i)));
  const groups=[];
  const result=await briefingMaterials(docs,['project'],'',async messages=>{
    const batch=JSON.parse(messages[1].content).stories;
    groups.push(batch.length);
    if(groups.length===2)throw new DOMException('The operation was aborted due to timeout','TimeoutError');
    return '{"reread":[]}';
  });
  assert.deepEqual(groups,[8,8,2]);
  assert.equal(result.stats.rereadStories,8);
  for(const [i,doc] of result.stories.entries()){
    assert.deepEqual(doc.paragraphs,i>=8&&i<16?docs[i].paragraphs:[docs[i].paragraphs[2]]);
  }
});

test('a cached overview keeps original event times from both sources and excludes the byline',async()=>{
 const a=story('A'),b=story('B');
 a.paragraphs.push({id:'time',text:'According to the police the incident occurred at 21:30 EST.'});
 b.paragraphs.push({id:'time',text:'The witness instead put the incident at 23:20 local time.'},
  {id:'byline',text:'Updated on Monday at 16:30.'});
 const result=await briefingMaterials([a,b],['project'],'Summarize the accounts',async()=>'{"reread":[]}');
 assert.deepEqual(result.stories.map(d=>d.paragraphs.map(p=>p.id)),[['p2','time'],['p2','time']]);
});

test('time-only citation groups drop unrelated references while preserving other sourced claims',()=>{
 const evidence=[{number:2,text:'The train arrived at 11:20 p.m.'},{number:3,text:'A hearing was held in court.'}];
 assert.equal(verifyClockReferences('The train arrived at 11:20 p.m. [2] [3] and a hearing followed [3].',evidence),
  'The train arrived at 11:20 p.m. [2] and a hearing followed [3].');
 const text='有报道给出的时间是晚上11:20左右 [2] [3]；次日开庭 [3]。';
 assert.equal(verifyClockReferences(text,evidence),'有报道给出的时间是晚上11:20左右 [2]；次日开庭 [3]。');
 assert.equal(verifyClockReferences('两篇报道均提及此事 [2] [3]',evidence),'两篇报道均提及此事 [2] [3]');
});

test('title-only intake uses verbatim archived leads with dispute and event time evidence when a summary is unavailable',async()=>{
 const doc=story('G20'),other=story('second');
 doc.kind='web';doc.smartMatches.project={screeningMode:'title'};
 doc.paragraphs=Array.from({length:15},(_,i)=>({id:'p'+i,text:'An archived account of the international summit and the final agreement. '+i}));
 doc.paragraphs[10].text='The government denied reports of a final agreement at the summit.';
 doc.paragraphs[13].text='The session opened at 15:30.';
 const result=await briefingMaterials([doc,other],['project'],'',async()=>'{"reread":[]}');
 const selected=result.stories[0].paragraphs;
 assert.equal(result.stats.extractedStories,1);
 assert.ok(selected.length<6&&[0,10,13].every(i=>selected.includes(doc.paragraphs[i])));
 assert.ok(selected.every(p=>doc.paragraphs.includes(p)));
});
