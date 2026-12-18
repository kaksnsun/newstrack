// Count the same rows as the inbox. A downloaded article belongs to its feed
// row, and a story matched by two selected projects only counts once.
export function cleanupStories(documents,projectIds){
  const selected=new Set(projectIds);
  const exclusive=[],shared=[];
  for(const story of documents){
    if(story.deletedAt||story.readerOnly||story.supersededBy||!story.smartMatches)continue;
    const matches=Object.keys(story.smartMatches);
    if(!matches.some(id=>selected.has(id)))continue;
    (matches.every(id=>selected.has(id))?exclusive:shared).push(story);
  }
  return {exclusive,shared};
}
