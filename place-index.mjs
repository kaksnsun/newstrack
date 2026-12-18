import {readFileSync} from 'node:fs';
const city=(id,label,en,lon,lat,aliases=[])=>({id,label,en,lon,lat,level:'city',aliases:[label,en,...aliases]});
const country=(id,label,en,lon,lat,aliases=[])=>({...city(id,label,en,lon,lat,aliases),level:'country'});
export const PLACES=[
 city('beijing','北京','Beijing',116.407,39.904,['Peking']),city('shanghai','上海','Shanghai',121.474,31.23),city('hong-kong','香港','Hong Kong',114.169,22.319),city('taipei','台北','Taipei',121.565,25.033),city('shenzhen','深圳','Shenzhen',114.058,22.543),city('tokyo','东京','Tokyo',139.692,35.69),city('seoul','首尔','Seoul',126.978,37.566),city('singapore','新加坡','Singapore',103.82,1.352),city('delhi','新德里','New Delhi',77.209,28.614,['Delhi','德里']),city('mumbai','孟买','Mumbai',72.878,19.076),city('bangkok','曼谷','Bangkok',100.502,13.756),city('jakarta','雅加达','Jakarta',106.846,-6.209),city('manila','马尼拉','Manila',120.984,14.6),city('sydney','悉尼','Sydney',151.209,-33.869),city('melbourne','墨尔本','Melbourne',144.963,-37.814),city('canberra','堪培拉','Canberra',149.13,-35.28),city('wellington','惠灵顿','Wellington',174.777,-41.287),
 city('london','伦敦','London',-.128,51.507),city('paris','巴黎','Paris',2.352,48.857),city('berlin','柏林','Berlin',13.405,52.52),city('rome','罗马','Rome',12.496,41.903),city('madrid','马德里','Madrid',-3.704,40.417),city('brussels','布鲁塞尔','Brussels',4.352,50.85),city('krakow','克拉科夫','Kraków',19.945,50.065,['Krakow']),city('warsaw','华沙','Warsaw',21.012,52.23),city('kyiv','基辅','Kyiv',30.523,50.45,['Kiev']),city('moscow','莫斯科','Moscow',37.617,55.756),city('istanbul','伊斯坦布尔','Istanbul',28.979,41.008),city('gaza','加沙','Gaza',34.467,31.5),city('jerusalem','耶路撒冷','Jerusalem',35.214,31.768),city('tehran','德黑兰','Tehran',51.389,35.689),city('baghdad','巴格达','Baghdad',44.367,33.315),city('dubai','迪拜','Dubai',55.27,25.205),city('riyadh','利雅得','Riyadh',46.675,24.714),
 city('new-york','纽约','New York',-74.006,40.713,['NYC']),city('washington','华盛顿特区','Washington, D.C.',-77.037,38.907,['Washington DC','Washington D.C.','華盛頓特區']),city('los-angeles','洛杉矶','Los Angeles',-118.244,34.052),city('san-francisco','旧金山','San Francisco',-122.419,37.775),city('boston','波士顿','Boston',-71.059,42.36),city('toronto','多伦多','Toronto',-79.383,43.653),city('ottawa','渥太华','Ottawa',-75.698,45.422),city('mexico-city','墨西哥城','Mexico City',-99.133,19.433),city('brasilia','巴西利亚','Brasília',-47.882,-15.794,['Brasilia']),city('buenos-aires','布宜诺斯艾利斯','Buenos Aires',-58.382,-34.604),city('cairo','开罗','Cairo',31.236,30.044),city('johannesburg','约翰内斯堡','Johannesburg',28.047,-26.204),city('cape-town','开普敦','Cape Town',18.424,-33.925),city('nairobi','内罗毕','Nairobi',36.822,-1.292),city('khartoum','喀土穆','Khartoum',32.56,15.501),
 {...country('washington-state','华盛顿州','Washington State',-120.74,47.4,['state of Washington','華盛頓州']),level:'region'},
 country('china','中国','China',104,35,['Chinese']),country('japan','日本','Japan',138,37,['Japanese']),country('korea','韩国','South Korea',128,36),country('india','印度','India',79,22,['Indian']),country('australia','澳大利亚','Australia',134,-25,['Australian']),country('new-zealand','新西兰','New Zealand',173,-41),country('uk','英国','United Kingdom',-2,54,['Britain','British','England','Scotland','UK']),country('france','法国','France',2,47,['French']),country('germany','德国','Germany',10,51,['German']),country('italy','意大利','Italy',12.5,42.5,['Italian']),country('poland','波兰','Poland',19,52,['Polish']),country('ukraine','乌克兰','Ukraine',32,49,['Ukrainian']),country('russia','俄罗斯','Russia',90,60,['Russian']),country('usa','美国','United States',-100,39,['USA','U.S.']),country('canada','加拿大','Canada',-106,56,['Canadian']),country('brazil','巴西','Brazil',-52,-13,['Brazilian']),country('argentina','阿根廷','Argentina',-64,-35),country('south-africa','南非','South Africa',25,-29),country('kenya','肯尼亚','Kenya',38,1),country('sudan','苏丹','Sudan',30,15),country('iran','伊朗','Iran',54,32,['Iranian']),country('iraq','伊拉克','Iraq',44,33),country('israel','以色列','Israel',35,31.5,['Israeli']),country('turkey','土耳其','Turkey',35,39,['Türkiye','Turkish']),country('yemen','也门','Yemen',48,16),country('egypt','埃及','Egypt',30,27),country('philippines','菲律宾','Philippines',122,12),country('nigeria','尼日利亚','Nigeria',8,9),country('tanzania','坦桑尼亚','Tanzania',35,-6),country('pakistan','巴基斯坦','Pakistan',69,30),country('bangladesh','孟加拉国','Bangladesh',90,24)
];
const aliases={
 'new-york':['紐約','纽约市','紐約市','New York City','Nueva York','Nova York','ニューヨーク','Brooklyn','布鲁克林','布魯克林','Manhattan','マンハッタン'],
 'san-francisco':['舊金山','三藩市'], 'los-angeles':['洛杉磯'], beijing:['Pekín','Pékin','Pechino'],
 london:['倫敦','Londres','Londra'], paris:['París'], tokyo:['東京','Tokio'], seoul:['首爾','Seúl'],
 washington:['White House','白宫','白宮'], 'hong-kong':['Hongkong'],taipei:['臺北'],shanghai:['Shanghái'],berlin:['柏林','Berlín'],rome:['羅馬','Roma'],
 china:['中國'],usa:['美國','Estados Unidos','États-Unis','EE. UU.'],uk:['英國','Reino Unido','U.K.'],
 france:['法國','Francia'],germany:['德國','Alemania','Deutschland'],italy:['義大利','Italia'],korea:['韓國'],ukraine:['烏克蘭']
};
const countryCodes={china:'CN',japan:'JP',korea:'KR',india:'IN',australia:'AU','new-zealand':'NZ',uk:'GB',france:'FR',germany:'DE',italy:'IT',poland:'PL',ukraine:'UA',russia:'RU',usa:'US',canada:'CA',brazil:'BR',argentina:'AR','south-africa':'ZA',kenya:'KE',sudan:'SD',iran:'IR',iraq:'IQ',israel:'IL',turkey:'TR',yemen:'YE',egypt:'EG',philippines:'PH',nigeria:'NG',tanzania:'TZ',pakistan:'PK',bangladesh:'BD'};

// Use a prefix index. Searching all city names with one regexp makes every
// new subscription pay for the size of the entire gazetteer.
const words=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{Script=Latin}\p{M}\d]+|[\p{Script=Cyrillic}]+/gu;
const fold=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const key=s=>(fold(s).match(words)||[]).join(' ');
const names=new Map(),byId=new Map(),legacy=new Map();
const catalog=JSON.parse(readFileSync(new URL('./geography-data/places.json',import.meta.url),'utf8'));
const countries=new Map(),cn=new Intl.DisplayNames('zh',{type:'region'});
const common=/^(?:may|march|mobile|orange|nice|reading|turkey|spring|victoria|union|san|deal|dollar|united|victory|national|white|president|green|party|summit|leaders|republic|law|central|state|commerce|peace|court|port|east|west|north|south|rio|army|china|trump|security|police|city|war|trade|future|friday|time|money|india|media|europe|africa|asia|america|university|george|david|james|michael|congress|capital|labour|general|country|liberty|young|minister|first|second|justice|hope|power|king|world|and|the|new|wood|high|red|from|said|all|his|for|this|with|her|will|are|have|has|here|area|was|after|too|day|week|ago|can|one|two|win|man|golf|club|head|major|news|report|market|long|three|international|global|meta|liang|commonwealth|dire|senate|federal|panel|climate|sports|job|newspaper|investment|council|conference|forum|facebook|bank|bill)$/i;
function addName(place,s){
 if(!s||s.length<2)return;
 const tokens=key(s).split(' ');
 if(!tokens[0]||tokens.length>12)return;
 let node=names;
 for(const token of tokens){
  if(!node.has(token))node.set(token,new Map());
  node=node.get(token);
 }
 const list=node.candidates??=[];
 if(!list.includes(place))list.push(place);
}
const overrides={miami:'迈阿密',doral:'多拉尔',florida:'佛罗里达州','palm beach':'棕榈滩'};
for(const p of PLACES){
 p.countryCode=countryCodes[p.id]||({'new-york':'US',washington:'US','washington-state':'US',gaza:'PS'})[p.id]||'';
 if(p.level==='country')countries.set(p.countryCode,p);
 byId.set(p.id,p);
 legacy.set(p.level+'|'+key(p.en),p);
 for(const s of [...p.aliases,...(aliases[p.id]||[])])addName(p,s);
}
legacy.set('city|new york city',byId.get('new-york'));
legacy.set('region|washington',byId.get('washington-state'));
for(const lang of ['zh-Hant','es','fr','de','pt','ja']){
 const labels=new Intl.DisplayNames(lang,{type:'region'});
 for(const [id,code] of Object.entries(countryCodes))addName(byId.get(id),labels.of(code));
}
const priority=([level,code])=>level==='country'?0:level==='region'&&code==='US'?1:2;
catalog.sort((a,b)=>priority(a)-priority(b));
for(const [level,code,en,zh,lon,lat,population,region] of catalog){
 if(!en||!Number.isFinite(lon)||!Number.isFinite(lat))continue;
 const k=key(en),prev=legacy.get(level+'|'+k);
 let p=(level==='country'&&countries.get(code))||
  (prev&&Math.hypot(prev.lon-lon,prev.lat-lat)<2&&prev);
 if(!p){
  const slug=k.replace(/ /g,'-')||'place';
  const id=byId.has(slug)?[slug,code,lon,lat].join('-'):slug;
  if(byId.has(id))continue;
  const label=(code==='US'&&overrides[k])||zh||(level==='country'&&/^[A-Z]{2}$/.test(code)&&cn.of(code))||en;
  p={id,en,label,lon,lat,level,aliases:[]};
  PLACES.push(p);byId.set(id,p);
 }
 if(level==='country')countries.set(code,p);
 if(level==='region'&&code==='US'){
  addName(p,'State of '+en);
  addName(p,en+' State');
 }
 Object.assign(p,{countryCode:code,population,region});
 for(const s of [en,zh,p.label])if(s&&(!/^[a-z]{1,2}$/i.test(fold(s))||level==='country'))addName(p,s);
}
for(const [id,terms] of Object.entries({usa:['US'],florida:['佛罗里达','佛羅里達州','佛羅里達','佛州'],miami:['邁阿密'],doral:['多拉爾']})){
 const p=byId.get(id);
 if(p)for(const term of terms)addName(p,term);
}
function resolve(candidates,token,after){
 const k=key(token);
 if(k==='washington'||/^(?:un|eu|nato|bbc|cnn|who|ap|afp|gop|ice|doj|unicef)$/i.test(k))return; // State, city and surname are all common.
 if(/^(us|uk|usa|uae|eu)$/.test(k)&&token!==token.toUpperCase())return;
 if(!/\p{Lu}|\p{Script=Han}|\p{Script=Katakana}/u.test(token)&&!candidates.some(p=>p.aliases.length))return;
 // Allow explicit geographical qualifiers to disambiguate e.g. Springfield, Illinois.
 if(candidates.length>1||common.test(k)||k==='springfield'||k==='georgia'){
  const qualifier=after.match(/^,\s*([\p{L} .'-]{2,45})/u)?.[1];
  if(qualifier){
   const q=key(qualifier)+' ';
   const subset=candidates.filter(p=>[p.region,countries.get(p.countryCode)?.en].some(s=>s&&q.startsWith(key(s)+' ')));
   if(subset.length===1)return subset[0];
  }
  if(k==='springfield'||k==='georgia')return;
  const original=candidates.find(p=>p.aliases.length);
  if(original)return original;
  const countriesOnly=candidates.filter(p=>p.level==='country');
  if(countriesOnly.length===1)return countriesOnly[0];
  if(common.test(k))return;
  const states=candidates.filter(p=>p.level==='region'&&p.countryCode==='US');
  if(states.length===1)return states[0];
  const biggest=candidates.filter(p=>p.level==='city').sort((a,b)=>b.population-a.population);
  if(biggest[0]?.population>=100000&&biggest[0].population>=8*(biggest[1]?.population||1))return biggest[0];
  if(candidates.length!==1)return;
 }
 return candidates[0];
}
export function* placeMatches(text){
 const tokens=Array.from(text.matchAll(words),m=>({key:fold(m[0]),start:m.index,end:m.index+m[0].length}));
 for(let i=0;i<tokens.length;i++){
  let node=names,match;
  const start=tokens[i].start;
  for(let j=i;j<tokens.length;j++){
   if(j>i){
    const gap=text.slice(tokens[j-1].end,tokens[j].start);
    const dc=tokens[i].key==='washington'&&/^,\s*$/.test(gap)&&['d','dc'].includes(tokens[j].key);
    if(!dc&&!/^[\s.\-’']*$/.test(gap))break;
   }
   node=node.get(tokens[j].key);
   if(!node)break;
   if(node.candidates)match={j,end:tokens[j].end,values:node.candidates};
  }
  if(!match)continue;
  const token=text.slice(start,match.end);
  const place=resolve(match.values,token,text.slice(match.end,match.end+48));
  if(place)yield {0:token,index:start,place};
  i=match.j;
 }
}
