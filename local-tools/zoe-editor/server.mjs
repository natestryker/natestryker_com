import http from 'node:http';
import {readFile,writeFile,mkdir,rename,realpath,readdir,stat} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve,dirname,extname,relative,sep,isAbsolute} from 'node:path';
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {spawn} from 'node:child_process';
import {validateRecord,emptyMatchup,ROLES} from '../../zoe/js/core.mjs';
import {validatePatchEntries} from '../../scripts/zoe-patch-history-source.mjs';
import {isPublicSitePath} from '../../scripts/site-files.mjs';
import {secureHTML} from '../../scripts/site-security.mjs';

const ROOT=fileURLToPath(new URL('../../',import.meta.url)),EDITOR=resolve(ROOT,'local-tools/zoe-editor');
const STATE=resolve(EDITOR,'state'),BACKUPS=resolve(EDITOR,'backups');
const FILES={metadata:'metadata.json',champions:'champions.json',matchups:'matchups.json',presets:'presets.json',creators:'creators.json',patchHistory:'patch-history.json',roleMappings:'role-mappings.json'};
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ico':'image/x-icon','.woff2':'font/woff2'};
const stamp=()=>new Date().toISOString().replaceAll(':','-').replaceAll('.','-');
Object.assign(mime,{'.wasm':'application/wasm','.gif':'image/gif','.mp4':'video/mp4','.webm':'video/webm','.mp3':'audio/mpeg','.ogg':'audio/ogg'});
const clone=value=>JSON.parse(JSON.stringify(value));
function validateInputTree(value){
  const pending=[[value,0]];let count=0;
  while(pending.length){const [node,depth]=pending.pop();if(++count>500000||depth>80)throw new Error('Editor data is too large or deeply nested.');if(node&&typeof node==='object')for(const [key,child]of Object.entries(node)){if(['__proto__','prototype','constructor'].includes(key))throw new Error('Reserved object keys are not allowed in editor data.');pending.push([child,depth+1]);}}
}
async function atomicJSON(path,value){await mkdir(dirname(path),{recursive:true});const temporary=path+'.'+randomBytes(5).toString('hex')+'.tmp';await writeFile(temporary,JSON.stringify(value,null,2)+'\n',{flag:'wx'});await rename(temporary,path);}
export async function readPublic(root=ROOT){const entries=await Promise.all(Object.entries(FILES).map(async([key,file])=>[key,JSON.parse(await readFile(resolve(root,'zoe/data',file),'utf8'))]));return {schemaVersion:1,...Object.fromEntries(entries)};}
export function revisionFor(bundle){return createHash('sha256').update(JSON.stringify(bundle)).digest('hex');}
export function validateBundle(bundle,assets){
  const errors=[];
  if(!bundle||bundle.schemaVersion!==1)return ['Unsupported guide schemaVersion; expected 1.'];
  if(!Array.isArray(bundle.champions)||!bundle.champions.length||!bundle.matchups?.matchups||typeof bundle.matchups.matchups!=='object'||Array.isArray(bundle.matchups.matchups)||!Array.isArray(bundle.presets?.presets))return ['Expected champions, matchups.matchups and presets.presets.'];
  if(bundle.champions.some(c=>!c||typeof c!=='object')||bundle.presets.presets.some(p=>!p||typeof p!=='object'))return ['Champion and preset entries must be objects.'];
  const ids=new Set(bundle.champions.map(c=>c.id));
  if(ids.size!==bundle.champions.length)errors.push('Duplicate champion IDs.');
  for(const c of bundle.champions){if(typeof c.id!=='string'||!c.id||typeof c.name!=='string'||!c.name||!Array.isArray(c.roles)||c.roles.some(r=>!ROLES.includes(r))||!c.roles.includes(c.primaryRole)||!Array.isArray(c.classes)||c.classes.some(v=>typeof v!=='string')||!Array.isArray(c.aliases)||c.aliases.some(v=>typeof v!=='string')||typeof c.icon!=='string')errors.push('Invalid champion metadata or roles.');}
  for(const [id,record]of Object.entries(bundle.matchups.matchups)){if(!ids.has(id))errors.push(`Unknown champion ${id}.`);if(record?.championId!==id)errors.push(`${id}: championId does not match key.`);errors.push(...validateRecord(record,assets).map(e=>`${id}: ${e}`));}
  for(const id of ids)if(!bundle.matchups.matchups[id])errors.push(`Missing matchup ${id}.`);
  if(bundle.matchups.schemaVersion!==1||bundle.presets.schemaVersion!==1)errors.push('Unsupported matchup/preset schema version.');
  if(!bundle.metadata?.author||typeof bundle.metadata.author!=='object'||typeof bundle.metadata.guideTargetPatch!=='string')errors.push('Guide author and target patch are required.');
  else for(const key of ['name','introduction','peakRank','historicalRankings'])if(typeof bundle.metadata.author[key]!=='string')errors.push(`Author ${key} must be text.`);
  const expected=['https://www.youtube.com/@zoebf_kr','https://www.youtube.com/@witt123-y7r','https://www.youtube.com/@Detentionlol'];
  if(!Array.isArray(bundle.creators)||bundle.creators.length!==3||bundle.creators.some((c,i)=>c?.url!==expected[i]))errors.push('Keep the three specified creator URLs in their original order.');
  else for(const c of bundle.creators)for(const key of ['handle','displayName','profileImage','description','language','featuredVideo'])if(c[key]!==undefined&&typeof c[key]!=='string')errors.push(`Creator ${key} must be text.`);
  const presetIds=new Set();
  for(const p of bundle.presets.presets){if(typeof p.id!=='string'||!/^[-_A-Za-z0-9]+$/.test(p.id)||presetIds.has(p.id)||typeof p.name!=='string'||!p.name||!['runePages','builds','startingItemSets','summonerSpellSets','abilityOrder'].includes(p.type))errors.push('Invalid preset ID, name, or type.');presetIds.add(p.id);const specimen={...emptyMatchup('Ahri'),[p.type]:p.configuration};errors.push(...validateRecord(specimen,assets).map(e=>`Preset: ${e}`));}
  for(const [id,r]of Object.entries(bundle.matchups.matchups))for(const [field,pid]of Object.entries(r?.presetReferences||{})){const p=bundle.presets.presets.find(p=>p.id===pid);if(!p||p.type!==field)errors.push(`${id}: missing or incompatible preset ${pid}.`);}
  if(!bundle.roleMappings?.mappings||typeof bundle.roleMappings.mappings!=='object')errors.push('Role mappings are required.');
  if(!bundle.patchHistory||!Array.isArray(bundle.patchHistory.entries))errors.push('Patch history must contain entries.');
  else errors.push(...validatePatchEntries(bundle.patchHistory.entries));
  return errors;
}
export async function startEditor({port=4173,root=ROOT}={}){
  const ROOT=resolve(root),EDITOR=resolve(ROOT,'local-tools/zoe-editor'),STATE=resolve(EDITOR,'state'),BACKUPS=resolve(EDITOR,'backups');
  await mkdir(STATE,{recursive:true});await mkdir(BACKUPS,{recursive:true});
  const token=randomBytes(32).toString('hex');let busy=false,refreshing=false;
  const server=http.createServer(async(req,res)=>{
    res.setHeader('X-Frame-Options','SAMEORIGIN');res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
    const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
    try{
      if(!['127.0.0.1','::ffff:127.0.0.1','::1'].includes(req.socket.remoteAddress)){send(403,{error:'Only localhost is allowed.'});return;}
      const address=server.address(),hosts=[`127.0.0.1:${address.port}`,`localhost:${address.port}`];
      if(!hosts.includes(req.headers.host)){send(403,{error:'Invalid localhost Host header.'});return;}
      const url=new URL(req.url,`http://${req.headers.host}`),path=url.pathname;
      if(path.startsWith('/api/')){
        const received=String(req.headers['x-editor-token']||'');
        if(!/^[a-f0-9]{64}$/.test(received)||!timingSafeEqual(Buffer.from(received),Buffer.from(token))){send(403,{error:'Invalid editor session. Reload the editor.'});return;}
        if(req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`){send(403,{error:'Cross-origin requests are not allowed.'});return;}
        if(req.method==='GET'&&path==='/api/bootstrap'){
          const [bundle,assets]=await Promise.all([readPublic(ROOT),readFile(resolve(ROOT,'zoe/data/game-assets.json'),'utf8').then(JSON.parse)]);let draft=null,draftError=null;
          try{draft=JSON.parse(await readFile(resolve(STATE,'draft.json'),'utf8'));}catch(e){if(e.code!=='ENOENT')draftError='The local draft is invalid. Recover from an export or backup before saving.';}
          send(200,{bundle,assets,revision:revisionFor(bundle),draft,draftError});return;
        }
        if(req.method==='GET'&&path==='/api/backups'){const names=(await readdir(BACKUPS)).filter(n=>/^zoe-.*\.json$/.test(n)).sort().reverse();send(200,{backups:names});return;}
        if(req.method!=='POST'){send(405,{error:'Method not allowed.'});return;}
        if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')){send(415,{error:'Editor requests must use application/json.'});return;}
        const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>20_000_000){send(413,{error:'File exceeds the 20 MB editor limit.'});req.resume();return;}chunks.push(chunk);}
        const body=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)),input=JSON.parse(body||'{}');
        if(!input||typeof input!=='object'||Array.isArray(input)){send(400,{error:'Expected a JSON object.'});return;}validateInputTree(input);
        if(path==='/api/draft'){if(!input.bundle||input.bundle.schemaVersion!==1){send(400,{error:'Invalid draft.'});return;}await atomicJSON(resolve(STATE,'draft.json'),{...input,savedAt:new Date().toISOString()});send(200,{savedAt:new Date().toISOString()});return;}
        if(path==='/api/validate'){const assets=JSON.parse(await readFile(resolve(ROOT,'zoe/data/game-assets.json'),'utf8'));send(200,{errors:validateBundle(input.bundle,assets)});return;}
        if(path==='/api/backup'){const name=`zoe-${stamp()}.json`;await atomicJSON(resolve(BACKUPS,name),input.bundle);send(200,{name,path:`local-tools/zoe-editor/backups/${name}`});return;}
        if(path==='/api/save'){
          if(busy||refreshing){send(409,{error:'Another save or refresh is in progress.'});return;}busy=true;
          try{
            const old=await readPublic(ROOT);if(input.revision!==revisionFor(old)){send(409,{error:'Public data changed outside this editor. Export your draft, reload, then import/merge it before saving.'});return;}
            const bundle=input.bundle,assets=JSON.parse(await readFile(resolve(ROOT,'zoe/data/game-assets.json'),'utf8')),errors=validateBundle(bundle,assets);
            if(errors.length){send(422,{error:'Public data validation failed.',errors});return;}
            // Metadata refresh owns the official roster, icon and asset records.
            if(bundle.champions.length!==old.champions.length||old.champions.some(c=>!bundle.champions.find(n=>n.id===c.id))){send(422,{error:'Use Refresh game data to change the champion roster.'});return;}
            for(const c of bundle.champions){const previous=old.champions.find(x=>x.id===c.id);for(const key of ['key','name','title','classes','icon','aliases'])c[key]=previous[key];}
            bundle.metadata.assetVersion=old.metadata.assetVersion;bundle.metadata.currentPatch=old.metadata.currentPatch;bundle.metadata.lastUpdated=new Date().toISOString();
            bundle.patchHistory.entries.sort((a,b)=>b.releaseDate.localeCompare(a.releaseDate)||b.patch.localeCompare(a.patch,'en',{numeric:true}));
            bundle.patchHistory.coverage={...bundle.patchHistory.coverage,fromPatch:bundle.patchHistory.entries.at(-1).patch,toPatch:bundle.patchHistory.entries[0].patch};
            const backupName=`zoe-before-save-${stamp()}.json`;await atomicJSON(resolve(BACKUPS,backupName),old);
            try{for(const [key,file]of Object.entries(FILES))await atomicJSON(resolve(ROOT,'zoe/data',file),bundle[key]);}
            catch(error){for(const [key,file]of Object.entries(FILES))await atomicJSON(resolve(ROOT,'zoe/data',file),old[key]);throw error;}
            const revision=revisionFor(bundle);await atomicJSON(resolve(STATE,'draft.json'),{bundle,revision,savedAt:new Date().toISOString()});send(200,{savedAt:bundle.metadata.lastUpdated,revision,metadata:bundle.metadata,backup:backupName});
          }finally{busy=false;}return;
        }
        if(path==='/api/refresh'){
          if(busy||refreshing){send(409,{error:'Another save or refresh is in progress.'});return;}refreshing=true;
          try{const script=resolve(ROOT,'scripts/refresh-zoe-data.mjs');const report=await new Promise((resolveResult,reject)=>{let output='';const process=spawn(globalThis.process.execPath,[script],{cwd:ROOT,env:globalThis.process.env,windowsHide:true});process.stdout.on('data',d=>{output+=d;});process.stderr.on('data',d=>{output+=d;});process.on('error',reject);process.on('exit',code=>code===0?resolveResult(output):reject(new Error(output||`Refresh exited ${code}`)));});send(200,{report});}finally{refreshing=false;}return;
        }
        send(404,{error:'Unknown editor endpoint.'});return;
      }
      if(req.method!=='GET'&&req.method!=='HEAD'){send(405,{error:'Method not allowed.'});return;}
      let target;
      if(path==='/__editor/'||path==='/__editor/index.html'){
        const html=(await readFile(resolve(EDITOR,'index.html'),'utf8')).replace('</head>',`<meta name="editor-token" content="${token}"></head>`);
        res.writeHead(200,{'Content-Type':mime['.html'],'Cache-Control':'no-store','X-Frame-Options':'SAMEORIGIN','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'"});res.end(req.method==='HEAD'?'':html);return;
      }
      const editorAsset=/^\/__editor\/(editor\.js|editor\.css)$/.test(path);
      if(editorAsset)target=resolve(EDITOR,path.split('/').at(-1));
      else{
        let decoded;try{decoded=decodeURIComponent(path);}catch{send(400,{error:'Invalid path.'});return;}
        if(!isPublicSitePath(decoded.slice(1).replace(/\/$/,''),{directory:decoded.endsWith('/')})){send(404,{error:'Not published.'});return;}
        target=resolve(ROOT,'.'+decoded);if(decoded.endsWith('/'))target=resolve(target,'index.html');
      }
      const actual=await realpath(target),resolvedRelative=relative(ROOT,actual);if(isAbsolute(resolvedRelative)||resolvedRelative.startsWith('..'+sep)||resolvedRelative==='..'){send(403,{error:'Outside website.'});return;}
      if(!editorAsset&&!isPublicSitePath(resolvedRelative.replaceAll('\\','/'))){send(404,{error:'Not published.'});return;}
      const fileStat=await stat(actual);if(!fileStat.isFile()){send(404,{error:'Not a file.'});return;}
      const etag=`W/"${fileStat.size.toString(16)}-${fileStat.mtimeMs.toString(16)}"`;
      const headers={'Content-Type':mime[extname(actual)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff',ETag:etag};
      if(String(req.headers['if-none-match']||'').split(/\s*,\s*/).some(value=>value.replace(/^W\//,'')===etag.slice(2)||value==='*')){res.writeHead(304,headers);res.end();return;}
      if(req.method==='HEAD'&&extname(actual).toLowerCase()!=='.html'){res.writeHead(200,{...headers,'Content-Length':fileStat.size});res.end();return;}
      const bytes=extname(actual).toLowerCase()==='.html'?Buffer.from(secureHTML(await readFile(actual,'utf8'))):await readFile(actual);res.writeHead(200,{...headers,'Content-Length':bytes.length});res.end(req.method==='HEAD'?'':bytes);
    }catch(error){send(error.code==='ENOENT'?404:400,{error:error.code==='ENOENT'?'File not found.':error.message});}
  });
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,'127.0.0.1',ok);});
  const url=`http://127.0.0.1:${server.address().port}/__editor/`;console.log(`Zoe editor: ${url}\nPublic preview: http://127.0.0.1:${server.address().port}/zoe/\nBound to localhost only. Ctrl+C stops the editor.`);return {server,url,token};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const argument=process.argv.find(a=>a.startsWith('--port='));startEditor({port:argument?Number(argument.split('=')[1]):4173}).catch(error=>{console.error(error.message);process.exitCode=1;});}
