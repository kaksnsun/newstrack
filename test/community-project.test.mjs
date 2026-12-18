import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Desk} from '../core.mjs';
import {Workflow} from '../workflow.mjs';
import {SmartSubscriptions} from '../smart.mjs';
import {ChannelReader} from '../projects.mjs';
import {resolveArticle} from '../articles.mjs';
import {allPosts as unrestricted} from '../community.mjs';

const site = 'https://www.tiinyverse.com/';
const allPosts = '收集 TiinyVerse 的所有帖子';
const input = keywords => ({name:'TiinyVerse', collectionMode:'scheduled',
  spec:{sites:[site], keywords, screeningMode:'title', lookbackDays:7, interval:20}});

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'community-project-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  let clock = new Date('2026-12-18T08:00:00Z');
  const posts = [
    {id:'post1', title:'求助', body:'电池无法充电。', publishedAtRaw:'2026-12-18T06:00:00Z'},
    {id:'post2', title:'A new project', body:'Hello!', publishedAtRaw:'2026-12-12T06:00:00Z'},
    {id:'old', title:'Old post', body:'Edited recently', publishedAtRaw:'2026-12-01T06:00:00Z', contentEditedAt:'2026-12-18T07:00:00Z'}
  ];
  const pages = [], states = [], prompts = [], details = [];
  const fetcher = async url => {
    const {origin, pathname, searchParams} = new URL(url);
    assert.equal(origin + '/', site);
    const reply = (text, type='text/html') => ({url, text, type, bytes:Buffer.from(text)});
    if (pathname === '/api/pages/square') {
      const cursor = searchParams.get('cursor');
      pages.push(cursor);
      const rows = cursor === null ? posts.slice(0,1) : cursor === 'page2' ? posts.slice(1) : [];
      return reply(JSON.stringify({
        posts:rows.map(({body,...card}) => ({...card, author:'not-an-author-match'})),
        pageInfo:{hasNextPage:cursor === null, nextCursor:cursor === null ? 'page2' : null}
      }), 'application/json');
    }
    if (pathname === '/') return reply('<html><body><a href="/notifications">Notifications</a></body></html>');
    const row = posts.find(p => pathname === '/posts/' + p.id);
    assert.ok(row, 'Unexpected non-post URL ' + url);
    details.push(row.id);
    const data = {'@type':'DiscussionForumPosting', url, headline:row.title, text:row.body,
      datePublished:row.publishedAtRaw, dateModified:row.contentEditedAt, comment:[{text:'电池 comment-only'}]};
    return reply(`<html><head><script type="application/ld+json">${JSON.stringify(data)}</script></head>
      <body><article><header>not-an-author-match</header><h1>${row.title}</h1>
      <div class="post-detail-body"><p>${row.body}</p></div></article>
      <div class="comments">电池 comment-only</div></body></html>`);
  };
  const desk = await new Desk(dir,{fetcher}).init();
  const workflow = await new Workflow(desk).init();
  const llm = async (_, messages) => {
    prompts.push(messages);
    if (!messages[0].content.includes('任务编译器')) throw new Error('Unexpected LLM review');
    return JSON.stringify({queries:['电池'], rules:'电池问题', labels:[], lookbackDays:7});
  };
  const smart = await new SmartSubscriptions(desk,workflow,{now:()=>clock,llm}).init();
  t.after(() => smart.close());
  smart.jev = async (_,state) => {
    states.push(state);
    assert.equal(typeof state.content,'string','Expected the original post body');
    return {answers:{relevant:{type:'noul', noul:state.content.includes('电池') ? .99 : .01}}};
  };
  const finish = async id => {
    await smart.active.get(id)?.job.promise;
    const project = smart.subscription(id);
    assert.ok(!project.error,project.error);
    assert.equal(project.lastStats.failed,0,project.error);
    return project.lastStats;
  };
  const tick = async id => {
    clock = new Date(+clock + 21*60000);
    const previous = smart.subscription(id).lastStats.id;
    await smart.tick();
    const stats = await finish(id);
    assert.notEqual(stats.id,previous);
    return stats;
  };
  const inbox = () => desk.db.documents.filter(d=>!d.deletedAt&&!d.supersededBy&&!d.readerOnly);
  return {desk,smart,posts,pages,states,prompts,details,finish,tick,inbox};
}

test('all community posts still require a focus and use the original publication window across pages, without a model', async t => {
  const {smart,desk,pages,states,prompts,finish,inbox} = await fixture(t);
  await assert.rejects(smart.save(input('   ')),/关键词|需求/);
  assert.equal(pages.length,0);
  const {id} = await smart.save(input(allPosts));
  const stats = await finish(id);
  assert.deepEqual(pages,[null,'page2']);
  assert.equal(stats.accepted,2);
  assert.deepEqual(inbox().map(d=>d.title).sort(),['A new project','求助']);
  for (const doc of inbox()) {
    assert.deepEqual(doc.smartMatches[id].labels || [],[]);
    const archive = await readFile(join(desk.dir,'originals',doc.originalFile),'utf8');
    assert.doesNotMatch(archive,/comment-only|not-an-author-match|Notifications/);
  }
  assert.deepEqual([states.length,prompts.length],[0,0]);
});

test('scheduled community collection skips repeats, versions edits and never restores a deleted post', async t => {
  const {smart,desk,posts,states,prompts,details,finish,tick,inbox} = await fixture(t);
  const {id} = await smart.save(input(allPosts));
  await finish(id);
  const first = inbox().find(doc=>doc.title==='求助');
  assert.ok(first);
  posts[0].updatedAt='2026-12-18T08:15:00Z';
  posts[0].commentCount=20;
  const repeat = await tick(id);
  assert.equal(repeat.accepted,0);
  assert.equal(repeat.updated,0);
  assert.equal(desk.db.documents.length,2);
  assert.equal(details.length,2);
  Object.assign(posts[0],{body:'已经修好！',contentEditedAt:'2026-12-18T08:30:00Z'});
  const changed = await tick(id);
  assert.equal(changed.updated,1);
  assert.equal(details.length,3);
  assert.equal(inbox().length,2);
  const edited = inbox().find(doc=>doc.url===first.url);
  assert.equal(first.supersededBy,edited.id);
  assert.deepEqual(edited.paragraphs.map(p=>p.text),['已经修好！']);
  await desk.deleteDocuments([edited.id]);
  Object.assign(posts[0],{body:'第二次更新',contentEditedAt:'2026-12-18T08:50:00Z'});
  await tick(id);
  assert.deepEqual(inbox().map(doc=>doc.title),['A new project']);
  assert.deepEqual([states.length,prompts.length],[0,0]);
});

test('targeted quick screening sees only post titles and bodies, ignoring keyword hits in replies', async t => {
  const {smart,states,finish,inbox} = await fixture(t);
  smart.workflow.resolve = () => ({id:'test'});
  smart.connections.jev.baseURL = 'http://127.0.0.1:9999';
  const {id} = await smart.save(input('只关注电池问题'));
  const stats = await finish(id);
  assert.deepEqual(states.sort((a,b)=>a.title<b.title?-1:1),[
    {title:'A new project',content:'Hello!'},
    {title:'求助',content:'电池无法充电。'}
  ]);
  assert.equal(stats.accepted,1);
  assert.ok(stats.filtered>=1);
  assert.deepEqual(inbox().map(doc=>doc.title),['求助']);
});

test('precise screening verifies the main post with evidence and keeps labels and replies out, including after an edit', async t => {
  const {smart,posts,finish,tick,inbox} = await fixture(t);
  smart.workflow.resolve = () => ({id:'test'});
  const reviews=[];
  smart.llm=async (_, messages)=>{
    if(messages[0].content.includes('任务编译器'))return JSON.stringify({
      queries:['电池'],rules:'电池问题',labels:[{name:'问题',description:'未解决'}],lookbackDays:7
    });
    const data=JSON.parse(messages[1].content);
    reviews.push(data);
    if(!data.paragraphs[0].text.includes('电池'))return '{"matches":false,"reason":"未提及电池"}';
    return JSON.stringify({matches:true,labels:['问题'],summary:'电池问题',reason:'正文提到充电',
      evidence:[{paragraphId:'p1',quote:'电池'}]});
  };
  const project=input('所有关于电池问题的帖子');
  project.spec.screeningMode='full';
  delete project.spec.lookbackDays;
  const {id}=await smart.save(project);
  const stats=await finish(id);
  assert.equal(stats.accepted,1);
  assert.equal(stats.filtered,1);
  assert.deepEqual(inbox()[0].smartMatches[id].labels,[]);
  assert.deepEqual(Object.keys(reviews[0]).sort(),['paragraphs','rules','title']);
  assert.doesNotMatch(JSON.stringify(reviews),/not-an-author-match|comment-only|https:|Media unavailable/);
  await tick(id);
  assert.equal(reviews.length,2);
  Object.assign(posts[1],{body:'电池不充电',contentEditedAt:'2026-12-18T08:25:00Z'});
  assert.equal((await tick(id)).accepted,1);
  assert.equal(reviews.length,3);
});

test('opening a previously saved link downloads only the original, even if it is shorter than a news article',async t=>{
  const {desk,smart} = await fixture(t);
  const {id}=await smart.save({...input(allPosts),enabled:false});
  const sourceId=smart.subscription(id).sourceId;
  const doc=await desk.addDocument({sourceId,title:'Media unavailable',url:site+'posts/post1',
    kind:'web',pendingFullText:true,blocks:[],raw:Buffer.from('{}')});
  const result=await resolveArticle(desk,doc.id);
  assert.equal(result.status,'full');
  assert.equal(doc.title,'求助');
  assert.deepEqual(result.document.paragraphs.map(p=>p.text),['电池无法充电。']);
});

test('the same post from a website and RSS never uses the feed excerpt or a second screening path', async t=>{
  const {smart,states,finish,details,inbox} = await fixture(t);
  smart.workflow.resolve = () => ({id:'test'});
  smart.connections.jev.baseURL = 'http://127.0.0.1:9999';
  smart.channels.feed=async()=>[{url:'https://tiinyverse.com/posts/post2/?ref=feed#comments',
    title:'电池',entry:{title:'电池',contentSnippet:'电池 comment-only'}}];
  const project=input('只关注电池问题');
  project.spec.feeds=['https://example.org/feed'];
  const {id}=await smart.save(project);
  const stats=await finish(id);
  assert.equal(stats.candidates,2);
  assert.equal(details.length,2);
  assert.equal(states.length,2);
  assert.deepEqual(inbox().map(doc=>doc.title),['求助']);
  assert.ok(!('undefined' in smart.subscription(id).seen));
});

test('the original publication window applies even when the project asks for all posts',async t=>{
  const {smart,posts,finish,details} = await fixture(t);
  posts[0].publishedAtRaw='2026-12-18T08:01:00Z';
  posts[1].publishedAtRaw='2026-12-04T08:00:00Z';
  const project=input('我想跑这个社区里的所有帖子');
  project.spec.lookbackDays=14;
  const {id}=await smart.save(project);
  assert.equal((await finish(id)).accepted,1);
  assert.deepEqual(details,['post2']);
  assert.ok(unrestricted('收集该社区的全部帖子，不限主题'));
  for(const focus of ['','所有升级问题的帖子','所有帖子，排除广告','所有帖子里明显是负面舆情的内容','all posts about a product']){
    assert.equal(unrestricted(focus),false);
  }
});

test('semantic discussion listings follow same-site pages without treating replies as posts', async()=>{
  const base='https://forum.example.org/';
  const post=id=>`<article itemtype="https://schema.org/DiscussionForumPosting">
    <h2><a href="/t/${id}">中文${id}</a></h2><time itemprop="datePublished" datetime="2026-12-17"></time></article>`;
  const reader=new ChannelReader(async url=>({url,text:url===base?
    post(1)+'<section class="comments">'+post(3)+'</section><a rel="next" href="/page2">Next</a>':
    post(1)+post(2)+'<a rel="next" href="https://elsewhere.example/">Next</a>'}));
  const rows=await reader.site(base,{now:new Date('2026-12-18'),days:7});
  assert.deepEqual(rows.map(row=>row.title),['中文1','中文2']);
  assert.ok(rows.every(row=>row.community));
});

test('a broken continuation preserves already discovered posts and reports an incomplete source', async()=>{
  const reader=new ChannelReader(async url=>({url,text:JSON.stringify({
    posts:[{id:'post1',title:'Update',publishedAtRaw:'2026-12-17'}],pageInfo:{hasNextPage:true,nextCursor:'same'}
  })}));
  const entry={};
  const rows=await reader.site(site,{now:new Date('2026-12-18'),days:7,entry});
  assert.equal(rows.length,1);
  assert.match(entry.reason,/未能全部读取/);
});
