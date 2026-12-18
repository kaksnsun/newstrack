// Planner hints identify candidates for a second look. They are never evidence.
const types=['people','places','events','organizations','products','policies','actions','features'];
const normalize=value=>String(value??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const contains=(text,term)=>term&&(' '+text+' ').includes(' '+term+' ');
const vague=new Set('the a an and for on of at or to from news new world latest today report reports update updates live only market industry global government group company international local police public people city united states us uk not this with after before over about year years have what where which'.split(' '));
const meaningful=w=>w.length>=2&&!vague.has(w)&&!/^\d+$/.test(w);
const specific=value=>value.split(' ').some(meaningful);
export function cleanClues(value){
 const result={};
 for(const type of types){
  if(!Array.isArray(value?.[type]))continue;
  const phrases=value[type].filter(x=>typeof x==='string'&&x.length<=70).map(normalize).filter(specific);
  if(phrases.length)result[type]=[...new Set(phrases)].slice(0,12);
 }
 return result;
}

// Equivalent words must count as one clue, not several independent signals.
const families=[
 'attack attacks attacked assault assaulted beating beaten killed killing death murder murders murdered fatal stabbing',
 'merger mergers merge merging acquisition acquisitions acquire acquires acquiring buyout takeover',
 'lawsuit lawsuits sued sues suing litigation',
 'regulate regulates regulation regulations regulatory',
 'protest protests protesters demonstration demonstrations',
 'elections election', 'wildfire wildfires', 'subway metro'
].map(s=>s.split(' '));
const concept=new Map(families.flatMap(words=>words.map(w=>[w,words[0]])));
const concepts=s=>new Set(s.split(' ').filter(meaningful).map(w=>concept.get(w)||w));
const genericEvent=/^(?:summit|conference|meeting|election|festival|trial|war|attack|murder|subway|concert|merger|acquisition|lawsuit|wildfire|earthquake|protest|law|act|policy|regulation|tax|tariff|trade|ai|technology|energy)$/;
const distinctive=x=>specific(x)&&!genericEvent.test(x)&&(x.includes(' ')||/\d/.test(x)||x.length>=4);
function variants(name){
 const parts=name.split(' ');
 if(parts.length<2)return [];
 if(parts.length>5)return [name];
 const first=parts[0],last=parts.at(-1),middle=parts.slice(1,-1);
 const result=[name,first+' '+last];
 if(middle.length>=2){
  for(const m of [middle.join(''),middle.join(' ')])result.push(m+' '+last,last+' '+m,last+' '+first+' '+m);
 }
 return result;
}
const properName=/^[A-Z][a-z'-]+(?: [A-Z][a-z'-]+){1,4}$/;
const isName=line=>properName.test(line)&&!/(summit|festival|policy|minister|court|market|bank|company|united|technology|election|regulation|trade|energy|merger|acquisition|law|act|murder|attack|subway|city|conference|government)/i.test(line);

// Apply a narrow veto only for a named meeting. People, travel queries and
// multi-topic requests can legitimately be about the traveller's other work.
const meeting=/\b(?:summit|forum|conference|convention|congress|expo)\b/;
const itinerary=/,\s*(?:(?:who\s+(?:is|was|will be|has been|had been)|while)\s+)?(?:in\s+[^,.;!?]{1,64}?\s+(?:for|to attend|to participate in)|attending|travell?ing to|en route to|visiting)\s+[^,.;!?]{1,100},/gi;
const eventAction=/\b(?:negotiat\w*|bilateral|communique|declaration|delegat\w*|sidelines|agenda|boycott\w*|cancel\w*|postpon\w*|joint statement|press conference|trade (?:deal|agreement))\b/i;
const meetingName=text=>normalize(text).replace(/\b([a-z]) (\d{1,4})\b/g,'$1$2');
function meetingContext(focus,hints,clues){
 const topic=meetingName(focus);
 const none={matches:()=>false,backgroundOnly:()=>false};
 if(!topic||hints.person||/\n/.test(focus)||topic.split(' ').length>7||
    /\b(?:visit\w*|attend\w*|travel\w*|trip|itinerary|whereabouts|and|or)\b|行程|访|出席|参会|期间|提及|提到/.test(topic))return none;
 const events=(clues.events||[]).filter(x=>meeting.test(x));
 if(!meeting.test(topic)&&!events.length)return none;
 const names=[...new Set([topic,...events,...(hints.aliases||[])].map(meetingName)
  .map(x=>x.replace(/\b(?:19|20)\d{2}\b/g,'').trim()).filter(distinctive))];
 if(!names.length)return none;
 const matches=text=>names.some(name=>contains(text,name));
 const mentions=text=>matches(text)||meeting.test(text);
 function backgroundOnly(item,paragraphs){
  if(mentions(meetingName(item.title)))return false;
  let removed=false;
  // Search all available blocks, including those outside the model's shortlist.
  for(const block of item.blocks?.length?item.blocks:paragraphs){
   const text=typeof block==='string'?block:block.text;
   if(!mentions(meetingName(text)))continue;
   const main=text.replace(itinerary,clause=>{
    if(eventAction.test(clause)||!matches(meetingName(clause)))return clause;
    removed=true;
    return ' ';
   });
   if(mentions(meetingName(main))||eventAction.test(main))return false;
  }
  return removed;
 }
 return {matches,backgroundOnly};
}

export function reviewClues(s,plan){
 const focus=s.spec?.keywords?.trim()||s.prompt||'';
 const hints=plan.headline||{},clues=cleanClues(hints.clues);
 const event=meetingContext(focus,hints,clues);
 const lines=focus.split(/\n+/).map(x=>x.trim()).filter(Boolean);
 const first=lines[0]||'',literal=normalize(first);
 const people=[...(clues.people||[])];
 // Older plans marked a person with additional lines of context as person=false.
 const named=hints.person||(!hints.clues&&isName(first)&&lines.length>1&&hints.anchors?.includes(literal));
 if(named)people.push(literal);
 const names=[...new Set(people.flatMap(variants))];
 const places=clues.places||[],organizations=clues.organizations||[];
 const strong=['events','products','policies'].flatMap(type=>(clues[type]||[]).filter(distinctive).map(term=>({term,type})));
 if(!hints.clues&&!names.length&&distinctive(literal)&&/\b(summit|forum|festival|election|conference|olympics|expo|convention)\b/.test(literal))strong.push({term:literal,type:'events'});
 const pairs=[...(hints.anchors||[]),...(clues.features||[]),...lines.slice(1)].map(x=>[...concepts(normalize(x))]).filter(words=>words.length===2);
 const actions=concepts((clues.actions||[]).join(' '));
 const context=concepts([...lines.slice(named?1:0),...(hints.anchors||[]),...(clues.features||[]),...(clues.actions||[])].map(normalize).join(' '));
 for(const phrase of [...names,...places,...organizations])for(const term of concepts(phrase))context.delete(term);
 // A place or a business must have independent support. Generic geography and
 // lone descriptors do not trigger downloads, even if repeated in the teaser.
 const contextual=text=>{
  const tokens=concepts(text),hits=[...tokens].filter(w=>context.has(w));
  const company=organizations.some(o=>contains(text,o));
  const action=[...tokens].some(w=>actions.has(w));
  if(company&&action)return 'actions';
  if(company&&hits.length)return 'organizations';
  if(places.some(p=>contains(text,p))&&(action||hits.some(w=>w!=='subway')))return 'places';
  if(hits.length>=3)return 'features';
  if(hits.length===2){
   if(!names.length)return 'features';
   // Two scattered generic words (e.g. nationality and an unrelated death)
   // are weaker than a stated event phrase or two independent event facets.
   if(hits.some(w=>concept.has(w))&&(
    pairs.some(pair=>pair.every(w=>hits.includes(w)))||hits.every(w=>concept.has(w))
   ))return 'features';
  }
 };
 const identity=text=>names.some(n=>contains(text,n))?'people':strong.find(x=>contains(text,x.term))?.type;
 const trigger=(title,snippet,url)=>{
  const text=normalize(title+' '+snippet);
  const hit=identity(text)||contextual(text);
  if(hit)return hit;
  // A publisher slug is only a retrieval hint. Never inspect query parameters.
  if(url){
   try{return identity(normalize(decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).at(-1)||'')));}
   catch{return;}
  }
 };
 function passages(blocks){
  // Same paragraph identifiers and chunk boundaries as Desk.addDocument.
  const chunks=[];
  for(const block of blocks){
   const text=(typeof block==='string'?block:block.text).trim();
   for(let i=0;i<text.length;i+=1800)chunks.push(text.slice(i,i+1800));
  }
  const ranked=chunks.map((text,i)=>{
   const clean=normalize(text);
   // For a named meeting prefer a substantive paragraph to a section heading
   // or a generic reference to a different meeting in the same roundup.
   const eventScore=event.matches(clean)?(text.length>=80?4:1):0;
   const score=eventScore+(identity(clean)?10:0)+(contextual(clean)?5:0)+[...concepts(clean)].filter(w=>context.has(w)).length;
   return {id:'p'+(i+1),text,score,i};
  }).filter(p=>p.text.length>=25).sort((a,b)=>b.score-a.score||a.i-b.i);
  // Let the model see the lead as well as evidence buried in a news roundup.
  const lead=ranked.find(p=>p.i<2);
  const best=ranked.slice(0,4);
  if(lead&&!best.includes(lead))best.push(lead);
  return best.sort((a,b)=>a.i-b.i).map(({id,text})=>({id,text}));
 }
 return {trigger,passages,backgroundOnly:event.backgroundOnly};
}
