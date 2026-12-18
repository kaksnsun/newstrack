import test from 'node:test';
import assert from 'node:assert/strict';
import { communityContent } from '../community-content.mjs';

const tiiny = 'https://www.tiinyverse.com/posts/abc';
const forum = 'https://example.org/topic/34';
const publishedAt = '2026-12-01T09:30:00.000Z';
const ld = data => '<script type="application/ld+json">' + JSON.stringify(data) + '</script>';
const page = (data, body = '', url = tiiny) => {
  const text = '<html><head>' + ld(data) + '</head><body>' + body + '</body></html>';
  return {url, text, type:'text/html', bytes:Buffer.from(text)};
};
const post = {'@type':'DiscussionForumPosting', datePublished:publishedAt, text:'Truncated text'};

test('TiinyVerse keeps full original paragraphs, with a stable archive independent of replies, labels and edits to metadata', () => {
  function read(noise) {
    const html = '<article><header>' + noise + '</header><div><h1>系统更新</h1><span>Questions</span></div>' +
      '<div class="rich-content post-detail-body"><p>请问 <b>怎么</b>更新？</p><p>谢谢！</p>' +
      '<div class="comments"><p>' + noise + '</p></div><button>Like</button></div></article>' +
      '<article><h1>评论区</h1><p>' + noise + '</p></article>';
    return communityContent(page({...post, url:tiiny, headline:'Truncated', author:noise, comment:[{text:noise}], dateModified:noise}, html), tiiny);
  }
  const item = read('secret');
  const content = {url:tiiny, title:'系统更新', blocks:['请问 怎么更新？', '谢谢！'], publishedAt};
  assert.deepEqual(item, {...content, raw:Buffer.from(JSON.stringify(content)), kind:'web', extension:'json', publisher:'www.tiinyverse.com', community:true});
  assert.deepEqual(read('changed').raw, item.raw);
});

test('a short post without a heading takes its title from its own text, never from a placeholder or user', () => {
  const item = communityContent(page(null, '<article><h1>Media unavailable</h1><div class="post-detail-body"><p>Media unavailable</p><p>好了！</p></div></article>'), tiiny, publishedAt);
  assert.equal(item.title, '好了！');
  assert.deepEqual(item.blocks, ['好了！']);
  assert.equal(item.publishedAt, publishedAt);
});

test('structured main topic supports JSON-LD graphs without taking other topics or nested comment text', () => {
  const data = {'@graph':[
    {...post, url:'/topic/other', text:'Other'},
    {'@type':'WebPage', mainEntity:{...post, '@type':['https://schema.org/DiscussionForumPosting'], url:'/topic/34', headline:'Help', articleBody:'A\n\nB', comment:[{text:'irrelevant'}]}}
  ]};
  const item = communityContent(page(data, '', forum), forum);
  assert.equal(item.title, 'Help');
  assert.deepEqual(item.blocks, ['A', 'B']);
  assert.equal(item.publishedAt, publishedAt);
});

test('forum microdata ignores nested posts and uses the original publication timestamp', () => {
  const body = `<article itemscope itemtype="https://schema.org/DiscussionForumPosting">
    <h1>Setup</h1><time itemprop="dateModified" datetime="2026-12-17"></time>
    <div itemprop="comment"><time itemprop="datePublished" datetime="2026-12-15"></time><p itemprop="text">Reply</p></div>
    <meta itemprop="datePublished" content="2026-12-01T17:30:00+08:00">
    <div itemprop="articleBody"><p>Try this</p><p>Done!</p><div class="reply">Reply</div></div></article>`;
  const item = communityContent(page(null, body, forum), forum);
  assert.equal(item.title, 'Setup');
  assert.deepEqual(item.blocks, ['Try this', 'Done!']);
  assert.equal(item.publishedAt, publishedAt);
});

test('markup in structured post text cannot leak control text, replies or metadata into the archive', () => {
  const text = '<span class="post-tags">Tags</span><strong>Text only</strong><span class="reply">Reply</span><button>Like</button>';
  const item = communityContent(page({...post, text}, '', forum), forum);
  assert.deepEqual(item.blocks, ['Text only']);
});

test('ordinary news and listing pages are not consumed as posts', () => {
  for (const data of [null, {'@type':'NewsArticle', comment:[post]}, {'@type':'ItemList', itemListElement:[post]}, {...post, url:'/topic/other'}]) {
    assert.equal(communityContent(page(data, '<article><h1>News</h1><p>Story</p></article>', forum), forum), null);
  }
  const news = '<article><h1>News</h1><div class="comments"><div itemtype="https://schema.org/DiscussionForumPosting"></div></div></article>';
  assert.equal(communityContent(page(null, news, forum), forum), null);
});

test('unavailable posts never fall back to replies, navigation or an update timestamp', () => {
  const html = '<nav>Notifications</nav><article><h1>Media unavailable</h1><p>Comment, not a post</p></article>';
  assert.throws(() => communityContent(page(null, html), tiiny, publishedAt), /正文/);
  assert.throws(() => communityContent(page({...post, text:'Media unavailable'}, html), tiiny), /正文/);
  assert.throws(() => communityContent(page({...post, datePublished:'', dateModified:publishedAt}), tiiny), /发布时间/);
});
