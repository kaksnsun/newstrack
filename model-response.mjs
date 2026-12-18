function blockText(value){
 if(typeof value==='string')return value;
 if(!Array.isArray(value))return '';
 return value.map(part=>{
  if(typeof part==='string')return part;
  if(!part||!['text','output_text',undefined].includes(part.type))return '';
  return typeof part.text==='string'?part.text:typeof part.text?.value==='string'?part.text.value:'';
 }).join('');
}

export function parseModelResponse(data){
 const choice=data?.choices?.[0],message=choice?.message||{};
 const raw=blockText(message.content)||blockText(choice?.text);
 const tagged=/<\/?think\b/i.test(raw);
 let text=raw.replace(/<think\b[^>]*>[\s\S]*?<\/think\s*>/gi,'');
 // Some Qwen templates supply the opening think tag themselves.
 const end=text.toLowerCase().lastIndexOf('</think>');if(end>=0)text=text.slice(end+8);
 text=text.replace(/<think\b[^>]*>[\s\S]*$/gi,'').trim();
 return {text,reasoning:tagged||!!blockText(message.reasoning_content)||!!blockText(message.reasoning),finishReason:choice?.finish_reason,refusal:typeof message.refusal==='string'?message.refusal:'',toolCalls:!!message.tool_calls?.length,hasChoice:!!choice};
}

export function decodeModelBody(raw){
 try{return JSON.parse(raw);}catch{}
 // Tolerate servers that stream even when stream:false was requested.
 if(/^\s*data:/m.test(raw)){
  let content='',reasoning='',finish=null,done=false;const errors=[];
  for(const line of raw.split(/\r?\n/)){
   if(!line.startsWith('data:'))continue;
   const value=line.slice(5).trim();if(value==='[DONE]'){done=true;continue;}if(!value)continue;
   let event;try{event=JSON.parse(value);}catch{throw new Error('模型流式响应格式损坏，请重试或检查模型服务');}
   if(event.error)errors.push(event.error);
   const c=event.choices?.[0];if(!c)continue;
   content+=blockText(c.delta?.content??c.message?.content);
   reasoning+=blockText(c.delta?.reasoning_content??c.delta?.reasoning??c.message?.reasoning_content);
   if(c.finish_reason)finish=c.finish_reason;
  }
  if(errors.length)return {error:errors[0]};
  if(!done&&!finish)throw new Error('模型连接提前结束，未收到完整回答，请重试');
  return {choices:[{message:{content,reasoning_content:reasoning},finish_reason:finish}]};
 }
 throw new Error('模型接口未返回 JSON 或完整对话数据，请检查 API 根地址是否正确');
}

export function qwenCanDisableThinking(model){return /qwen3(?:[.\-_]|$)/i.test(model)&&!/thinking|qwq|instruct-?2507/i.test(model);}
export function directAnswerMessages(messages,qwen=false){
 const copy=messages.map(m=>({...m}));const tail=copy.findLast(m=>m.role==='user');
 const instruction='请直接输出本次任务的最终答案，不要输出思考过程；保留要求的格式与引用。'+(qwen?'\n/no_think':'');
 if(tail&&typeof tail.content==='string')tail.content+='\n\n'+instruction;else copy.push({role:'user',content:instruction});return copy;
}
