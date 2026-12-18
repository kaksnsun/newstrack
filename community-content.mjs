import { parseHTML } from 'linkedom';

const forumType = /^(?:https?:\/\/schema\.org\/)?DiscussionForumPosting$/i;
const placeholder = /^(?:media unavailable|image unavailable|视频不可用|图片不可用)$/i;
const clean = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
export const replies = '[itemprop~="comment"],[itemtype$="/Comment"],.comments,.comment,.replies,.reply,[data-comment]';
const metadata = '[itemprop~="author"],[itemprop~="datePublished"],[itemprop~="dateModified"],[itemprop~="keywords"],.post-meta,.post-actions,.post-tags';

export function structuredPost(document, target) {
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    let data;
    try { data = JSON.parse(script.textContent); } catch { continue; }
    // Read only the main posting, never descend into comments or related items.
    const nodes = [data].flat().flatMap(node => node?.['@graph'] || node);
    for (const node of nodes.flatMap(node => [node, node?.mainEntity])) {
      if (![node?.['@type']].flat().some(type => forumType.test(type))) continue;
      const link = node.url || node.mainEntityOfPage?.['@id'] || node.mainEntityOfPage;
      if (typeof link === 'string') {
        let page;
        try { page = new URL(link, target); } catch { continue; }
        if (page.hostname.replace(/^www\./, '') !== target.hostname.replace(/^www\./, '') ||
            page.pathname.replace(/\/$/, '') !== target.pathname.replace(/\/$/, '')) continue;
      }
      return node;
    }
  }
}

function bodyBlocks(body, post) {
  if (!body) {
    const value = post?.articleBody || post?.text;
    if (typeof value !== 'string') return [];
    if (!/<[a-z][\w-]*(?:\s[^>]*)?\/?>/i.test(value)) {
      return value.split(/\n+/).map(clean).filter(Boolean);
    }
    body = parseHTML('<html><body>' + value + '</body></html>').document.body;
  } else body = body.cloneNode(true);
  body.querySelectorAll(`${replies},${metadata},script,style,template,noscript,iframe,svg,button,form,nav,aside,header,footer,[hidden],[aria-hidden="true"]`).forEach(el => el.remove());
  body.querySelectorAll('p,div,section,h1,h2,h3,h4,h5,h6,li,br,blockquote,pre').forEach(el => el.append('\n\n'));
  return body.textContent.split(/\n\s*\n/).map(clean).filter(Boolean);
}

export function communityContent(raw, url, listedPublishedAt = '') {
  const target = new URL(url);
  const tiiny = /^(?:www\.)?tiinyverse\.com$/i.test(target.hostname) && /^\/posts\/[^/]+\/?$/.test(target.pathname);
  if (!tiiny && !/DiscussionForumPosting/i.test(raw.text)) return null;

  const {document} = parseHTML(raw.text || '');
  const post = structuredPost(document, target);
  const scope = [...document.querySelectorAll('[itemtype$="/DiscussionForumPosting"]')].find(el => !el.closest(replies));
  if (!tiiny && !post && !scope) return null;

  // Never use page-wide Readability here. A short post can be dwarfed by its replies.
  scope?.querySelectorAll(replies).forEach(el => el.remove());
  const main = tiiny && [...document.querySelectorAll('article .post-detail-body')].find(el => !el.closest(replies));
  const body = main ||
    scope?.querySelector('[itemprop~="articleBody"],[itemprop~="text"]');
  const blocks = bodyBlocks(body, post).filter(text => !placeholder.test(text));
  if (!blocks.length) throw new Error('未能读取原文正文');

  const heading = (main && main.closest('article').querySelector('h1')) || scope?.querySelector('[itemprop~="headline"],h1');
  const title = [heading?.textContent,post?.headline,post?.name].map(clean).find(text => text && !placeholder.test(text)) ||
    blocks[0].slice(0, 100);
  const date = scope?.querySelector('[itemprop~="datePublished"]');
  const timestamp = [post?.datePublished, date?.getAttribute('datetime'), date?.getAttribute('content'),
    date?.textContent, document.querySelector('meta[property="article:published_time"]')?.getAttribute('content'),
    listedPublishedAt].map(value => Date.parse(clean(value))).find(Number.isFinite);
  if (timestamp === undefined) throw new Error('无法确认原文发布时间');
  const publishedAt = new Date(timestamp).toISOString();
  const content = {url, title, blocks, publishedAt};
  // Thumbnail discovery may inspect web archives as HTML. Keep code examples inert.
  const archive = JSON.stringify(content).replaceAll('<', '\\u003c');
  return {...content, raw:Buffer.from(archive), kind:'web', extension:'json', publisher:target.hostname, community:true};
}
