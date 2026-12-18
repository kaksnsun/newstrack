export const matchPriority={title:3,body:2,related:1};

// Use the same boundaries when finding paragraphs and marking visible text.
// Chinese counters, currency signs and punctuation can touch a number.
export function inboxPattern(term,whole=false){
 const literal=term.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&').replace(/\s+/gu,'\\s+');
 const number=/^\d+(?:[.,]\d+)*$/.test(term);
 if(!whole&&!number)return literal;
 const left=/^[a-z0-9]/i.test(term)?'(?<![a-z0-9])':'';
 const right=/[a-z0-9]$/i.test(term)?'(?![a-z0-9])':'';
 // Exclude parts of a decimal or a thousands group, including in phrases.
 return left+(/^\d/.test(term)?'(?<!\\d[.,])':'')+literal+(/\d$/.test(term)?'(?![.,]\\d)':'')+right;
}
