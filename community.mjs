import {parseHTML} from 'linkedom';
import {canonicalURL} from './network.mjs';
import {hash} from './core.mjs';
import {replies,structuredPost} from './community-content.mjs';

const isTiiny = url => /^(?:www\.)?tiinyverse\.com$/i.test(url.hostname);
const isPost = url => /^\/posts\/[a-z0-9_-]+\/?$/i.test(url.pathname);
const posting = '[itemtype$="/DiscussionForumPosting"]';
const day = 86400000;

export function knownCommunity(url) {
  const target = new URL(url);
  return isTiiny(target) && (target.pathname === '/' || isPost(target));
}

// A feed, saved queue or listing may refer to the same post. Keep a single
// permalink and do not reuse an RSS excerpt (which can contain replies).
export function normalizePost(row) {
  if (row.community || !/tiinyverse\.com/i.test(row.url)) return row;
  const target = new URL(row.url);
  if (!isTiiny(target)) return row;
  if (!isPost(target)) return null;
  return {url:'https://www.tiinyverse.com' + target.pathname.replace(/\/$/, ''), title:row.title, community:true};
}

// An unrestricted request must describe the entire scope. A qualifier such as
// “所有关于升级的帖子” still requires an individual relevance decision.
export function allPosts(focus) {
  const text = focus.trim().toLowerCase().replace(/[。.!！]+$/, '').trim();
  const source = '(?:tiinyverse(?:社区|论坛)?|(?:这个|该|本)?(?:社区|论坛|网站|站点))(?:里|中|上)?的?';
  const all = '(?:所有|全部|每一篇|每一条|全量)的?';
  return new RegExp('^(?:我想|请帮我|帮我|请)?(?:跑|采集|收集|抓取|获取|关注|收录|查看|拉取)?(?:' + source + all + '|' + all + '(?:' + source + ')?)(?:帖子|贴子|主帖|发帖)(?:[,，]?不限主题)?$').test(text.replace(/\s+/g, '')) ||
    /^(?:(?:collect|fetch|track|include) )?all (?:tiinyverse |community )?posts(?: (?:from|in|on) (?:tiinyverse|this community))?$/.test(text);
}

// Only the publisher's public list is used. Cards are previews, never originals.
async function tiinyPage(target, cursor, fetcher, signal) {
  const endpoint = new URL('https://www.tiinyverse.com/api/pages/square');
  endpoint.search = new URLSearchParams({
    category:target.searchParams.get('category') || 'All', sort:'latest',
    ranking:'home', compact:'true', projection:'card', ...(cursor ? {cursor} : {})
  });
  const raw = await fetcher(endpoint.href, {signal});
  let data;
  try { data = JSON.parse(raw.text); } catch { throw new Error('未能读取来源列表'); }
  if (!Array.isArray(data.posts) || typeof data.pageInfo?.hasNextPage !== 'boolean' ||
      (data.pageInfo.hasNextPage && (typeof data.pageInfo.nextCursor !== 'string' || !data.pageInfo.nextCursor))) {
    throw new Error('无法确认来源列表的下一页');
  }
  const rows = data.posts.map(post => {
    if (!/^[a-z0-9_-]+$/i.test(post?.id || '')) throw new Error('来源条目地址无效');
    const url = new URL('/posts/' + post.id, endpoint).href;
    const title = String(post.title || '').trim();
    const published_date = post.publishedAtRaw || '';
    // updatedAt also changes on activity. Only content edits change this key.
    const revision = hash(JSON.stringify([title, published_date, post.contentEditedAt, post.body]));
    return {url, title, published_date, postRevision:revision};
  });
  return {rows, next:data.pageInfo.hasNextPage ? data.pageInfo.nextCursor : null};
}

function forumPage(document, base) {
  const rows = [];
  for (const post of document.querySelectorAll(posting)) {
    if (post.closest(replies)) continue;
    post.querySelectorAll(replies).forEach(el => el.remove());
    const anchor = post.querySelector('a[itemprop~="url"],a[itemprop~="headline"],h1 a[href],h2 a[href],h3 a[href],a:has(h2),a:has(h3)');
    const heading = post.querySelector('[itemprop~="headline"],h1,h2,h3');
    const link = anchor?.getAttribute('href') || post.querySelector('link[itemprop~="url"]')?.getAttribute('href');
    if (!link && !post.querySelector('h1')) continue;
    const target = new URL(link || base, base);
    if (target.origin !== base.origin) continue;
    const date = post.querySelector('[itemprop~="datePublished"]');
    rows.push({url:canonicalURL(target),title:(heading || anchor)?.textContent.trim(),
      published_date:date?.getAttribute('datetime') || date?.getAttribute('content') || ''});
  }
  const href = document.querySelector('a[rel~="next"],link[rel~="next"]')?.getAttribute('href');
  const next = href && new URL(href, base);
  return {rows, next:next?.origin === base.origin ? canonicalURL(next) : null};
}

export async function communityList(url, fetcher, {now = new Date(), days = 7, signal, entry} = {}, document) {
  const target = new URL(url);
  const tiiny = knownCommunity(url);
  if (tiiny && isPost(target)) return [normalizePost({url})];
  if (!tiiny && ![...document.querySelectorAll(posting)].some(post => !post.closest(replies))) {
    const post = structuredPost(document, target);
    return post ? [{url, title:post.headline, published_date:post.datePublished, community:true}] : null;
  }
  const earliest = +now - days * day;
  const posts = new Map(), visited = new Set();
  let cursor = tiiny ? '' : target.href;
  while (cursor != null) {
    signal?.throwIfAborted();
    try {
      if (visited.has(cursor)) throw new Error('来源重复返回同一页');
      visited.add(cursor);
      let page;
      if (tiiny) page = await tiinyPage(target, cursor, fetcher, signal);
      else {
        if (cursor !== target.href) {
          const raw = await fetcher(cursor, {signal});
          if (new URL(raw.url || cursor).origin !== target.origin) throw new Error('来源分页地址超出网站范围');
          document = parseHTML(raw.text).document;
        }
        page = forumPage(document, new URL(cursor));
      }
      for (const row of page.rows) {
        const date = Date.parse(row.published_date);
        if (date < earliest || date > +now || posts.has(row.url)) continue;
        posts.set(row.url, {...row, community:true, projectChannel:true});
      }
      // A single pinned or recently discussed old post cannot close the window.
      if (tiiny && page.rows.length && page.rows.every(row => Date.parse(row.published_date) < earliest)) break;
      cursor = page.next;
    } catch (error) {
      if (signal?.aborted || !posts.size || !entry) throw error;
      entry.reason = '来源列表未能全部读取：' + error.message;
      break;
    }
  }
  return [...posts.values()];
}
