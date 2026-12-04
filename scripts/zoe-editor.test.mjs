import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir,mkdtemp,writeFile,rm,readdir,utimes,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join,dirname} from 'node:path';
import {readPublic,revisionFor,validateBundle,startEditor} from '../local-tools/zoe-editor/server.mjs';
import {isPublicSitePath} from './site-files.mjs';

const root=new URL('../',import.meta.url);
const assets=JSON.parse(await readFile(new URL('zoe/data/game-assets.json',root),'utf8'));

test('public editor export validates and revision detects authored changes',async()=>{
  const bundle=await readPublic();assert.deepEqual(validateBundle(bundle,assets),[]);
  assert.equal(revisionFor(bundle),revisionFor(structuredClone(bundle)));
  const changed=structuredClone(bundle);changed.matchups.matchups.Ahri.notes+='\nAn author edit';assert.notEqual(revisionFor(bundle),revisionFor(changed));
});
test('editor import validation rejects unsafe presets, duplicate champions, invalid roles and source changes',async()=>{
  const bundle=await readPublic();
  const cases=[
    b=>b.champions.push(b.champions[0]),
    b=>b.champions[0].roles=['Mage'],
    b=>b.matchups.matchups.Ahri.ratings.overall='S++',
    b=>b.creators.reverse(),
    b=>b.presets.presets.push({id:'" onclick="alert(1)',name:'Unsafe',type:'builds',configuration:[]}),
    b=>b.patchHistory.entries[0].sources[0].url='javascript:alert(1)',
    b=>b.matchups.matchups.Ahri=null,
    b=>b.presets.presets.push(null)
  ];
  for(const mutate of cases){const changed=structuredClone(bundle);mutate(changed);assert.ok(validateBundle(changed,assets).length);}
  assert.deepEqual(validateBundle(bundle,assets),[]);
});
test('localhost server requires session and origin, hides private paths and rejects stale/invalid writes',async()=>{
  const {server,url,token}=await startEditor({port:0});const origin=new URL(url).origin;
  try{
    assert.equal(server.address().address,'127.0.0.1');
    const html=await(await fetch(url)).text();assert.ok(html.includes('name="editor-token"'));assert.ok(html.includes('noindex,nofollow'));
    assert.equal((await fetch(origin+'/api/bootstrap')).status,403);
    assert.equal((await fetch(origin+'/api/bootstrap',{headers:{'X-Editor-Token':token,Origin:'https://attacker.invalid'}})).status,403);
    for(const path of ['/local-tools/zoe-editor/server.mjs','/LOCAL-TOOLS/zoe-editor/index.html','/.git/config','/.zoe-local/patch-history/latest-source-check.json','/scripts/refresh-zoe-data.mjs','/__editor/server.mjs'])assert.equal((await fetch(origin+path)).status,404,path);
    const response=await fetch(origin+'/api/bootstrap',{headers:{'X-Editor-Token':token}});assert.equal(response.status,200);const loaded=await response.json();
    const post=body=>fetch(origin+'/api/save',{method:'POST',headers:{'Content-Type':'application/json','X-Editor-Token':token,Origin:origin},body:JSON.stringify(body)});
    assert.equal((await post({bundle:loaded.bundle,revision:'obsolete-revision'})).status,409);
    const bad=structuredClone(loaded.bundle);bad.matchups.matchups.Ahri.ratings.overall='X';assert.equal((await post({bundle:bad,revision:loaded.revision})).status,422);
    assert.equal(revisionFor(await readPublic()),loaded.revision,'Rejected saves must not touch public files');
    assert.equal((await fetch(origin+'/zoe/matchups/?champion=Syndra')).status,200);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
test('GitHub Pages excludes every private Zoe path and validates the guide on publishing',async()=>{
  const workflow=await readFile(new URL('.github/workflows/league.yml',root),'utf8'),ignore=await readFile(new URL('.gitignore',root),'utf8'),guard=await readFile(new URL('scripts/check-site-size.mjs',root),'utf8');
  assert.ok(workflow.includes('node scripts/prepare-site.mjs _site'));
  for(const path of ['local-tools','.local','.zoe-local'])assert.equal(isPublicSitePath(path+'/draft.json'),false);
  for(const path of ['/local-tools/zoe-editor/state/','/local-tools/zoe-editor/backups/','/.zoe-local/'])assert.ok(ignore.includes(path));
  assert.ok(workflow.includes("'zoe/**'"));assert.ok(workflow.includes('node scripts/validate-zoe-data.mjs'));assert.ok(guard.includes('Private local tools'));
});

test('local asset revalidation avoids repeat transfers and notices same-size edits',async()=>{
  const temporary=await mkdtemp(join(tmpdir(),'zoe-cache-test-'));
  let server;
  try{
    await mkdir(join(temporary,'zoe'),{recursive:true});const file=join(temporary,'zoe/note.json');
    await writeFile(file,'{"note":"first"}');const modified=(await stat(file)).mtimeMs;
    const editor=await startEditor({root:temporary,port:0});server=editor.server;const url=new URL('/zoe/note.json',editor.url);
    const initial=await fetch(url),etag=initial.headers.get('etag');assert.ok(etag);assert.equal(initial.status,200);await initial.text();
    const cached=await fetch(url,{headers:{'If-None-Match':etag}});assert.equal(cached.status,304);assert.equal(await cached.text(),'');
    assert.equal((await fetch(url,{headers:{'If-None-Match':etag.slice(2)}})).status,304);
    const head=await fetch(url,{method:'HEAD'});assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),'16');assert.equal(await head.text(),'');
    await writeFile(file,'{"note":"later"}');await utimes(file,new Date(modified+2000),new Date(modified+2000));
    const changed=await fetch(url,{headers:{'If-None-Match':etag}});assert.equal(changed.status,200);assert.notEqual(changed.headers.get('etag'),etag);assert.equal((await changed.json()).note,'later');
  }finally{
    if(server)await new Promise(resolve=>server.close(resolve));
    assert.equal(dirname(temporary),resolve(tmpdir()));await rm(temporary,{recursive:true,force:true});
  }
});
test('validated saves write actual public files and recovery backups in an isolated checkout',async()=>{
  const temporary=await mkdtemp(join(tmpdir(),'zoe-editor-write-test-'));
  assert.equal(dirname(resolve(temporary)),resolve(tmpdir()),'Cleanup must remain inside the explicitly chosen temp directory');
  let server;
  try{
    const original=await readPublic();await mkdir(join(temporary,'zoe/data'),{recursive:true});
    const files={metadata:'metadata',champions:'champions',matchups:'matchups',presets:'presets',creators:'creators',patchHistory:'patch-history',roleMappings:'role-mappings'};
    for(const [field,file]of Object.entries(files))await writeFile(join(temporary,'zoe/data',file+'.json'),JSON.stringify(original[field]));
    await writeFile(join(temporary,'zoe/data/game-assets.json'),JSON.stringify(assets));
    const started=await startEditor({root:temporary,port:0});server=started.server;const origin=new URL(started.url).origin;
    const edited=structuredClone(original);edited.matchups.matchups.Ahri.ratings.overall='A-';edited.matchups.matchups.Ahri.quickTip='User-authored test content';
    const response=await fetch(origin+'/api/save',{method:'POST',headers:{'Content-Type':'application/json','X-Editor-Token':started.token,Origin:origin},body:JSON.stringify({bundle:edited,revision:revisionFor(original)})});
    assert.equal(response.status,200,await response.clone().text());const result=await response.json();assert.ok(result.backup);
    const saved=await readPublic(temporary);assert.equal(saved.matchups.matchups.Ahri.ratings.overall,'A-');assert.equal(saved.matchups.matchups.Ahri.quickTip,'User-authored test content');assert.equal(result.revision,revisionFor(saved));
    const backup=JSON.parse(await readFile(join(temporary,'local-tools/zoe-editor/backups',result.backup),'utf8'));assert.deepEqual(backup,original);
    const draft=JSON.parse(await readFile(join(temporary,'local-tools/zoe-editor/state/draft.json'),'utf8'));assert.equal(draft.revision,result.revision);assert.equal(draft.bundle.matchups.matchups.Ahri.ratings.overall,'A-');
    assert.equal(revisionFor(await readPublic()),revisionFor(original),'Tests must never write real public data');
  }finally{if(server)await new Promise(resolve=>server.close(resolve));assert.equal(dirname(resolve(temporary)),resolve(tmpdir()));await rm(temporary,{recursive:true,force:true});}
});
