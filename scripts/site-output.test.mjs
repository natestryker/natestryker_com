import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {optimizeSiteOutput} from './optimize-site-output.mjs';

test('artifact compaction preserves authored text, nested values, and non-JSON files',async()=>{
  const root=await mkdtemp(join(tmpdir(),'site-output-'));
  try{
    await mkdir(join(root,'zoe/data'),{recursive:true});
    const value={notes:'  Keep spacing\n\n**Notes** — Zoe 🦋  ',ratings:{overall:null,laning:'S+'},items:[{quantity:2}],completed:false};
    const file=join(root,'zoe/data/matchups.json');
    await writeFile(file,JSON.stringify(value,null,2)+'\n');
    await writeFile(join(root,'index.html'),'<pre>  Important spacing\n</pre>');
    const first=await optimizeSiteOutput(root);
    assert.ok(first.saved>0);assert.deepEqual(JSON.parse(await readFile(file,'utf8')),value);
    assert.equal(await readFile(join(root,'index.html'),'utf8'),'<pre>  Important spacing\n</pre>');
    assert.equal((await optimizeSiteOutput(root)).saved,0);
  }finally{assert.equal(dirname(root),resolve(tmpdir()));await rm(root,{recursive:true,force:true});}
});

test('artifact optimizer refuses source roots and malformed JSON',async()=>{
  await assert.rejects(optimizeSiteOutput(resolve('.')),/prepared output directory/);
  await assert.rejects(optimizeSiteOutput(resolve('..')),/prepared output directory/);
  const root=await mkdtemp(join(tmpdir(),'site-output-invalid-'));
  try{
    await writeFile(join(root,'bad.json'),'{"notes":');
    await assert.rejects(optimizeSiteOutput(root),SyntaxError);
    assert.equal(await readFile(join(root,'bad.json'),'utf8'),'{"notes":');
  }finally{assert.equal(dirname(root),resolve(tmpdir()));await rm(root,{recursive:true,force:true});}
});
