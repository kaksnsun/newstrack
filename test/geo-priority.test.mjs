import test from 'node:test';
import assert from 'node:assert/strict';
import {indexGeography,locateNews,aggregateEarth} from '../geography.mjs';

function story(id,title,...paragraphs){
 const item={
  id,title,sourceName:'International Desk',publishedAt:'2026-12-14T10:00:00Z',
  smartMatches:{summit:{documentId:id}},
  paragraphs:paragraphs.map((text,i)=>({id:'p'+(i+1),text}))
 };
 item.geography=indexGeography(item);
 return item;
}
const places=doc=>locateNews(doc).map(p=>[p.en,p.level]);

test('map combines selected projects once per story, including unlocated stories',()=>{
 const shared={...story('both','Floods in Miami'),smartMatches:{a:{},b:{}}};
 const a={...story('a','Floods in Miami'),smartMatches:{a:{}}};
 const b={...story('b','No location provided'),smartMatches:{b:{}}};
 const other=story('other','Floods in Tokyo');
 const docs=[shared,a,b,other,{...other,id:'none',smartMatches:{}}];
 const union=aggregateEarth(docs,{projectIds:['b','a','a']});
 assert.equal(union.total,3);
 assert.equal(union.located,2);
 assert.deepEqual(union.groups.map(g=>[g.en,g.articles.map(a=>a.id)]),[['Miami',['both','a']]]);
 assert.deepEqual(union.unlocated.map(a=>a.id),['b']);
 assert.deepEqual(aggregateEarth(docs,{projectIds:['b']}),aggregateEarth(docs,{projectId:'b'}));
 assert.equal(aggregateEarth(docs,{projectId:'a'}).total,2);
 assert.equal(aggregateEarth(docs,{projectIds:['missing']}).total,0);
 assert.equal(aggregateEarth(docs,{projectIds:[]}).total,5);
 assert.deepEqual(aggregateEarth(docs,{projectIds:['']}),aggregateEarth(docs));
});

test('map venue evidence must agree within one selected project even across nearby dates',()=>{
 const first={...story('a','G20 summit opens in Miami'),url:'https://a.example/news',smartMatches:{a:{},other:{}}};
 const second={...first,id:'b',url:'https://b.example/news',smartMatches:{b:{},other:{}}};
 const target={...story('c','G20 summit concludes','Rooms in Miami sold out as soon as the event was announced.'),
  publishedAt:'2026-12-15T11:00:00Z',smartMatches:{a:{},b:{},other:{}}};
 const nextDay=projectIds=>aggregateEarth([first,second,target],{projectIds,from:'2026-12-15'});
 assert.equal(nextDay(['a','b']).located,0);
 assert.equal(nextDay(['other']).located,1);
 second.smartMatches.a={};
 const linked=nextDay(['a','b']);
 assert.equal(linked.total,1);
 assert.equal(linked.groups[0].articles[0].inferred,true);
});

test('English and Chinese spellings of a city resolve to the same map point',()=>{
 const english=story('en','Delegates met in Miami');
 const chinese=story('zh','代表团在迈阿密举行峰会');
 for(const doc of [english,chinese])assert.deepEqual(places(doc),[['Miami','city']]);
 const earth=aggregateEarth([english,chinese]);
 assert.equal(earth.groups.length,1);
 assert.equal(earth.groups[0].count,2);
});

test('a summit venue in the lead outweighs the country discussed in the headline',()=>{
 const item=story('meeting','War in Ukraine dominates G20 summit',
  'Leaders met at the G20 summit in Miami to discuss the war in Ukraine.');
 assert.deepEqual(places(item),[['Miami','city']]);
 const [place]=locateNews(item);
 assert.equal(place.paragraphId,'p1');
 assert.match(place.evidence,/in Miami/);
});

test('an agenda item alone does not establish a summit venue',()=>{
 const item=story('agenda','Leaders discuss the war in Ukraine at a summit',
  'The summit declaration called for an end to the war in Ukraine.');
 assert.deepEqual(places(item),[]);
});

test('a named host city is more precise than its containing state',()=>{
 const item=story('doral','Trade summit opens in Doral, Florida',
  'Trade ministers met in Doral, Florida, for the annual summit.');
 assert.deepEqual(places(item),[['Doral','city']]);
});

test('a statewide event with no city evidence stays at the regional level',()=>{
 assert.deepEqual(places(story('floods','Floods in Florida force school closures')),[['Florida','region']]);
});

test('a separate local event keeps its location even when another story shares the summit and project',()=>{
 const meeting=story('delegates','Leaders met at the G20 summit in Miami');
 const quake=story('quake','Earthquake in Japan disrupts transport',
  'An earthquake in Japan disrupted train services.',
  'The prime minister received the news at the G20 summit in Miami.');
 const earth=aggregateEarth([meeting,quake],{projectId:'summit'});
 assert.equal(earth.located,2);
 assert.deepEqual(earth.groups.map(g=>[g.en,g.articles.map(a=>a.id)]).sort(),[
  ['Japan',['quake']],['Miami',['delegates']]
 ]);
});

test('an ambiguous city name without state or country context does not get an arbitrary point',()=>{
 const item=story('ambiguous','Floods in Springfield close local schools',
  'Residents of Springfield were told to stay away from the river.');
 assert.deepEqual(places(item),[]);
});

test('current meeting excludes historical, unrelated and agenda locations',()=>{
 const item=story('news','G20 leaders split on Ukraine',
  'Leaders are divided over the wars in Ukraine and Iran.',
  'The 2017 APEC CEO Summit in Da Nang discussed trade.',
  'At the 2025 G20 in Johannesburg, the leaders also met.',
  'The EU, meanwhile, held talks in Jerusalem.',
  'Leaders arrived for the G20 summit in the US city of Miami.');
 assert.deepEqual(places(item),[['Miami','city']]);
 assert.equal(locateNews(item)[0].paragraphId,'p5');
});

test('consensus requires independent publications, an article-local clue and matching project, date and meeting',()=>{
 const first=story('a','G20 summit opens in Miami');
 first.url='https://news.example/a';
 const second={...first,id:'b',url:'https://other.example/b'};
 const clue='Rooms in Miami sold out as soon as the event was announced.';
 const target=story('c','G20 summit concludes',clue);
 const check=(b=second,c=target)=>{
  const groups=aggregateEarth([first,b,c]).groups;
  return groups.flatMap(g=>g.articles).find(x=>x.id==='c');
 };
 assert.equal(places(target).length,0);
 assert.equal(check().inferred,true);
 assert.equal(check().evidence,clue);
 assert.equal(check().paragraphId,'p1');
 for(const change of [{url:'https://www.news.example/another'},{deletedAt:'now'},{supersededBy:'d'},
  {smartMatches:{elsewhere:{}}},{publishedAt:'2026-12-01T10:00:00Z'}]){
  assert.equal(check({...second,...change}),undefined);
 }
 assert.equal(check(second,story('c','G7 summit concludes',clue)),undefined);
 assert.equal(check(second,story('c','G20 summit concludes')),undefined);
 assert.equal(check(second,story('c','G20 summit concludes','They discussed the war in Ukraine.')),undefined);
 assert.equal(check(second,story('c','G20 summit concludes','Stocks rose sharply in Miami.')),undefined);
 assert.equal(check(second,{...target,geography:{...target.geography,status:'ready'}}),undefined);
 const nextDay=aggregateEarth([first,second,{...target,publishedAt:'2026-12-15T11:00:00Z'}],{from:'2026-12-15'});
 assert.equal(nextDay.total,1);
 assert.equal(nextDay.groups[0].articles[0].inferred,true);
});

test('local incidents and policies are not displaced by summit background',()=>{
 assert.deepEqual(places(story('law','A policy change in France','The G20 summit opened in Doral, Florida.')),[['France','country']]);
 assert.deepEqual(places(story('flood','Floods in Japan overshadow G20 summit in Miami')),[['Japan','country']]);
 assert.deepEqual(places(story('zh','在迈阿密峰会讨论乌克兰战争')),[['Miami','city']]);
});

test('US city names, state qualifiers and Washington DC stay distinct',()=>{
 assert.deepEqual(places(story('f','Floods in Houston, Texas')),[['Houston','city']]);
 assert.deepEqual(places(story('e','Earthquake in Springfield, Illinois')),[['Springfield','city']]);
 assert.deepEqual(places(story('dc','Leaders met in Washington, D.C.')),[['Washington, D.C.','city']]);
 assert.deepEqual(places(story('wa','Floods in Washington State')),[['Washington State','region']]);
 assert.deepEqual(places(story('ambiguous','Leaders met in Washington')),[]);
});

test('organization names, surnames and generic words are not summit venues',()=>{
 assert.deepEqual(places(story('un','COP31 draft deal discussed at UN climate talks in Turkey')),[['Turkey','country']]);
 assert.deepEqual(places(story('dire','Nepal came to COP31 in Dire Need')),[]);
 assert.deepEqual(places(story('meta','More Meta protests after police clashes')),[]);
 assert.deepEqual(places(story('law','Hillsborough law could leave families without funding')),[]);
});

test('upgrading retains a prior reviewed location only when original evidence is still present',()=>{
 const item=story('old','A change for commuters','London inspectors announced a revised timetable.');
 item.geography={version:2,status:'ready',locations:[{placeId:'london',paragraphId:'p1',relation:'event',evidence:item.paragraphs[0].text}]};
 assert.deepEqual(places(item),[['London','city']]);
 item.paragraphs[0].text='Nothing to report today.';
 assert.deepEqual(places(item),[]);
});
