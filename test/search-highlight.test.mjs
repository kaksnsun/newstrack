import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {parseHTML} from 'linkedom';
import {searchInbox,inboxTerms} from '../core.mjs';
import {inboxPattern,matchPriority} from '../public/search-match.js';
import {sourceLabel,storyCount} from '../public/i18n.js';
import {escapeHTML} from '../public/citations.js';

// Exercise the inbox renderer without running the browser startup code.
const source=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
const render=new Function('e','sourceLabel','storyCount','q','words','hits','list','selected','inboxPattern','matchPriority',`
 const docs=()=>list,ic=()=>'',articleStatusLine=()=>'',projects=()=>[],smartBadges=()=>'';
 const iconButton=(name,label,attrs)=>'<button '+attrs+'></button>';
 const readFilter='all',today=()=>'2026-12-17',docDay=d=>d.publishedDay,searchResults=hits;
 ${source.slice(source.indexOf('function inboxSummary('),source.indexOf('function articleStatusLine('))}
 ${source.slice(source.indexOf('function inboxHighlighter('),source.indexOf('function settingsPage('))}
 inboxSearchTerms=words;
 return inboxContent(list);
`);
function inbox(query,list,hits,selected=new Set()){
 const html=render(escapeHTML,sourceLabel,storyCount,query,inboxTerms(query),hits,list,selected,inboxPattern,matchPriority);
 return parseHTML('<html><body>'+html+'</body></html>').document;
}
function results(query,title,paragraphs){
 const doc={id:'story',sourceName:'Desk',title,paragraphs:paragraphs.map((text,i)=>({text,id:'p'+i})),publishedDay:'2026-12-17'};
 return inbox(query,[doc],searchInbox([doc],query));
}
const marks=element=>[...element.querySelectorAll('mark')].map(m=>m.textContent);

test('search highlights titles, the first excerpt and extra paragraphs while keeping the target',()=>{
 const doc=results('G20 纽约地铁案','g20 纽约地铁案',['G20 纽约地铁案','纽约地铁','g20']);
 assert.equal(doc.querySelectorAll('.search-hit').length,1);
 assert.deepEqual(marks(doc.querySelector('.story-title')),['g20','纽约地铁案']);
 assert.deepEqual(marks(doc.querySelector('.search-paragraph p')),['G20','纽约地铁案']);
 assert.deepEqual(marks(doc.querySelector('details')),['纽约地铁','g20']);
 assert.equal(doc.querySelector('details [data-open]').dataset.paragraph,'p1');
});

test('punctuation is literal and neither titles nor matched text can insert markup',()=>{
 const title='C++ & A.B <em> test',text='C++ code A.B AxB <em> & <img src=x>';
 const doc=results('C++ A.B <em>',title,[text]);
 assert.equal(doc.querySelector('.story-title').textContent,title);
 assert.equal(doc.querySelector('.search-paragraph p').textContent,text);
 assert.deepEqual(marks(doc.querySelector('.search-paragraph p')),['C++','A.B','<em>']);
 assert.equal(doc.querySelector('em,img'),null);
});

test('a long excerpt includes a late match and omits unrelated passages',()=>{
 const doc=results('SpaceX','SpaceX',['a'.repeat(900)+'sPacEX'+'b'.repeat(500),'first paragraph without the word']);
 const excerpt=doc.querySelector('.search-paragraph p');
 assert.deepEqual(marks(excerpt),['sPacEX']);
 assert.equal(excerpt.textContent.length,402);
 assert.ok(excerpt.textContent.startsWith('…')&&excerpt.textContent.endsWith('…'));
 assert.equal(doc.querySelector('details'),null);
});

test('numeric highlights use the same boundaries in titles, summaries and passages, across dates',()=>{
 const list=[
  {id:'recent',title:'620 attendees',publishedDay:'2026-12-17',paragraphs:[{id:'p1',text:'62 attended in person.'}]},
  {id:'older',title:'At least 62 killed',publishedDay:'2026-12-14',summaryPreview:'至少62人，另有462人受伤。',
   paragraphs:[{id:'p1',text:'620 or 62.5'},{id:'p3',text:'$625, 62,000 and 62%.'}]},
 ];
 const doc=inbox('62',list,searchInbox(list,'62'));
 assert.deepEqual([...doc.querySelectorAll('.day-divider')].map(el=>el.textContent.trim()),
  ['Headline matches · 2026-12-14 1 story','Full-text matches · Today · 2026-12-17 1 story']);
 const [first,second]=doc.querySelectorAll('article');
 assert.equal(first.querySelector('.story-title').dataset.paragraph,'p3');
 assert.deepEqual(marks(first),['62','62','62']);
 assert.deepEqual(marks(second.querySelector('.story-title')),[]);
 assert.deepEqual(marks(second),['62']);
});

test('only the headline matches, including while the full text is pending',()=>{
 for(const paragraphs of [[],['Other text.']]){
  const doc=results('62','At least 62 killed',paragraphs);
  assert.ok(doc.querySelector('.story-title[data-open="story"]'));
  assert.equal(doc.querySelector('.search-matches,[data-paragraph]'),null);
 }
});

test('search groups matched inbox articles by date and keeps reading targets separate from article actions',()=>{
 const list=[
  {id:'feed',fullTextId:'full',sourceName:'Desk',title:'G20 summit',publishedDay:'2026-12-17',
   kind:'rss',thumbnail:{available:true},read:true,saved:true,summaryPreview:'Coverage of the G20 summit.'},
  {id:'second',sourceName:'Desk',title:'G20 talks',publishedDay:'2026-12-17'},
  {id:'older',sourceName:'Desk',title:'G20 preview',publishedDay:'2026-12-16'},
 ];
 // Relevance order differs from the inbox. A feed entry and its full text count only once.
 const hits=[
  {docId:'older',paragraphId:'p1',text:'G20 preview'},
  {docId:'full',paragraphId:'p3',text:'G20 agenda'},
  {docId:'feed',paragraphId:'p0',text:'G20 introduction'},
  {docId:'second',paragraphId:'p2',text:'G20 talks'},
 ];
 const unmatched={id:'other',sourceName:'Desk',title:'Sports',publishedDay:'2026-12-15'};
 const doc=inbox('G20',[...list,unmatched],hits,new Set(['feed']));
 assert.deepEqual([...doc.querySelectorAll('.day-divider')].map(el=>el.textContent.trim()),['Today · 2026-12-17 2 stories','2026-12-16 1 story']);
 const rows=[...doc.querySelectorAll('.news-row.search-hit')];
 assert.deepEqual(rows.map(row=>row.querySelector('.news-story-body .story-title').textContent),list.map(d=>d.title));
 const first=rows[0];
 assert.ok(first.classList.contains('is-read'));
 assert.equal(first.querySelector('.news-excerpt').textContent,list[0].summaryPreview);
 assert.equal(rows[1].querySelector('.news-excerpt'),null);
 assert.ok(first.querySelector('.news-thumbnail img'));
 assert.ok(first.querySelector('.select-news [data-select-doc="feed"][checked]'));
 assert.equal(rows[1].querySelector('[data-select-doc="second"]').hasAttribute('checked'),false);
 assert.ok(first.querySelector('[data-save="feed"][aria-pressed="true"]'));
 assert.ok(first.querySelector('[data-delete-doc="feed"]'));
 assert.ok(first.querySelector('.search-matches [data-open="full"][data-paragraph="p3"]'));
 assert.ok(first.querySelector('.search-matches details [data-open="feed"][data-paragraph="p0"]'));
});

test('an updated full-text headline can be the only hit and still opens the right paragraph',()=>{
 const story={id:'feed',fullTextId:'full',title:'Summit',publishedDay:'2026-12-17'};
 const hit={docId:'full',title:'G20 summit',text:'Opening day',paragraphId:'p9'};
 const doc=inbox('G20',[story],[hit]);
 const title=doc.querySelector('.story-title');
 assert.deepEqual(marks(title),['G20']);
 assert.equal(title.dataset.open,'full');
 assert.equal(title.dataset.paragraph,'p9');
 assert.equal(doc.querySelector('[data-delete-doc]').dataset.deleteDoc,'feed');
});

test('clearing the query restores regular inbox rows without match controls',()=>{
 const list=[{id:'feed',sourceName:'Desk',title:'G20 summit',publishedDay:'2026-12-17',summaryPreview:'G20 news.'}];
 const doc=inbox('',list,null);
 assert.equal(doc.querySelector('.news-row .news-excerpt').textContent,'G20 news.');
 assert.ok(doc.querySelector('.story-title[data-open="feed"]'));
 assert.equal(doc.querySelector('.search-hit,.search-matches,mark,[data-paragraph]'),null);
});
