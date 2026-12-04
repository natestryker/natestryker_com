#!/usr/bin/env node
import {readFile,access} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {validateGuide,ROLES} from '../zoe/js/core.mjs';
import {validateBundle} from '../local-tools/zoe-editor/server.mjs';
import {displayAssets} from './zoe-display-assets.mjs';
const REPO=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export async function validateZoeData(root=REPO){
  const read=async name=>JSON.parse(await readFile(join(root,'zoe','data',name+'.json'),'utf8'));
  const [champions,matchups,presets,metadata,assets,roles]=await Promise.all(['champions','matchups','presets','metadata','game-assets','role-mappings'].map(read));
  const errors=validateGuide({schemaVersion:1,champions,matchups,presets,metadata},assets);
  const [creators,patchHistory]=await Promise.all(['creators','patch-history'].map(read));
  errors.push(...validateBundle({schemaVersion:1,champions,matchups,presets,metadata,creators,patchHistory,roleMappings:roles},assets));
  if(metadata.assetVersion!==assets.version)errors.push('Metadata and asset versions differ.');
  if(JSON.stringify(await read('display-assets'))!==JSON.stringify(displayAssets(assets)))errors.push('Display assets are out of date. Run node scripts/zoe-display-assets.mjs.');
  if(new Set(champions.map(c=>c.id)).size!==champions.length)errors.push('Duplicate champion IDs.');
  for(const champion of champions){
    if(!champion.roles.length||champion.roles.some(role=>!ROLES.includes(role)))errors.push(`${champion.id}: missing or invalid roles.`);
    if(!champion.roles.includes(champion.primaryRole))errors.push(`${champion.id}: invalid primary role.`);
    if(JSON.stringify(champion.roles)!==JSON.stringify(roles.mappings[champion.id]?.roles))errors.push(`${champion.id}: role mapping is inconsistent.`);
    if(!champion.icon.includes(assets.version))errors.push(`${champion.id}: icon is not pinned to asset version.`);
  }
  const localImages=[...champions.map(c=>c.icon),assets.splash,...Object.values(assets.abilities).map(a=>a.icon),...Object.values(assets.spells).map(s=>s.icon),...Object.values(assets.items).filter(i=>i.available).map(i=>i.icon),...assets.shards.map(s=>s.icon),...assets.runeTrees.flatMap(t=>[t.icon,...t.slots.flatMap(s=>s.runes.map(r=>r.icon))])].filter(path=>path.startsWith('/zoe/'));
  for(const image of localImages)try{await access(join(root,...image.slice(1).split('/')));}catch{errors.push(`Missing cached asset ${image}.`);}
  if(errors.length)throw new Error(errors.join('\n'));
  return {champions:champions.length,items:Object.values(assets.items).filter(i=>i.available).length,runes:assets.runeTrees.reduce((n,t)=>n+t.slots.reduce((a,s)=>a+s.runes.length,0),0),cachedAssets:localImages.length,assetVersion:assets.version};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)validateZoeData(process.argv[2]||REPO).then(result=>console.log('Zoe data valid:',JSON.stringify(result))).catch(error=>{console.error(error.message);process.exitCode=1;});
