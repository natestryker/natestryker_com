#!/usr/bin/env node
/** Refresh public Riot metadata. This never supplies or changes recommendations. Node 20+. */
import {readFile,writeFile,mkdir,rename,access,unlink} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve,dirname,join} from 'node:path';
import {emptyMatchup,ROLES} from '../zoe/js/core.mjs';
import {displayAssets} from './zoe-display-assets.mjs';

const REPO=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const ROLE_URL='https://cdn.merakianalytics.com/riot/lol/resources/latest/en-US/champions.json';
const ROLE_NAMES={TOP:'Top',JUNGLE:'Jungle',MIDDLE:'Mid',BOTTOM:'ADC',UTILITY:'Support',SUPPORT:'Support'};
const ALIASES={MonkeyKing:['Wukong','monkey king'],Chogath:["Cho'Gath"],Kaisa:["Kai'Sa"],Khazix:["Kha'Zix"],Velkoz:["Vel'Koz"],RekSai:["Rek'Sai"],Belveth:["Bel'Veth"],Nunu:['Nunu & Willump','Nunu and Willump'],Renata:['Renata Glasc'],DrMundo:['Mundo','Dr. Mundo'],MissFortune:['MF'],TwistedFate:['TF'],JarvanIV:['Jarvan','J4'],AurelionSol:['ASol'],KSante:["K'Sante"]};
const VERIFIED_ROLE_ADDITIONS={Locke:{roles:['Mid'],source:'https://www.youtube.com/watch?v=ynG4T9yLKFs'},Zaahen:{roles:['Top','Jungle'],source:'https://wiki.leagueoflegends.com/en-us/Zaahen'}};
const plain=text=>String(text??'').replace(/<br\s*\/?\s*>/gi,'\n').replace(/<[^>]*>/g,'').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').trim();
async function json(url){const response=await fetch(url,{signal:AbortSignal.timeout(45000)});if(!response.ok)throw new Error(`${response.status}: ${url}`);return response.json();}
async function optionalJSON(file,fallback){try{return JSON.parse(await readFile(file,'utf8'));}catch(error){if(error.code==='ENOENT')return fallback;throw new Error(`Cannot read ${file}: ${error.message}. Restore its backup before refreshing.`);}}
async function atomicJSON(file,value){const temp=file+'.refresh-tmp';await writeFile(temp,JSON.stringify(value,null,2)+'\n');await rename(temp,file);}
async function parallel(values,limit,callback){const remaining=[...values];await Promise.all(Array.from({length:Math.min(limit,remaining.length)},async()=>{while(remaining.length)await callback(remaining.shift());}));}
export function mergeRefreshedMetadata(existingRecords,newChampions) {
  const records=structuredClone(existingRecords||{});
  for(const champion of newChampions)if(!Object.hasOwn(records,champion.id))records[champion.id]=emptyMatchup(champion.id);
  return records;
}
export function preserveHistoricalAssets(previousItems,currentItems) {
  return {...Object.fromEntries(Object.entries(previousItems||{}).map(([id,item])=>[id,{...item,available:false,historical:true}])),...currentItems};
}
export async function refreshZoeData({root=REPO,version:requestedVersion,cacheAssets=true,details=true}={}) {
  const data=join(root,'zoe','data');await mkdir(data,{recursive:true});
  const now=new Date().toISOString(), date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
  const [versions,oldChampions,oldGuide,oldAssets,oldRoles,oldMetadata,oldPresets]=await Promise.all([
    json('https://ddragon.leagueoflegends.com/api/versions.json'),optionalJSON(join(data,'champions.json'),[]),optionalJSON(join(data,'matchups.json'),{schemaVersion:1,matchups:{}}),optionalJSON(join(data,'game-assets.json'),{}),optionalJSON(join(data,'role-mappings.json'),{schemaVersion:1,mappings:{}}),optionalJSON(join(data,'metadata.json'),null),optionalJSON(join(data,'presets.json'),null)
  ]);
  const originalJSON=Object.fromEntries(Object.entries({'champions.json':oldChampions,'matchups.json':oldGuide,'game-assets.json':oldAssets,'role-mappings.json':oldRoles,'metadata.json':oldMetadata}).map(([name,value])=>[name,JSON.stringify(value)]));
  const version=requestedVersion||versions[0];if(!versions.includes(version))throw new Error(`Unknown Data Dragon version ${version}.`);
  const patchVersion=version.split('.').slice(0,2).join('.'), currentPatch=`${Number(version.split('.')[0])+10}.${Number(version.split('.')[1])}`;
  const dd=`https://ddragon.leagueoflegends.com/cdn/${version}`, cd=`https://raw.communitydragon.org/${patchVersion}/plugins/rcp-be-lol-game-data/global/default`;
  const [roster,itemData,runeTrees,spellData,zoe,perks,perkStyles,roles,clientItems]=await Promise.all([
    json(`${dd}/data/en_US/champion.json`),json(`${dd}/data/en_US/item.json`),json(`${dd}/data/en_US/runesReforged.json`),json(`${dd}/data/en_US/summoner.json`),json(`${dd}/data/en_US/champion/Zoe.json`),json(`${cd}/v1/perks.json`),json(`${cd}/v1/perkstyles.json`),json(ROLE_URL).catch(()=>null),json(`${cd}/v1/items.json`)
  ]);
  const cacheQueue=[],cacheWarnings=[];
  const asset=(url,category,name)=>{
    if(!cacheAssets)return url;
    const local=`/zoe/assets/${version}/${category}/${name}`;
    cacheQueue.push({url,local});return local;
  };
  const cdragonURL=path=>cd+path.replace(/^\/lol-game-data\/assets/,'').toLowerCase();
  const mappings=structuredClone(oldRoles.mappings||oldRoles.roles||{});
  const missingRoles=[];
  const champions=Object.values(roster.data).map(ch=>{
    let role=mappings[ch.id];
    if(Array.isArray(role))role={roles:role,primaryRole:role[0],source:'Manually maintained mapping'};
    if(!role){
      const positions=(roles?.[ch.id]?.positions||[]).map(p=>ROLE_NAMES[p]).filter(Boolean);
      const addition=VERIFIED_ROLE_ADDITIONS[ch.id];
      const list=positions.length?positions:addition?.roles||[];
      role={roles:list,primaryRole:list[0]||null,source:positions.length?ROLE_URL:addition?.source||null,verifiedDate:date};
      mappings[ch.id]=role;
    }
    if(!role.roles?.length)missingRoles.push(ch.name);
    return {id:ch.id,key:String(ch.key),name:ch.name,title:ch.title,classes:ch.tags,roles:role.roles||[],primaryRole:role.primaryRole||role.roles?.[0]||null,icon:asset(`${dd}/img/champion/${ch.image.full}`,'champions',ch.image.full),aliases:ALIASES[ch.id]||[]};
  }).sort((a,b)=>a.name.localeCompare(b.name,'en',{sensitivity:'base'}));
  const currentItems={},clientItemMap=new Map(clientItems.map(item=>[String(item.id),item]));
  for(const [id,item] of Object.entries(itemData.data)){
    const client=clientItemMap.get(id);
    // Data Dragon marks some alternate-mode variants as map 11 items; the client
    // visibility flag excludes these variants as well as inaccessible items.
    const available=Boolean(Number(id)<10000&&item.maps?.['11']&&item.gold?.purchasable&&item.inStore!==false&&!item.requiredChampion&&!item.requiredAlly&&!item.hideFromAll&&client?.displayInItemSets&&client?.inStore&&!client.requiredBuffCurrencyName);
    // Keep the full metadata catalog so historical references remain resolvable.
    currentItems[id]={id,name:item.name,description:plain(item.description),gold:{base:item.gold.base,total:item.gold.total,sell:item.gold.sell},icon:available?asset(`${dd}/img/item/${item.image.full}`,'items',item.image.full):`${dd}/img/item/${item.image.full}`,available,maps:item.maps,tags:item.tags,from:item.from||[],into:item.into||[],version};
  }
  const items=preserveHistoricalAssets(oldAssets.items,currentItems);
  for(const tree of runeTrees){
    tree.id=String(tree.id);tree.icon=asset(`https://ddragon.leagueoflegends.com/cdn/img/${tree.icon}`,'runes',`${tree.id}.png`);
    for(const slot of tree.slots)for(const rune of slot.runes){rune.id=String(rune.id);rune.description=plain(rune.longDesc);rune.icon=asset(`https://ddragon.leagueoflegends.com/cdn/img/${rune.icon}`,'runes',`${rune.id}.png`);}
  }
  const shardSlots=perkStyles.styles[0].slots.filter(s=>s.type==='kStatMod');
  if(shardSlots.length!==3)throw new Error('Supplementary source does not provide three stat shard rows. Refresh aborted.');
  const shardIDs=[...new Set(shardSlots.flatMap(slot=>slot.perks))];
  const shards=shardIDs.map(id=>{
    const perk=perks.find(p=>p.id===id);if(!perk)throw new Error(`Missing stat shard ${id}.`);
    return {id:String(id),name:perk.name,description:plain(perk.longDesc),slots:shardSlots.flatMap((slot,index)=>slot.perks.includes(id)?[index]:[]),icon:asset(cdragonURL(perk.iconPath),'shards',`${id}.png`),source:`${cd}/v1/perks.json`};
  });
  const spells=Object.fromEntries(Object.values(spellData.data).filter(s=>s.modes.includes('CLASSIC')).map(s=>[String(s.key),{id:String(s.key),riotId:s.id,name:s.name,description:plain(s.description),icon:asset(`${dd}/img/spell/${s.image.full}`,'spells',s.image.full)}]));
  const z=zoe.data.Zoe;
  const abilities={passive:{name:z.passive.name,description:plain(z.passive.description),icon:asset(`${dd}/img/passive/${z.passive.image.full}`,'abilities',z.passive.image.full)}};
  z.spells.forEach((spell,index)=>{abilities[['Q','W','E','R'][index]]={name:spell.name,description:plain(spell.description),icon:asset(`${dd}/img/spell/${spell.image.full}`,'abilities',spell.image.full)};});
  const championAbilities={...oldAssets.championAbilities,Zoe:abilities};
  if(details)await parallel(champions.filter(c=>c.id!=='Zoe'),8,async champion=>{
    const info=(await json(`${dd}/data/en_US/champion/${champion.id}.json`)).data[champion.id];
    const abilityData={passive:{name:info.passive.name,description:plain(info.passive.description),icon:`${dd}/img/passive/${info.passive.image.full}`}};
    info.spells.forEach((spell,index)=>{abilityData[['Q','W','E','R'][index]]={name:spell.name,description:plain(spell.description),icon:`${dd}/img/spell/${spell.image.full}`};});
    championAbilities[champion.id]=abilityData;
  });
  const splash=asset('https://ddragon.leagueoflegends.com/cdn/img/champion/splash/Zoe_0.jpg','art','Zoe_0.jpg');
  if(cacheAssets){
    const unique=[...new Map(cacheQueue.map(entry=>[entry.local,entry])).values()];
    await parallel(unique,10,async({url,local})=>{
      const file=join(root,...local.slice(1).split('/'));
      try{await access(file);return;}catch{}
      await mkdir(dirname(file),{recursive:true});
      for(let attempt=0;attempt<3;attempt++)try{
        const response=await fetch(url,{signal:AbortSignal.timeout(30000)});if(!response.ok)throw new Error(`HTTP ${response.status}`);
        if(!response.headers.get('content-type')?.startsWith('image/'))throw new Error('Not an image');
        const bytes=Buffer.from(await response.arrayBuffer());await writeFile(file,bytes);return;
      }catch(error){if(attempt===2)cacheWarnings.push(`${url}: ${error.message}`);}
    });
    if(cacheWarnings.length)throw new Error(`Asset cache incomplete; public data was not replaced.\n${cacheWarnings.join('\n')}`);
  }
  const metadata=oldMetadata||{schemaVersion:1,author:{name:'Nate Stryker',introduction:'Master-tier Zoe player. These matchup assessments come from my own experience.',peakRank:'694 LP Master',historicalRankings:'#50 worldwide · #2 North America on League of Graphs (historical)'},guideTargetPatch:currentPatch,lastUpdated:date};
  // Refreshing assets does not change the authored target patch, last guide update, or reviews.
  metadata.currentPatch=currentPatch;metadata.assetVersion=version;metadata.lastGameDataRefresh=now;
  const oldIDs=new Set(oldChampions.map(c=>c.id));
  const addedChampions=champions.filter(c=>!oldIDs.has(c.id)).map(c=>c.id);
  const changedItems=Object.keys(items).filter(id=>oldAssets.items?.[id]&&JSON.stringify({...oldAssets.items[id],icon:null,version:null})!==JSON.stringify({...items[id],icon:null,version:null}));
  const removedItems=Object.keys(oldAssets.items||{}).filter(id=>oldAssets.items[id].available&&!items[id]?.available);
  const runeSignature=trees=>JSON.stringify((trees||[]).map(tree=>({id:tree.id,slots:tree.slots.map(s=>s.runes.map(r=>[r.id,r.description]))})));
  const runesChanged=Boolean(oldAssets.runeTrees&&runeSignature(oldAssets.runeTrees)!==runeSignature(runeTrees));
  const suggestedReviews=Object.values(oldGuide.matchups).filter(record=>{
    const ids=[...(record.startingItemSets||[]).flatMap(s=>s.items||[]),...(record.builds||[]).flatMap(b=>['items','components','boots','situationalItems'].flatMap(k=>b[k]||[])),...(record.situationalItems||[])].map(i=>String(i.itemId));
    return ids.some(id=>changedItems.includes(id))||runesChanged&&record.runePages?.length;
  }).map(record=>record.championId);
  const report={date:now,previousAssetVersion:oldAssets.version||null,assetVersion:version,currentPatch,championCount:champions.length,addedChampions,removedItems,changedItems,runesChanged,suggestedReviews,missingRoleMappings:missingRoles,preservedAuthoredRecords:Object.keys(oldGuide.matchups).length,note:'Review suggestions only. Matchup recommendations, review flags, reviews, manual role mappings, target patch, and guide update date are unchanged.'};
  const assets={schemaVersion:1,version,verifiedDate:date,sources:{riot:'https://developer.riotgames.com/docs/lol',dataDragon:dd,statShards:`${cd}/v1/perks.json`,shardSlots:`${cd}/v1/perkstyles.json`,itemVisibility:`${cd}/v1/items.json`},items,runeTrees,shards,spells,abilities,championAbilities,splash};
  // Metadata fetch and cache must complete before any existing JSON is replaced.
  const values={'champions.json':champions,'matchups.json':{...oldGuide,schemaVersion:1,matchups:mergeRefreshedMetadata(oldGuide.matchups,champions)},'game-assets.json':assets,'role-mappings.json':{schemaVersion:1,mappings,source:ROLE_URL,sourceNote:'Editable positions from Meraki plus individually sourced additions. Roles are separate from Riot champion classes. Existing manual mappings are preserved.',lastRefresh:now},'metadata.json':metadata};
  values['display-assets.json']=displayAssets(assets);
  if(!oldPresets)values['presets.json']={schemaVersion:1,presets:[]};
  values['refresh-report.json']=report;
  const previous=Object.fromEntries(await Promise.all(Object.keys(values).map(async name=>[name,await optionalJSON(join(data,name),null)])));
  for(const [name,serialized] of Object.entries(originalJSON))if(previous[name]!==null&&JSON.stringify(previous[name])!==serialized)throw new Error(`${name} changed while game data was downloading. Nothing was replaced. Save/export your editor draft, then run refresh again.`);
  const backupDirectory=join(root,'.zoe-local','refresh-backups');await mkdir(backupDirectory,{recursive:true});
  await atomicJSON(join(backupDirectory,`before-refresh-${now.replaceAll(':','-').replaceAll('.','-')}.json`),{schemaVersion:1,files:previous});
  const written=[];
  try{for(const [name,value] of Object.entries(values)){await atomicJSON(join(data,name),value);written.push(name);}}
  catch(error){
    const failures=[];
    for(const name of written)try{if(previous[name]===null)await unlink(join(data,name));else await atomicJSON(join(data,name),previous[name]);}catch(restoreError){failures.push(`${name}: ${restoreError.message}`);}
    throw new Error(`Refresh save failed; previous data restored${failures.length?' except '+failures.join('; '):''}. Backup: ${backupDirectory}. ${error.message}`);
  }
  console.log(`Refreshed ${champions.length} champions; pinned assets ${version} (game patch ${currentPatch}).`);
  console.log(`New champions: ${addedChampions.join(', ')||'none'}. Removed/unavailable items: ${removedItems.length}. Changed items: ${changedItems.length}.`);
  console.log(`Suggested reviews: ${suggestedReviews.join(', ')||'none'}. Missing role mappings: ${missingRoles.join(', ')||'none'}.`);
  console.log(report.note);
  return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const args=process.argv.slice(2),value=key=>{const i=args.indexOf(key);return i<0?undefined:args[i+1];};
  refreshZoeData({root:value('--root')||REPO,version:value('--version'),cacheAssets:!args.includes('--no-cache'),details:!args.includes('--no-champion-abilities')}).catch(error=>{console.error(`Refresh failed: ${error.message}`);process.exitCode=1;});
}
