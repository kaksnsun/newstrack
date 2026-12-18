import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {PAGE_CSP,ANNOTATION_STYLE_HASHES} from '../browser-annotation-csp.mjs';
import {createApp} from '../server.mjs';
const digest=value=>'sha256-'+createHash('sha256').update(value).digest('base64');
test('browser annotation cursor styles are hash-allowlisted while arbitrary inline CSS, script and frames remain blocked',()=>{
 const selector='html, body, body *, #codex-browser-sidebar-comments-root, #codex-browser-sidebar-comments-root *';
 for(const css of [selector+' { cursor: none !important; -webkit-user-select: none !important; user-select: none !important; }',selector+' { cursor: none !important; }'])assert.ok(ANNOTATION_STYLE_HASHES.includes(digest(css)));
 assert.equal(ANNOTATION_STYLE_HASHES.includes(digest('body {display:none}')),false);assert.ok(ANNOTATION_STYLE_HASHES.includes('sha256-ZzewhgBFITQeUHvM5w6+OEK1cxiNvPd1ERZK8Kga1C8='));
 assert.equal(new Set(ANNOTATION_STYLE_HASHES).size,ANNOTATION_STYLE_HASHES.length);assert.ok(!PAGE_CSP.includes('unsafe-inline'));assert.ok(!PAGE_CSP.includes('unsafe-eval'));for(const directive of ["script-src 'self'","connect-src 'self'","frame-src 'none'","frame-ancestors 'none'","object-src 'none'"])assert.ok(PAGE_CSP.split(';').some(s=>s.trim()===directive));
});
test('actual local preview responses use the constrained annotation-compatible CSP',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'news-csp-'));t.after(()=>rm(dir,{recursive:true,force:true}));const app=await createApp({dir,autoSync:false});app.server.listen(0,'127.0.0.1');await once(app.server,'listening');t.after(()=>app.server.close());const response=await fetch('http://127.0.0.1:'+app.server.address().port+'/');assert.equal(response.status,200);assert.equal(response.headers.get('content-security-policy'),PAGE_CSP);assert.match(await response.text(),/id="app"/);
});
