// Store only article-local evidence. The map assembles consensus from the
// selected projects independently, so stories cannot corroborate across projects.
const summit=/\b(?:summits?|conferences?|forum|convention|G[ -]?(?:7|20)|group of (?:seven|twenty|20)|COP\d{2})\b|峰会|峰會|首脑会议|首腦會議/i;
const activities=/\b(?:meetings?|met|meet|talks|attend\w*|gather\w*|host\w*|convene\w*|delegates?|leaders?|conference|venue|summit)\b|峰会|峰會|会晤|會晤/i;
const unrelated=/\b(?:earthquake|floods?|hurricane|tsunami|wildfire|crash|murder|shooting)\b|地震|洪水|火灾|火災/i;
const venueClue=/\b(?:event|rooms?|resorts?|golf (?:club|course)|hotels?|conference hall|press centre|press center|venue|host(?:ed|ing)?|meeting|delegation|dinner|attendees|gathering)\b|会场|會場|举办|舉辦|会址|會址/i;
export const supportsMeeting=text=>summit.test(text)||venueClue.test(text);
const historical=/\b(?:last year|previous summit|next year|years ago|former venue|skipped the gathering|boycotted|a day after the)\b|去年|往届|上届/i;
const subject=/\b(?:wars?|fighting|attacks?|conflicts?|crisis|violence|invasion|peace|ceasefire|strike[s]?|tensions|sanctions|earthquake|dispute|problems|situation|developments|tariffs|elections?|aid)\s+(?:(?:on|against|for|in|across|over|to|of)\s+)?(?:the\s+)?$|\b(?:about|discuss(?:ing|ed)?|over|concerning|from|against|regarding|focus(?:ed)? on|president of|minister of)\s+$/i;
const agenda=/^\s*(?:['’]s\s+)?(?:(?:war|conflict|crisis|invasion|trade|sanctions|agenda|issue|deal|president|minister|leaders?|delegation|summit bid)\b|战争|戰爭|议题|議題)/i;
const named=/\b(?:G[ -]?(?:20|7)|group of (?:twenty|20|seven)|COP[ -]?\d{2}|(?:BRICS|APEC|ASEAN|NATO|ECOWAS|GCC|African Union|European Council|Arab League|World Economic Forum)(?=.{0,25}\b(?:summit|meeting|forum)\b))\b|二十国集团|二十國集團|七国集团/gi;
function keys(s){
 return [...new Set([...s.matchAll(named)].map(m=>m[0].toLowerCase().replace(/group of (?:twenty|20)|二十[国國]集[团團]/,'g20').replace(/group of seven|七国集团/,'g7').replace(/[ -]/g,'')))];
}
export function eventContext(doc,entries){
 const title=doc.title||'',lead=entries.slice(1,4).map(x=>x.text).join(' ');
 const headline=summit.test(title);
 if(unrelated.test(title)&&(!headline||title.search(unrelated)<title.search(summit)))return null;
 if(!headline&&/\b(?:law|policy(?: change)?|ban|rules|regulations?) (?:in|across|for)\b|政策|立法/i.test(title))return null;
 const explicit=keys(title);
 const mainLead=lead.replace(/\b(?:press|news) conferences?\b/gi,'');
 const inLead=summit.test(mainLead)&&activities.test(mainLead);
 if(!headline&&!inLead&&!explicit.length)return null;
 const ids=explicit.length?explicit:keys(lead);
 // A presidency or group membership alone does not identify a meeting.
 if(!activities.test(title+' '+lead)&&!/\b(?:at|during) (?:the )?G[ -]?(?:20|7)\b/i.test(title)&&!explicit.length)return null;
 if(/\b(?:debrief|ahead of|after|before)\b/i.test(title)&&/\bin [A-Z][a-z]+/.test(title)&&!/\bsummit in\b/i.test(title))return null;
 const year=title.match(/\b20\d\d\b/)?.[0]||(doc.publishedAt||doc.collectedAt||'').slice(0,4);
 const sub=title.match(/\b(finance|foreign|trade|environment|health|defen[cs]e) ministers?\b/i)?.[1]?.toLowerCase()||'main';
 const key=ids.length===1&&year&&!historical.test(title)?[ids[0],year,sub].join(':'):'';
 return {key,headline,year,name:ids.length===1?ids[0]:''};
}

export function venueStrength(text,m,context){
 const before=text.slice(0,m.index),after=text.slice(m.index+m[0].length);
 if(subject.test(before)||agenda.test(after)||historical.test(text))return -1;
 const otherYear=text.match(/\b(20\d\d)\s+(?:[A-Z]{2,6}\s+)?(?:G[ -]?(?:20|7)|summit|conference|forum)\b/i)?.[1];
 if(otherYear&&context.year&&otherYear!==context.year)return -1;
 if(context.name&&keys(text).some(name=>name!==context.name))return -1;
 if(context.name&&/^(?:meanwhile|elsewhere|in the meantime)\b|,\s*meanwhile,/i.test(text)&&!summit.test(text))return -1;
 if(/^(?:['’]s (?:late |early )?(?:preparations?|support|opposition|decision|warm welcome)|\s+city of )/i.test(after))return -1;
 const near=before.slice(-95),tail=after.slice(0,85);
 const locative=/(?:\b(?:in|at|near|outside|hosted by|held in|converge on|travel(?:led|ed)? to|arrive in)\s+(?:the )?(?:(?:\w+ )?city of |(?:south|north|east|west|southern|northern) |his |her |their )?|在|於|于)$/.test(near.toLowerCase());
 const site=/^(?:[- ]area)?\s*(?:golf (?:club|course|resort)|resort|convention cent(?:er|re)|club|airport|hotel|venue)\b/i.test(after);
 const host=/^\s*(?:(?:will |is |to |plays? )?(?:host(?:s|ing|ed)?|welcomes?)\b.{0,54}(?:summit|G[ -]?(?:7|20)|leaders|conference)|(?:G[ -]?(?:20|7)|summit|conference)\b|(?:举办|舉辦|举行|舉行|召开|召開)?(?:峰会|峰會))/i.test(after);
 if(host||/\b(?:summit|conference|forum|G[ -]?(?:20|7)|meeting|talks)\s+(?:(?:is|was|will be) )?(?:(?:held|hosted|taking place|opens?|ends?|begins?|kicks off) )?(?:in|at|near)\s+(?:(?:the|his|her) )?$/i.test(near))return 5;
 if(/\bat (?:the )?(?:[\p{Lu}][\p{L}'’-]+\s+){1,3}$/u.test(near)&&summit.test(text)&&site)return 4;
 if((locative||site)&&(summit.test(near)||summit.test(tail)||activities.test(near)||activities.test(tail)))return 4;
 if(locative||site)return 2;
 return 0;
}

export function preferredVenue(rows,context,places){
 const options=[];
 for(const row of rows){
  if(row.coordinated)continue;
  for(const hit of row.hits){
   if(!(hit.strength>0))continue;
   const p=places.get(hit.id);
   // A separate action in another city isn't the main summit venue.
   const title=row.id==='title';
   if(hit.strength<4&&!(context.headline&&title))continue;
   const score=hit.strength+(p.level==='city'?3:p.level==='region'?1:0)+(title?1:0);
   options.push({row,hit,score});
  }
 }
 options.sort((a,b)=>b.score-a.score||Number(a.row.id==='title')-Number(b.row.id==='title'));
 if(!options.length)return;
 const top=options[0];
 if(options.some(o=>o.hit.id!==top.hit.id&&o.score===top.score))return;
 return top;
}

function publisher(d){
 try{return new URL(d.url).hostname.replace(/^www\./,'');}catch{return d.sourceName;}
}
export function rememberVenues(articles){
 const known=new Map();
 function scopes(a){
  const key=a.geo.event?.key;
  if(!key)return [];
  return a.projects.map(id=>id+'|'+key);
 }
 for(const a of articles){
  if(a.geo.locations.length!==1||!a.geo.event?.confirmed)continue;
  for(const scope of scopes(a)){
   if(!known.has(scope))known.set(scope,[]);
   known.get(scope).push(a);
  }
 }
 return a=>{
  const event=a.geo.event;
  if(!event?.key||!event.hints?.length||a.geo.locations.length||a.geo.status!=='pending')return;
  const results=new Map();
  for(const scope of scopes(a)){
   const voters=new Map();
   for(const b of known.get(scope)||[]){
    if(Math.abs(Date.parse(a.day)-Date.parse(b.day))>4*86400000)continue;
    const id=b.geo.locations[0].placeId,source=publisher(b.source);
    if(!source||!event.hints.some(x=>x.placeId===id))continue;
    if(!voters.has(id))voters.set(id,new Set());
    voters.get(id).add(source);
   }
   for(const [id,sources] of voters)if(sources.size>=2)results.set(id,event.hints.find(x=>x.placeId===id));
  }
  // Never propagate a coordinate with no supporting text in this article.
  if(results.size===1)return results.values().next().value;
 };
}
