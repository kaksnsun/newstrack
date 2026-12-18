import http from 'node:http';
import {gunzipSync,inflateSync,brotliDecompressSync} from 'node:zlib';
import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export function isPublic(ip) {
  if (isIP(ip) === 4) {
    const [a,b,c] = ip.split('.').map(Number);
    return !(a===0 || a===10 || a===127 || a>=224 || (a===100&&b>=64&&b<=127) || (a===169&&b===254) || (a===172&&b>=16&&b<=31) || (a===192&&(b===168||b===0||b===2)) || (a===198&&(b===18||b===19||(b===51&&c===100))) || (a===203&&b===0&&c===113));
  }
  return isIP(ip)===6 && /^2|^3/.test(ip) && !ip.toLowerCase().startsWith('2001:db8:');
}
export function publicURL(value) {
  const u = new URL(value);
  if (!['http:','https:'].includes(u.protocol) || u.username || u.password || (u.port && !['80','443'].includes(u.port))) throw new Error('请使用公开网站的标准 HTTP(S) 地址');
  u.hash=''; return u;
}
export async function fetchPublic(value,{validator,headOnly=false,signal:parent}={}) {
  let url=publicURL(value); const timeout=AbortSignal.timeout(25000),signal=parent?AbortSignal.any([parent,timeout]):timeout;
  for(let redirects=0; redirects<6; redirects++) {
    const host=url.hostname.replace(/^\[|\]$/g,'');
    const addresses=isIP(host)?[{address:host,family:isIP(host)}]:await lookup(host,{all:true});
    if(!addresses.length || addresses.some(a=>!isPublic(a.address))) throw new Error('新闻来源只支持公开网站，不能读取内网地址');
    const revalidate=validator?.etag&&url.href===validator.finalURL;
    const result=await new Promise((resolve,reject)=> {
      const req=(url.protocol==='https:'?https:http).get(url, {signal,headers:{...(revalidate?{'If-None-Match':validator.etag}:{}),'User-Agent':'PersonalNewsDesk/0.1','Accept':'application/rss+xml, application/atom+xml, application/xml, text/html, text/plain','Accept-Encoding':'identity'},lookup:(_,opts,cb)=>opts.all?cb(null,addresses):cb(null,addresses[0].address,addresses[0].family)},res=> {
        if([301,302,303,307,308].includes(res.statusCode)){res.resume();return resolve({redirect:res.headers.location});}
        if(res.statusCode===304&&revalidate){res.resume();return resolve({notModified:true});}
        if(res.statusCode!==200){res.resume();return reject(new Error(`来源返回 HTTP ${res.statusCode}`));}
        const parts=[];let size=0;
        res.on('data',b=>{size+=b.length;if(size>8_000_000)res.destroy(new Error('来源超过 8 MB 限制'));else parts.push(b);
          if(headOnly&&!res.headers['content-encoding']&&(size>=262144||/<\/head>/i.test(b.toString()))){
            resolve({bytes:Buffer.concat(parts),type:res.headers['content-type']||''});res.destroy();
          }});
        res.on('error',reject);res.on('end',()=>resolve({bytes:Buffer.concat(parts),type:res.headers['content-type']||'',encoding:res.headers['content-encoding'],etag:res.headers.etag}));
      });req.on('error',reject);
    });
    if(result.redirect){url=publicURL(new URL(result.redirect,url).href);continue;}
    if(result.notModified)return {...result,url:url.href};
    const decompress={gzip:gunzipSync,deflate:inflateSync,br:brotliDecompressSync}[result.encoding];
    if(decompress)result.bytes=decompress(result.bytes,{maxOutputLength:8_000_000});
    else if(result.bytes[0]===0x1f&&result.bytes[1]===0x8b)result.bytes=gunzipSync(result.bytes,{maxOutputLength:8_000_000});
    const charset=result.type.match(/charset=["']?([^\s;"']+)/i)?.[1]||'utf-8';
    let text;try{text=new TextDecoder(charset).decode(result.bytes);}catch{text=result.bytes.toString('utf8');}
    return {...result,text,url:url.href};
  }
  throw new Error('来源重定向次数过多');
}

export function canonicalURL(value){const u=publicURL(value);for(const key of [...u.searchParams.keys()])if(/^utm_|^(fbclid|gclid|mc_cid|mc_eid)$/i.test(key))u.searchParams.delete(key);u.searchParams.sort();return u.href;}
