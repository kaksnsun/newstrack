import {hash} from './core.mjs';

// Share limits across projects. Never hold a network slot during model inference.
export class ArticleReader {
  active=0;
  hosts=new Map();
  waiting=[];
  failures=new Map();
  constructor(now=Date.now){this.now=now;}
  drain(){
    while(this.active<6){
      const i=this.waiting.findIndex(w=>(this.hosts.get(w.host)||0)<2);
      if(i<0)return;
      const [{host,start}]=this.waiting.splice(i,1);
      this.active++;
      this.hosts.set(host,(this.hosts.get(host)||0)+1);
      start();
    }
  }
  async read(candidate,load,signal){
    const host=new URL(candidate.url).hostname;
    const key=hash(JSON.stringify([candidate.url,candidate.title,candidate.published_date,candidate.publishedDate,candidate.entry]));
    const cached=this.failures.get(key);
    if(cached?.until>this.now())throw new Error(cached.message+'（近期读取失败，稍后重试）');
    this.failures.delete(key);
    await new Promise(resolve=>{this.waiting.push({host,start:resolve});this.drain();});
    try{
      signal.throwIfAborted();
      return await load();
    }catch(error){
      // Never cache model errors, cancellation, policy checks, or transient connectivity failures.
      if(!signal.aborted&&/HTTP (403|404|405|410)\b|未能读取原文正文|原文需要登录或订阅/.test(error.message)){
        this.failures.set(key,{until:this.now()+300000,message:error.message.slice(0,240)});
        if(this.failures.size>2000)this.failures.delete(this.failures.keys().next().value);
      }
      throw error;
    }finally{
      this.active--;
      const left=this.hosts.get(host)-1;
      if(left)this.hosts.set(host,left);else this.hosts.delete(host);
      this.drain();
    }
  }
}

// Measure wall time on the ordered consumer, never sum overlapping requests.
export function collectionPace(batch,stats,windowMs){
  const kind=c=>c.entry?'rss':'web';
  const left={rss:0,web:0};
  for(const c of batch)left[kind(c)]++;
  return {
    record(candidate,ms){
      const key=kind(candidate);
      left[key]--;
      const sample=stats[key]??={ms:0,count:0};
      sample.ms+=ms;sample.count++;
    },
    estimate(){
      let work=0;
      for(const key of ['rss','web']){
        if(!left[key])continue;
        const sample=stats[key];
        if(!sample||sample.count<Math.min(8,left[key]+sample.count)||sample.ms<1000)return null;
        work+=left[key]*sample.ms/sample.count;
      }
      // The scheduler waits at least 15 seconds between screening slices.
      return work+(windowMs>0?Math.max(0,Math.ceil(work/windowMs)-1)*15000:0);
    }
  };
}
