// The scheduler and its form preview use the same wall clock, including DST changes.
export function nextBriefingAt({frequency,time,timeZone}, now=new Date()){
  if(!['daily','weekdays'].includes(frequency)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw new Error('Choose a valid generation time.');
  const format=new Intl.DateTimeFormat('en-GB',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const partsAt=instant=>Object.fromEntries(format.formatToParts(instant).map(p=>[p.type,p.value]));
  const localDay=p=>p.year+p.month+p.day;
  const current=partsAt(now),alreadyDue=current.hour+':'+current.minute>=time;
  const start=Math.floor(+now/60000)*60000+60000;
  for(let instant=start;instant<start+5*86400000;instant+=60000){
    const parts=partsAt(instant);
    if(alreadyDue&&localDay(parts)===localDay(current))continue;
    if(frequency==='weekdays'&&['Sat','Sun'].includes(parts.weekday))continue;
    if(parts.hour+':'+parts.minute===time)return new Date(instant).toISOString();
  }
  throw new Error('Could not determine the next generation time.');
}


export function defaultTaskTemplate(recurring) {
  return recurring ? 'default' : 'summary';
}

// Older editions stored the template's optional filter in projectIds.
// Their actual task scope was always the single projectId (or all projects).
export function briefingProjectIds(record) {
  if(!record)return [];
  const oldEdition=('text' in record||'documentCount' in record)&&!('templateProjectIds' in record);
  if(!oldEdition&&Array.isArray(record.projectIds))return record.projectIds;
  return record.projectId?[record.projectId]:[];
}
