import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {request} from 'node:http';
import {isPublicSitePath} from './site-files.mjs';
import {contentSecurityPolicy,secureHTML} from './site-security.mjs';
import {prepareSite} from './prepare-site.mjs';
import {startEditor} from '../local-tools/zoe-editor/server.mjs';
import {safePath} from '../creations/converter/core.mjs';
import {zipIndex} from '../creations/converter/archive.mjs';

test('public file policy blocks credentials, private state, archives, test outputs, and Windows path tricks',()=>{
  for(const path of ['credentials.json','.env','images/key.pem','assets/nested/secrets.json','local-tools/zoe-editor/state/draft.json','.aws/credentials','data/league/accounts/main/state.json','data/league/accounts/main/pending.json','data/league/accounts/main/matches/NA1_1.json','data/league/matches/NA1_1.json','Image-to-Minecraft-Converter/test-output/small.json','../index.html','images/../credentials.json','images/key.pem::$DATA','images\\favicon.png','images./favicon.png','foo.txt'])assert.equal(isPublicSitePath(path),false,path);
  for(const path of ['index.html','CNAME','images/favicon.png','assets/league/items/3020.png','zoe/data/display-assets.json','zoe/js/shared.js','data/league/public.json','data/league/accounts/main/ranked.json','data/league/views/details/main/NA1_1-1234.json','Under-the-Rift/dist/engine.js','Under-the-Rift/docs/systems.md','Image-to-Minecraft-Converter/ASSETS.md','creations/converter/vendor/ffmpeg-core.wasm'])assert.equal(isPublicSitePath(path),true,path);
});

test('CSP authorizes exact inline source and import maps, handles CRLF, and excludes inline event handlers',()=>{
  const body='window.trusted = true;\r\n',html='<html><head><meta charset="utf-8"><script>'+body+'</script><script type="importmap">{"imports":{}}</script><script src="app.js"></script></head><body></body></html>';
  const policy=contentSecurityPolicy(html),hash=createHash('sha256').update(body.replace(/\r\n/g,'\n')).digest('base64');
  assert.ok(policy.includes(`'sha256-${hash}'`));assert.ok(policy.includes("script-src-attr 'none'"));
  const script=policy.split('; ').find(p=>p.startsWith('script-src '));assert.ok(!script.includes("'unsafe-inline'")&&!script.includes("'unsafe-eval'")&&!script.includes('https:'));
  assert.ok(policy.includes("object-src 'none'"));assert.ok(policy.includes("base-uri 'none'"));
  const secured=secureHTML(html);assert.ok(secured.indexOf('Content-Security-Policy')<secured.indexOf('<script>'));
  assert.equal(secureHTML(secured),secured);assert.notEqual(contentSecurityPolicy(html.replace('true','false')),policy);
});

test('publisher copies public content, keeps downloads unchanged, and excludes unexpected private files',async()=>{
  const temporary=await mkdtemp(join(tmpdir(),'site-security-build-'));
  try{
    const source=join(temporary,'source'),output=join(temporary,'output');
    await mkdir(join(source,'images'),{recursive:true});await mkdir(join(source,'local-tools'),{recursive:true});
    await writeFile(join(source,'index.html'),'<html><head><script>window.works=true</script></head><body>Important content</body></html>');
    await writeFile(join(source,'images/sample.png'),Buffer.from([1,2,3,4]));await writeFile(join(source,'credentials.json'),'PRIVATE');await writeFile(join(source,'local-tools/draft.json'),'PRIVATE');
    await prepareSite(source,output);
    const html=await readFile(join(output,'index.html'),'utf8');assert.match(html,/Content-Security-Policy/);assert.match(html,/Important content/);
    assert.deepEqual(await readFile(join(output,'images/sample.png')),Buffer.from([1,2,3,4]));
    assert.deepEqual((await readdir(output)).sort(),['images','index.html']);
    await assert.rejects(prepareSite(source,output),/empty/);await assert.rejects(prepareSite(source,source),/must not contain/);
  }finally{assert.equal(dirname(temporary),resolve(tmpdir()));await rm(temporary,{recursive:true,force:true});}
});

test('localhost rejects private files, forged hosts, malformed tokens, and unsafe JSON without touching drafts',async()=>{
  const temporary=await mkdtemp(join(tmpdir(),'site-security-server-'));let server;
  try{
    await mkdir(join(temporary,'zoe'),{recursive:true});await writeFile(join(temporary,'zoe/index.html'),'<html><head></head><body>Public guide</body></html>');
    await writeFile(join(temporary,'credentials.json'),'PRIVATE');await mkdir(join(temporary,'images'));await writeFile(join(temporary,'images/private.key'),'PRIVATE');
    const editor=await startEditor({root:temporary,port:0});server=editor.server;const origin=new URL(editor.url).origin;
    for(const path of ['/credentials.json','/images/private.key','/images/private.key::$DATA','/.env','/__editor/../credentials.json'])assert.equal((await fetch(origin+path)).status,404,path);
    const forgedHost=await new Promise((resolve,reject)=>{const req=request(origin+'/zoe/',{headers:{Host:'attacker.invalid'}},response=>{response.resume();resolve(response.statusCode);});req.on('error',reject);req.end();});assert.equal(forgedHost,403);
    assert.equal((await fetch(origin+'/api/bootstrap',{headers:{'X-Editor-Token':'é'.repeat(64)}})).status,403);
    const publicPage=await fetch(origin+'/zoe/');assert.equal(publicPage.headers.get('x-frame-options'),'SAMEORIGIN');assert.match(await publicPage.text(),/Content-Security-Policy/);
    const post=(body,type='application/json')=>fetch(origin+'/api/draft',{method:'POST',headers:{'X-Editor-Token':editor.token,'Content-Type':type},body});
    assert.equal((await post('{}','text/plain')).status,415);
    for(const body of ['null','[]','{"__proto__":{"polluted":true}}','{"bundle":{"schemaVersion":1,"constructor":{"prototype":{"polluted":true}}}}'])assert.equal((await post(body)).status,400,body);
    assert.deepEqual(await readdir(join(temporary,'local-tools/zoe-editor/state')),[]);assert.equal({}.polluted,undefined);
    const text='Résumé 🦋',payload=Buffer.from(JSON.stringify({bundle:{schemaVersion:1,notes:text}})),split=payload.indexOf(Buffer.from('é'))+1;
    const unicodeStatus=await new Promise((resolve,reject)=>{const req=request(origin+'/api/draft',{method:'POST',headers:{'X-Editor-Token':editor.token,'Content-Type':'application/json','Content-Length':payload.length}},response=>{response.resume();response.on('end',()=>resolve(response.statusCode));});req.on('error',reject);req.write(payload.subarray(0,split));setTimeout(()=>req.end(payload.subarray(split)),20);});
    assert.equal(unicodeStatus,200);assert.equal(JSON.parse(await readFile(join(temporary,'local-tools/zoe-editor/state/draft.json'),'utf8')).bundle.notes,text);
  }finally{if(server)await new Promise(resolve=>server.close(resolve));assert.equal(dirname(temporary),resolve(tmpdir()));await rm(temporary,{recursive:true,force:true});}
});

test('archives reject NTFS streams, reserved devices, and paths that Windows normalizes into traversal',()=>{
  for(const path of ['folder/file.txt:secret','folder/.. /escape.txt','folder/.../escape.txt','CON','nul.txt','a/COM1.bin','a/LPT9','trailing./x','name /x','a//b'])assert.throws(()=>safePath(path),/unsafe path/,path);
  assert.equal(safePath('folder/résumé 2026.txt'),'folder/résumé 2026.txt');assert.equal(safePath('folder/'),'folder/');
});

test('ZIP64 entry sentinels are rejected before decompression can process malformed extra fields',()=>{
  for(const field of [20,24,42]){
    const bytes=new Uint8Array(46+5+22),view=new DataView(bytes.buffer);view.setUint32(0,0x02014b50,true);view.setUint16(28,5,true);bytes.set(new TextEncoder().encode('a.txt'),46);view.setUint32(field,0xffffffff,true);const end=51;view.setUint32(end,0x06054b50,true);view.setUint16(end+10,1,true);view.setUint32(end+16,0,true);
    assert.throws(()=>zipIndex(bytes),/ZIP64/);
  }
});

test('updated sanitizer and parsers match their recorded distribution hashes',async()=>{
  const manifest=JSON.parse(await readFile(new URL('../creations/converter/vendor/versions.json',import.meta.url),'utf8'));
  for(const [name,file]of [['dompurify','creations/converter/vendor/purify.min.js'],['js-yaml','creations/converter/vendor/js-yaml.min.js'],['fflate','creations/pdf-image-converter/vendor/fflate.js']]){
    const entry=manifest.find(v=>v.name===name);assert.match(entry.archive_integrity,/^sha512-/);assert.equal(createHash('sha256').update(await readFile(new URL('../'+file,import.meta.url))).digest('hex'),entry.file_sha256,name);
  }
});

test('CI action versions are immutable and publishing runs the guarded preparer',async()=>{
  for(const name of await readdir(new URL('../.github/workflows/',import.meta.url))){if(!name.endsWith('.yml'))continue;const source=await readFile(new URL('../.github/workflows/'+name,import.meta.url),'utf8');for(const[,ref]of source.matchAll(/uses:\s*([^\s#]+)/g))assert.match(ref,/@[a-f0-9]{40}$/,name);}
  const workflow=await readFile(new URL('../.github/workflows/league.yml',import.meta.url),'utf8');assert.ok(workflow.includes('node scripts/prepare-site.mjs _site'));assert.match(workflow,/update:\s+permissions:\s+contents: write\s+pages: read/);assert.match(workflow,/deploy:\s+needs: update\s+permissions:\s+contents: read\s+pages: write\s+id-token: write/);
});
