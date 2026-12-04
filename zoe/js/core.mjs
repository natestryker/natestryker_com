/** Shared, dependency-free guide logic. All recommendations are author supplied. */
export const SCHEMA_VERSION = 1;
export const TIERS = ['S+','S','S-','A+','A','A-','B+','B','B-','C+','C','C-','D+','D','D-'];
export const ROLES = ['Top','Jungle','Mid','ADC','Support'];
export const RATING_FIELDS = ['overall','laning','outOfLane'];
export const PRESET_FIELDS = ['runePages','builds','startingItemSets','summonerSpellSets','abilityOrder'];
export function emptyMatchup(championId) {
  return {championId,ratings:{overall:championId==='Zoe'?'na':null,laning:championId==='Zoe'?'na':null,outOfLane:championId==='Zoe'?'na':null},runePages:[],summonerSpellSets:[],startingItemSets:[],builds:[],situationalItems:[],abilityOrder:{levels:[null,null,null,null,null,null],maxOrder:[],alternatives:[]},quickTip:'',notes:'',roleOverrides:{},presetReferences:{},lastReviewedPatch:null,lastModified:null,status:'unstarted',needsReview:false};
}
export const normalizeSearch = value => String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function hasAuthoredContent(record={}) {
  return RATING_FIELDS.some(key=>TIERS.includes(record.ratings?.[key])) || Boolean(record.quickTip?.trim()||record.notes?.trim()||record.lastReviewedPatch) || ['runePages','summonerSpellSets','startingItemSets','builds','situationalItems'].some(key=>record[key]?.length) || record.abilityOrder?.levels?.some(Boolean) || Boolean(record.abilityOrder?.maxOrder?.length) || Boolean(record.abilityOrder?.alternatives?.length);
}
export const completionStatus = record => record?.status==='completed'?'completed':hasAuthoredContent(record)?'in-progress':record?.status==='in-progress'?'in-progress':'unstarted';
export const isRated = record => TIERS.includes(record?.ratings?.overall);
export function filterChampions(champions,matchups,options={}) {
  const records=matchups?.matchups||matchups||{};
  const query=normalizeSearch(options.search??options.query??'');
  const role=options.role||'All', status=options.status||options.filter||'all';
  let found=champions.filter(ch=>{
    const r=records[ch.id]||emptyMatchup(ch.id);
    if(role!=='All'&&!ch.roles?.includes(role))return false;
    if(query&&!([ch.id,ch.name,...(ch.aliases||[])].some(n=>normalizeSearch(n).includes(query))))return false;
    if(options.tier&&options.tier!=='all'&&r.ratings?.[options.rating||'overall']!==options.tier)return false;
    if(status==='rated'&&!isRated(r)||status==='unrated'&&isRated(r)||status==='completed'&&completionStatus(r)!=='completed'||(status==='review'||status==='needs-review')&&!r.needsReview)return false;
    if(['unstarted','in-progress'].includes(status)&&completionStatus(r)!==status)return false;
    return true;
  });
  const sort=options.sort||'az';
  const rating=sort.includes('laning')?'laning':sort.includes('out')?'outOfLane':options.rating||'overall';
  const descending=['za','z-a','alphabetical-desc'].includes(sort);
  found.sort((a,b)=>{
    const ar=records[a.id],br=records[b.id];
    if(sort.includes('recent')||sort==='updated')return String(br?.lastModified||'').localeCompare(String(ar?.lastModified||''))||a.name.localeCompare(b.name);
    if(/favorable|best|worst|rating/.test(sort)){
      const ai=TIERS.indexOf(ar?.ratings?.[rating]),bi=TIERS.indexOf(br?.ratings?.[rating]);
      if(ai===-1&&bi!==-1)return 1;if(bi===-1&&ai!==-1)return -1;
      const least=/least|worst|desc/.test(sort);if(ai!==bi)return least?bi-ai:ai-bi;
    }
    return (descending?-1:1)*a.name.localeCompare(b.name,'en',{sensitivity:'base'});
  });
  return found;
}
export function validateAbilityOrder(levels,maxOrder=[]) {
  const errors=[];
  if(!Array.isArray(levels)||levels.length!==6)return ['Ability order must contain exactly six levels.'];
  const counts={Q:0,W:0,E:0,R:0};
  levels.forEach((ability,index)=>{
    if(ability===null||ability==='')return;
    if(!Object.hasOwn(counts,ability)){errors.push(`Level ${index+1}: unknown ability.`);return;}
    counts[ability]++;
    if(ability==='R'&&index<5)errors.push('Portal Jump can first be learned at level 6.');
    if(ability!=='R'&&counts[ability]>Math.ceil((index+1)/2))errors.push(`${ability} has too many ranks at level ${index+1}.`);
  });
  if(!Array.isArray(maxOrder)||maxOrder.length&& (maxOrder.length!==3||new Set(maxOrder).size!==3||maxOrder.some(x=>!['Q','W','E'].includes(x))))errors.push('Max order must be empty or a permutation of Q, W, E.');
  return errors;
}
function runeID(value){return typeof value==='string'||typeof value==='number'?String(value):'';}
const isObject=value=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
const label=value=>typeof value==='string'||typeof value==='number'?String(value):'(invalid value)';
export function validateRunePage(page,assets={}) {
  const errors=[],trees=assets.runeTrees||[];
  if(!page||typeof page!=='object'||Array.isArray(page))return ['Rune page must be an object.'];
  const primary=trees.find(t=>runeID(t.id)===runeID(page.primaryTreeId)),secondary=trees.find(t=>runeID(t.id)===runeID(page.secondaryTreeId));
  if(!primary||!secondary)return ['Choose a valid primary and secondary rune tree.'];
  if(runeID(primary.id)===runeID(secondary.id))errors.push('Primary and secondary rune trees must differ.');
  if(!primary.slots[0].runes.some(r=>runeID(r.id)===runeID(page.keystoneId)))errors.push('Choose a keystone from the primary tree.');
  if(!Array.isArray(page.primaryRuneIds)||page.primaryRuneIds.length!==3)errors.push('Choose three primary minor runes.');
  else page.primaryRuneIds.forEach((id,index)=>{if(!primary.slots[index+1]?.runes.some(r=>runeID(r.id)===runeID(id)))errors.push(`Invalid primary rune in row ${index+1}.`);});
  const secondarySlots=(Array.isArray(page.secondaryRuneIds)?page.secondaryRuneIds:[]).map(id=>secondary.slots.findIndex((slot,index)=>index>0&&slot.runes.some(r=>runeID(r.id)===runeID(id))));
  if(secondarySlots.length!==2||secondarySlots.some(i=>i<1)||new Set(secondarySlots).size!==2)errors.push('Choose two secondary runes from different minor rows.');
  if(!Array.isArray(page.shardIds)||page.shardIds.length!==3)errors.push('Choose three stat shards.');
  else page.shardIds.forEach((id,index)=>{if(!assets.shards?.some(s=>runeID(s.id)===runeID(id)&&s.slots.includes(index)))errors.push(`Invalid stat shard in row ${index+1}.`);});
  return errors;
}
export function validateRecord(record,assets={}) {
  const errors=[];
  if(!record||typeof record!=='object'||Array.isArray(record))return ['Matchup must be an object.'];
  if(typeof record.championId!=='string'||!record.championId)errors.push('Champion ID is required.');
  if(!isObject(record.ratings))errors.push('Three ratings are required.');
  RATING_FIELDS.forEach(key=>{if(record.ratings?.[key]!==null&&record.ratings?.[key]!=='na'&&!TIERS.includes(record.ratings?.[key]))errors.push(`Invalid ${key} tier.`);});
  if(!['unstarted','in-progress','completed'].includes(record.status))errors.push('Invalid completion status.');
  if(typeof record.needsReview!=='boolean')errors.push('Needs Review must be true or false.');
  for(const key of ['quickTip','notes'])if(typeof record[key]!=='string')errors.push(`${key} must be text.`);
  for(const key of ['lastReviewedPatch','lastModified'])if(record[key]!==null&&typeof record[key]!=='string')errors.push(`${key} must be text or null.`);
  if(!isObject(record.roleOverrides))errors.push('Role overrides must be an object.');
  if(record.presetReferences!==undefined&&!isObject(record.presetReferences))errors.push('Preset references must be an object.');
  for(const key of ['runePages','summonerSpellSets','startingItemSets','builds','situationalItems'])if(!Array.isArray(record[key]))errors.push(`${key} must be an array.`);
  for(const key of ['runePages','summonerSpellSets','startingItemSets','builds'])for(const configuration of Array.isArray(record[key])?record[key]:[]){
    if(!isObject(configuration))continue;
    for(const field of ['id','name','explanation','conditions'])if(configuration[field]!==undefined&&typeof configuration[field]!=='string')errors.push(`${key}: ${field} must be text.`);
    for(const field of ['primary','primaryRecommendation'])if(configuration[field]!==undefined&&typeof configuration[field]!=='boolean')errors.push(`${key}: ${field} must be true or false.`);
  }
  const list=key=>Array.isArray(record[key])?record[key]:[];
  if(!record.abilityOrder||typeof record.abilityOrder!=='object')errors.push('Ability order is required.');
  else {
    errors.push(...validateAbilityOrder(record.abilityOrder.levels,record.abilityOrder.maxOrder));
    if(!Array.isArray(record.abilityOrder.alternatives))errors.push('Alternative ability orders must be an array.');
    else for(const order of record.abilityOrder.alternatives)errors.push(...validateAbilityOrder(order?.levels,order?.maxOrder));
  }
  for(const field of ['runePages','startingItemSets','summonerSpellSets','builds'])for(const entry of list(field)){
    if(!isObject(entry)){errors.push(`${field} entries must be objects.`);continue;}
    for(const key of ['id','name','explanation','conditions'])if(entry[key]!==undefined&&typeof entry[key]!=='string')errors.push(`${field} ${key} must be text.`);
    for(const key of ['primary','primaryRecommendation'])if(entry[key]!==undefined&&typeof entry[key]!=='boolean')errors.push(`${field} ${key} must be true or false.`);
  }
  if(assets.runeTrees)for(const page of list('runePages'))errors.push(...validateRunePage(page,assets).map(e=>`${page?.name?label(page.name):'Rune page'}: ${e}`));
  for(const set of list('summonerSpellSets')) {
    if(!set||typeof set!=='object'){errors.push('Spell sets must be objects.');continue;}
    if(!Array.isArray(set.spellIds)||set.spellIds.length!==2||set.spellIds.some(id=>typeof id!=='string')||new Set(set.spellIds).size!==2)errors.push('Summoner spell sets require two different string spell IDs.');
    else if(assets.spells&&set.spellIds.some(id=>!Object.hasOwn(assets.spells,id)))errors.push('Unknown summoner spell.');
  }
  const checkItem=item=>{
    if(!item||typeof item.itemId!=='string'||!item.itemId)errors.push('Item references require a string itemId.');
    if(!Number.isInteger(item?.quantity)||item.quantity<1||item.quantity>99)errors.push('Item quantities must be whole numbers from 1 to 99.');
    if(item?.stage!==undefined&&typeof item.stage!=='string')errors.push('Item stage must be text.');
    if(assets.items&&(typeof item?.itemId!=='string'||!Object.hasOwn(assets.items,item.itemId)))errors.push(`Unknown item ${label(item?.itemId)}. Refresh or restore the historical asset record.`);
  };
  for(const set of list('startingItemSets'))if(!set||!Array.isArray(set.items))errors.push('Starting item sets need an items array.');else for(const item of set.items)checkItem(item);
  for(const build of list('builds')){
    if(!build||typeof build!=='object'){errors.push('Builds must be objects.');continue;}
    for(const field of ['items','components','boots','situationalItems']) {
    if(build[field]!==undefined&&!Array.isArray(build[field]))errors.push(`Build ${field} must be an array.`);
    else for(const item of build[field]||[])checkItem(item);
    }
  }
  for(const item of list('situationalItems'))checkItem(item);
  return errors;
}
export function validateGuide(bundle,assets) {
  const errors=[];
  if(!bundle||typeof bundle!=='object')return ['Guide must be an object.'];
  if(bundle.schemaVersion!==SCHEMA_VERSION)errors.push(`Unsupported schema version; expected ${SCHEMA_VERSION}.`);
  if(isObject(bundle.matchups)&&Object.hasOwn(bundle.matchups,'matchups')&&bundle.matchups.schemaVersion!==SCHEMA_VERSION)errors.push('Unsupported matchup schema version.');
  if(isObject(bundle.presets)&&Object.hasOwn(bundle.presets,'presets')&&bundle.presets.schemaVersion!==SCHEMA_VERSION)errors.push('Unsupported preset schema version.');
  const champions=Array.isArray(bundle.champions)?bundle.champions:[], records=bundle.matchups?.matchups||bundle.matchups;
  if(!Array.isArray(champions)||!champions.length)errors.push('Champion database is missing.');
  if(!records||typeof records!=='object'||Array.isArray(records))return [...errors,'Matchup map is missing.'];
  const ids=new Set();
  for(const champion of champions)if(!isObject(champion)||typeof champion.id!=='string'||!champion.id)errors.push('Champions require nonempty string IDs.');else if(ids.has(champion.id))errors.push(`Duplicate champion ID ${champion.id}.`);else ids.add(champion.id);
  for(const [id,record] of Object.entries(records)) {
    if(!ids.has(id))errors.push(`Unknown champion ID ${id}.`);
    if(record?.championId!==id)errors.push(`Champion ID mismatch for ${id}.`);
    errors.push(...validateRecord(record,assets).map(e=>`${id}: ${e}`));
  }
  for(const id of ids)if(!records[id])errors.push(`Missing matchup for ${id}.`);
  const presets=bundle.presets?.presets||bundle.presets||[];
  const presetIDs=new Set();
  if(!Array.isArray(presets))errors.push('Presets must be an array.');
  else for(const preset of presets){
    if(!preset||typeof preset!=='object'){errors.push('Preset must be an object.');continue;}
    if(typeof preset.id!=='string'||!preset.id||presetIDs.has(preset.id))errors.push('Preset IDs must be unique nonempty strings.');
    else presetIDs.add(preset.id);
    if(!PRESET_FIELDS.includes(preset.type))errors.push(`Unknown preset type ${label(preset.type)}.`);
    if(typeof preset.name!=='string'||!preset.name||preset.configuration===undefined)errors.push('Presets need a text name and configuration.');
    if(PRESET_FIELDS.includes(preset.type)){
      const trial=emptyMatchup('Preset');trial[preset.type]=preset.configuration;
      errors.push(...validateRecord(trial,assets).map(error=>`Preset ${label(preset.name||preset.id)}: ${error}`));
    }
  }
  for(const [id,record] of Object.entries(records))for(const [field,presetID] of Object.entries(record?.presetReferences||{}))if(!PRESET_FIELDS.includes(field)||typeof presetID!=='string'||!presetIDs.has(presetID)||!Array.isArray(presets)||presets.find(p=>p?.id===presetID)?.type!==field)errors.push(`${id}: invalid preset reference ${label(presetID)}.`);
  return errors;
}
export const CSV_COLUMNS=['championId','championName','overall','laning','outOfLane','quickTip','notes','lastReviewedPatch','status','needsReview'];
export function parseCSV(text) {
  const rows=[];let row=[],field='',quoted=false;
  text=String(text).replace(/^\uFEFF/,'');
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(quoted){if(c==='"'&&text[i+1]==='"'){field+='"';i++;}else if(c==='"')quoted=false;else field+=c;}
    else if(c==='"'){if(field)throw new Error('Unexpected quote in CSV field.');quoted=true;}
    else if(c===','){row.push(field);field='';}
    else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(Boolean))rows.push(row);row=[];field='';}
    else field+=c;
  }
  if(quoted)throw new Error('Unclosed quoted CSV field.');
  row.push(field);if(row.some(Boolean))rows.push(row);
  if(!rows.length)return [];
  const headers=rows.shift();if(new Set(headers).size!==headers.length)throw new Error('CSV contains duplicate columns.');
  if(!headers.includes('championId'))throw new Error('CSV requires a championId column.');
  return rows.map((values,index)=>{if(values.length!==headers.length)throw new Error(`CSV row ${index+2} has an incorrect number of columns.`);return Object.fromEntries(headers.map((h,i)=>[h,values[i]]));});
}
export function exportCSV(champions,matchups) {
  const records=matchups?.matchups||matchups;
  const quote=value=>'"'+String(value??'').replaceAll('"','""')+'"';
  return '\uFEFF'+[CSV_COLUMNS,...champions.map(ch=>{const r=records[ch.id]||emptyMatchup(ch.id);return [ch.id,ch.name,...RATING_FIELDS.map(k=>r.ratings[k]),r.quickTip,r.notes,r.lastReviewedPatch,r.status,r.needsReview];})].map(row=>row.map(quote).join(',')).join('\r\n');
}
/** Preview-only merge. Empty supplied cells intentionally clear fields; omitted columns preserve them. */
export function mergeCSV(rows,matchups,champions) {
  if(typeof rows==='string')rows=parseCSV(rows);
  const wrapper=Boolean(matchups?.matchups), records=structuredClone(wrapper?matchups.matchups:matchups),errors=[],changes=[],seen=new Set();
  const ids=new Set(champions.map(c=>c.id));
  for(const row of rows) {
    const id=row.championId;
    if(!ids.has(id)||!records[id]){errors.push(`Unknown champion ID ${id}.`);continue;}
    if(seen.has(id)){errors.push(`Duplicate champion ID ${id}.`);continue;}seen.add(id);
    const r=records[id], changed=[];
    for(const key of RATING_FIELDS)if(Object.hasOwn(row,key)){
      const value=row[key].trim()||null;
      if(value!==null&&value!=='na'&&!TIERS.includes(value)){errors.push(`${id}: invalid ${key} tier.`);continue;}
      if(r.ratings[key]!==value){r.ratings[key]=value;changed.push(key);}
    }
    for(const key of ['quickTip','notes','lastReviewedPatch','status','needsReview'])if(Object.hasOwn(row,key)){
      let value=row[key];
      if(key==='status'&&!['unstarted','in-progress','completed'].includes(value)){errors.push(`${id}: invalid status.`);continue;}
      if(key==='needsReview'){if(!['true','false','1','0',''].includes(value.toLowerCase())){errors.push(`${id}: invalid Needs Review value.`);continue;}value=['true','1'].includes(value.toLowerCase());}
      if(key==='lastReviewedPatch')value=value||null;
      if(r[key]!==value){r[key]=value;changed.push(key);}
    }
    if(changed.length){r.lastModified=new Date().toISOString();changes.push({championId:id,fields:changed});}
  }
  return {matchups:wrapper?{...matchups,matchups:records}:records,records,changes,errors};
}
