import {sourceLabel} from './i18n.js';
export const escapeHTML=(s='')=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const e=escapeHTML;
function format(s){return e(s).replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>').replace(/`([^`]+)`/g,'<code>$1</code>');}
export function inlineWithCitations(text,citations=[],visible=true,numbered=false){
  text=text.replaceAll('[引用不可用]', '[Citation unavailable]');
  const known=new Map(citations.map(c=>[Number(c.number),c]));let out='',offset=0;
  for(const m of text.matchAll(/\[(\d+)\]/g)){
    const before=text.slice(offset,m.index),c=known.get(Number(m[1]));
    if(!c){out+=format(before)+(visible?e(m[0]):'');offset=m.index+m[0].length;continue;}
    if(!visible){out+=format(before);offset=m.index+m[0].length;continue;}
    const parts=numbered?['',before,'']:before.match(/^([\s\S]*?)([^。！？\n]*[。！？]?\s*)$/)||['','',before];
    out+=format(parts[1])+`<a class="evidence-mark" ${numbered?'data-numbered="true"':''} href="/#doc=${encodeURIComponent(c.docId)}&p=${encodeURIComponent(c.paragraphId)}" data-open="${e(c.docId)}" data-paragraph="${e(c.paragraphId)}" aria-label="${e(parts[2].trim()||'Citation '+m[1])} · View citation ${m[1]}"><span>${parts[2].trim()?format(parts[2]):'['+m[1]+']'}</span><span class="evidence-popover" role="tooltip"><span class="caption-3" data-ui><span data-content>${e(sourceLabel(c.sourceName,c.url)||'Source material')}</span> · <span data-ui>Citation ${m[1]}</span></span><strong data-content>${e(c.title)}</strong><span class="quote-text">${e((c.text||'').slice(0,400))}${c.text?.length>400?'…':''}</span><span class="caption-5" data-ui>${c.page?'Page '+e(c.page)+' · ':''}Paragraph ${e(c.paragraphId)} · Open source passage ↗</span></span></a>`;
    offset=m.index+m[0].length;
  }
  return out+format(text.slice(offset));
}
export function markdown(text='',citations=[],visible=true,{briefing=false,chat=false,numbered=chat||briefing}={}){
  const inline=s=>inlineWithCitations(s,citations,visible,numbered);
  if(briefing||chat){
    const blocks=[];
    let lines=[],type='';
    const flush=()=>{
      if(!lines.length)return;
      if(type==='ol'||type==='ul'){
        const start=type==='ol'?Number.parseInt(lines[0],10):1;
        const items=lines.map(line=>`<li>${inline(line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/,''))}</li>`).join('');
        blocks.push(`<${type}${type==='ol'&&start!==1?' start="'+start+'"':''}>${items}</${type}>`);
      }else blocks.push(markdown(lines.join('\n'),citations,visible,{numbered}));
      lines=[];
    };
    for(const original of String(text).split(/\r?\n/)){
      let line=original;
      let heading=line.match(/^ {0,3}(#{1,6})[ \t]+(.+)$/);
      if(chat&&!heading){
        const bold=line.match(/^\s*(?:\d+[.)]\s*)?\*\*(.+?)\*\*\s*$/);
        if(bold)heading=[line,'##',bold[1]];
        // A timeline item can contain both its date and its first fact on one line.
        const dated=line.match(/^\s*(?:[-*+]\s+|\d+[.)]\s+)?(?:\*\*)?(\d{4}(?:年\d{1,2}月\d{1,2}日|[-/]\d{1,2}[-/]\d{1,2})|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},\s+\d{4})((?:[（(][^()（）]{1,16}[)）])?)(?:\*\*)?\s*(?:[:：–—]\s*|$)(.*)$/i);
        if(dated){
          flush();
          blocks.push(`<h4 class="brief-heading chat-date">${inline(dated[1]+dated[2])}</h4>`);
          line=dated[3];heading=null;
          if(!line)continue;
        }
      }
      if(!line.trim()||heading){
        flush();
        if(heading){
          const level=heading[1].length,tag='h'+Math.min(6,level+1);
          blocks.push(`<${tag} class="brief-heading" data-level="${level}">${inline(heading[2].replace(/[ \t]+#+[ \t]*$/,''))}</${tag}>`);
        }
        continue;
      }
      const next=/^\s*\d+[.)]\s+/.test(line)?'ol':/^\s*[-*+]\s+/.test(line)?'ul':'text';
      if(next!==type)flush();
      type=next;lines.push(line);
    }
    flush();return blocks.join('');
  }
  return String(text).split(/\n\s*\n/).map(block=>{
    if(/^#{1,6}\s/.test(block))return `<h3 class="heading-6">${inline(block.replace(/^#{1,6}\s/,''))}</h3>`;
    if(block.split('\n').every(line=>/^\s*([-*]|\d+[.)])\s/.test(line)))return `<ul>${block.split('\n').map(line=>`<li>${inline(line.replace(/^\s*([-*]|\d+[.)])\s/,''))}</li>`).join('')}</ul>`;
    if(block.includes('\n|')&&/^\|/.test(block)){const rows=block.split('\n').filter(line=>!/^\|[\s:|\-]+\|$/.test(line));return `<div class="table-scroll"><table>${rows.map((r,i)=>`<tr>${r.replace(/^\||\|$/g,'').split('|').map(c=>`<${i?'td':'th'}>${inline(c.trim())}</${i?'td':'th'}>`).join('')}</tr>`).join('')}</table></div>`;}
    return `<p>${inline(block).replace(/\n/g,'<br>')}</p>`;
  }).join('');
}
