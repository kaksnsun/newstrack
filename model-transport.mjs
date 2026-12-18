// Never let fetch rewrite an API POST to GET after a 301/302 response.
// Credentials may only follow the same origin or a same-host HTTP→HTTPS upgrade.
export async function postModel(url,payload,headers,signal){
 let current=new URL(url);
 for(let hop=0;hop<6;hop++){
  const response=await fetch(current,{method:'POST',redirect:'manual',headers:{...headers,...(current.protocol==='http:'?{Connection:'close'}:{})},body:JSON.stringify(payload),signal});
  if(![301,302,303,307,308].includes(response.status))return response;
  const location=response.headers.get('location');await response.body?.cancel();
  if(!location)throw new Error('模型服务返回重定向但没有目标地址，请检查 API 根地址');
  if(response.status===303)throw new Error('模型 API 返回了要求改用 GET 的 303 重定向，请填写最终的 API 根地址');
  const target=new URL(location,current),upgrade=current.protocol==='http:'&&target.protocol==='https:'&&current.hostname===target.hostname&&!current.port&&!target.port;
  if(target.username||target.password||!['http:','https:'].includes(target.protocol)||(target.origin!==current.origin&&!upgrade))throw new Error('模型服务重定向到其他服务器，已停止转发密钥；请检查 API 根地址');
  current=target;
 }
 throw new Error('模型 API 重定向过多，请填写最终的 API 根地址');
}
