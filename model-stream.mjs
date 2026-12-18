import {parseModelResponse} from './model-response.mjs';

// Read progressively while retaining the original response for final protocol validation.
// The callback receives answer text only, never reasoning_content or tool arguments.
export async function readModelStream(response,onText){
 if(!response.body)return response.text();
 const reader=response.body.getReader(),decoder=new TextDecoder();let raw='',pending='',answer='',reasoning='',last='',dataLines=[];
 function event(){
  if(!dataLines.length)return;const value=dataLines.join('\n');dataLines=[];
  if(!value.trim()||value.trim()==='[DONE]')return;
  let data;try{data=JSON.parse(value);}catch{throw new Error('模型流式响应格式损坏，请重试或检查模型服务');}
  const choice=data.choices?.[0];if(!choice)return;
  const delta=choice.delta||{};
  function text(value){if(typeof value==='string')return value;if(!Array.isArray(value))return '';return value.filter(p=>['text','output_text',undefined].includes(p?.type)).map(p=>typeof p?.text==='string'?p.text:p?.text?.value||'').join('');}
  if(choice.message)answer=text(choice.message.content);else answer+=text(delta.content??choice.text);
  reasoning+=text(delta.reasoning_content??delta.reasoning);
  // Hold incomplete opening tags until they can be classified.
  if(/^\s*<(?:t(?:h(?:i(?:n(?:k)?)?)?)?)?$/i.test(answer))return;
  const parsed=parseModelResponse({choices:[{message:{content:answer,reasoning_content:reasoning}}]});
  if(parsed.text!==last){last=parsed.text;onText(last);}
 }
 function lines(flush=false){let end;while((end=pending.indexOf('\n'))>=0){const line=pending.slice(0,end).replace(/\r$/,'');pending=pending.slice(end+1);if(!line)event();else if(line.startsWith('data:'))dataLines.push(line.slice(5).replace(/^ /,''));}if(flush){if(pending.startsWith('data:'))dataLines.push(pending.slice(5).trim());pending='';event();}}
 try{while(true){const {value,done}=await reader.read();if(done)break;const chunk=decoder.decode(value,{stream:true});raw+=chunk;pending+=chunk;if(raw.length>8_000_000)throw new Error('模型响应超过大小限制，请减少输出长度');lines();}const tail=decoder.decode();raw+=tail;pending+=tail;lines(true);return raw;}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
