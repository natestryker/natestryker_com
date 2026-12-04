import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {TIERS,ROLES,emptyMatchup,hasAuthoredContent,completionStatus,normalizeSearch,filterChampions,validateAbilityOrder,validateRunePage,validateRecord,validateGuide,parseCSV,exportCSV,mergeCSV} from '../zoe/js/core.mjs';
import {mergeRefreshedMetadata,preserveHistoricalAssets} from './refresh-zoe-data.mjs';
import {validateZoeData} from './validate-zoe-data.mjs';
const load=name=>readFile(new URL(`../zoe/data/${name}.json`,import.meta.url),'utf8').then(JSON.parse);
const [champions,guide,assets,presets]=await Promise.all(['champions','matchups','game-assets','presets'].map(load));

test('downloaded roster has unique stable Riot IDs, sorted names, pinned icons, and every canonical record',()=>{
  assert.ok(champions.length>0);assert.equal(new Set(champions.map(c=>c.id)).size,champions.length);
  assert.deepEqual([...champions].sort((a,b)=>a.name.localeCompare(b.name,'en',{sensitivity:'base'})),champions);
  for(const champion of champions){assert.ok(guide.matchups[champion.id]);assert.equal(guide.matchups[champion.id].championId,champion.id);assert.ok(champion.icon.includes(assets.version));assert.ok(champion.roles.length);assert.ok(champion.roles.every(role=>ROLES.includes(role)));}
});
test('all initial recommendations are blank; Zoe ranked mirror is explicitly N/A',()=>{
  for(const champion of champions)assert.equal(hasAuthoredContent(emptyMatchup(champion.id)),false,champion.id);
  assert.deepEqual(emptyMatchup('Zoe').ratings,{overall:'na',laning:'na',outOfLane:'na'});
});
test('punctuation, diacritics, case, partial names and aliases search correctly',()=>{
  assert.equal(normalizeSearch("K'Šanté"),'ksante');
  for(const [query,id] of [["kaisa",'Kaisa'],['CHO GATH','Chogath'],['wukong','MonkeyKing'],['mf','MissFortune'],['nunu and will','Nunu']])assert.ok(filterChampions(champions,guide,{search:query}).some(c=>c.id===id),query);
});
test('role and name filters work simultaneously and multi-role champions appear in each role',()=>{
  const multi=champions.find(c=>c.roles.length>1);assert.ok(multi);
  for(const role of multi.roles)assert.ok(filterChampions(champions,guide,{search:multi.name,role}).some(c=>c.id===multi.id));
  const syndra=champions.find(c=>c.id==='Syndra'),excludedRole=ROLES.find(role=>!syndra.roles.includes(role));
  if(excludedRole)assert.deepEqual(filterChampions(champions,guide,{search:'Syndra',role:excludedRole}),[]);
});
test('all fifteen tiers sort correctly in both directions and unrated is always last',()=>{
  const roster=[...TIERS.map((tier,index)=>({id:String(index),name:String(index).padStart(2,'0'),roles:['Mid']})),{id:'unrated',name:'AAA',roles:['Mid']}];
  const records=Object.fromEntries(roster.map((c,index)=>{const r=emptyMatchup(c.id);r.ratings.overall=TIERS[index]||null;return[c.id,r];}));
  assert.deepEqual(filterChampions(roster,records,{sort:'most-favorable'}).map(c=>records[c.id].ratings.overall),[...TIERS,null]);
  assert.deepEqual(filterChampions(roster,records,{sort:'least-favorable'}).map(c=>records[c.id].ratings.overall),[...TIERS].reverse().concat(null));
});
test('three ratings are independent and N/A is separate from unrated',()=>{
  const r=emptyMatchup('Ahri');r.ratings.laning='S+';r.ratings.outOfLane='D-';assert.equal(r.ratings.overall,null);
  assert.deepEqual(validateRecord(r,assets),[]);r.ratings.laning='na';assert.deepEqual(validateRecord(r,assets),[]);
});
test('completion detects content while manual completion never requires optional sections',()=>{
  const r=emptyMatchup('Ahri');assert.equal(completionStatus(r),'unstarted');r.quickTip='Authored text';assert.equal(completionStatus(r),'in-progress');r.status='completed';r.quickTip='';assert.equal(completionStatus(r),'completed');
});
test('Zoe ability allocations reject early ultimates and impossible rank counts',()=>{
  assert.ok(validateAbilityOrder(['R',null,null,null,null,null]).length);
  assert.ok(validateAbilityOrder(['Q','Q',null,null,null,null]).length);
  assert.ok(validateAbilityOrder(['Q',null,'Q','Q',null,null]).length);
  assert.deepEqual(validateAbilityOrder(['Q','E','Q','W','Q','R'],['Q','E','W']),[]);
  assert.deepEqual(validateAbilityOrder([null,null,null,null,null,null],[]),[]);
  assert.ok(validateAbilityOrder([null,null,null,null,null,null],['Q','Q','W']).length);
});
const primary=assets.runeTrees[0], secondary=assets.runeTrees[1];
const legalRunePage=()=>({id:'test',name:'Test',primaryTreeId:primary.id,keystoneId:primary.slots[0].runes[0].id,primaryRuneIds:primary.slots.slice(1).map(s=>s.runes[0].id),secondaryTreeId:secondary.id,secondaryRuneIds:secondary.slots.slice(1,3).map(s=>s.runes[0].id),shardIds:[0,1,2].map(slot=>assets.shards.find(s=>s.slots.includes(slot)).id)});
test('runes enforce tree, row, secondary row and current shard restrictions',()=>{
  const page=legalRunePage();assert.deepEqual(validateRunePage(page,assets),[]);
  page.secondaryRuneIds=[secondary.slots[1].runes[0].id,secondary.slots[1].runes[1].id];assert.ok(validateRunePage(page,assets).length);
  page.secondaryTreeId=primary.id;assert.ok(validateRunePage(page,assets).length);
  const invalid=legalRunePage();invalid.shardIds[2]=assets.shards.find(s=>!s.slots.includes(2)).id;assert.ok(validateRunePage(invalid,assets).length);
});
test('item catalog excludes alternate-mode variants and inaccessible items from new selections',()=>{
  for(const item of Object.values(assets.items).filter(i=>i.available)){assert.ok(+item.id<10000);assert.ok(item.maps['11']);assert.ok(item.icon.includes(assets.version));}
  assert.equal(assets.items['322065']?.available,false);
});
test('refresh adds only new empty records and preserves every authored field and review',()=>{
  const ahri=emptyMatchup('Ahri');ahri.notes='Unique notes';ahri.ratings.overall='C-';ahri.lastReviewedPatch='25.24';ahri.needsReview=true;ahri.builds=[{name:'Author build',items:[{itemId:'1001',quantity:1}]}];
  const previous={Ahri:ahri},result=mergeRefreshedMetadata(previous,[{id:'Ahri'},{id:'NewChampion'}]);
  assert.deepEqual(result.Ahri,ahri);assert.deepEqual(previous,{Ahri:ahri});assert.equal(hasAuthoredContent(result.NewChampion),false);
});
test('removed items keep historical metadata without remaining selectable',()=>{
  const old={'1':{id:'1',name:'Old item',icon:'/cached/1.png',available:true}},fresh={'2':{id:'2',name:'New item',available:true}};
  const merged=preserveHistoricalAssets(old,fresh);assert.equal(merged['1'].name,'Old item');assert.equal(merged['1'].available,false);assert.equal(merged['1'].historical,true);assert.equal(merged['2'].available,true);assert.equal(old['1'].available,true);
});
test('JSON round trip preserves the complete nested authored dataset',()=>{
  const record=emptyMatchup('Ahri');record.runePages=[legalRunePage()];record.notes='Unicode α, 日本語\n**bold**';record.builds=[{id:'build',name:'My path',items:[{itemId:'1001',quantity:2}],components:[],boots:[],situationalItems:[]}];
  assert.deepEqual(JSON.parse(JSON.stringify(record)),record);assert.deepEqual(validateRecord(record,assets),[]);
});
test('CSV quotes, commas, Unicode and multiline notes round trip without dropping nested content',()=>{
  const records={Ahri:emptyMatchup('Ahri')};records.Ahri.notes='First, "quoted" line\n日本語';records.Ahri.builds=[{name:'Keep me',items:[]}];
  const roster=[champions.find(c=>c.id==='Ahri')], csv=exportCSV(roster,records),rows=parseCSV(csv);
  assert.equal(rows[0].notes,records.Ahri.notes);rows[0].overall='A+';
  const merged=mergeCSV(rows,records,roster);assert.deepEqual(merged.errors,[]);assert.equal(merged.records.Ahri.ratings.overall,'A+');assert.deepEqual(merged.records.Ahri.builds,records.Ahri.builds);assert.equal(records.Ahri.ratings.overall,null);
});
test('CSV missing columns preserve fields, empty cells intentionally clear, invalid IDs and tiers reject',()=>{
  const records={Ahri:emptyMatchup('Ahri')};records.Ahri.notes='Keep';records.Ahri.quickTip='Clear';const roster=[{id:'Ahri'}];
  const result=mergeCSV('championId,quickTip\r\nAhri,""',records,roster);assert.equal(result.records.Ahri.notes,'Keep');assert.equal(result.records.Ahri.quickTip,'');
  assert.ok(mergeCSV('championId,overall\nAhri,X',records,roster).errors.length);assert.ok(mergeCSV('championId,overall\nUnknown,S+',records,roster).errors.length);
  assert.throws(()=>parseCSV('championId,notes\nAhri,"unclosed'));
});
test('presets are copied for overrides and invalid preset links are caught',()=>{
  const r=emptyMatchup('Ahri'),preset={id:'p1',type:'runePages',name:'My runes',configuration:[legalRunePage()]};r.runePages=structuredClone(preset.configuration);r.runePages[0].name='Override';assert.notEqual(preset.configuration[0].name,'Override');
  r.presetReferences={runePages:'missing'};assert.ok(validateGuide({schemaVersion:1,champions:[{id:'Ahri'}],matchups:{Ahri:r},presets:[preset]},assets).some(e=>e.includes('preset reference')));
});
test('malformed imports return validation errors instead of throwing',()=>{
  const r=emptyMatchup('Ahri');r.builds={invalid:1};r.runePages=[null];r.startingItemSets=[null];r.abilityOrder.alternatives={};assert.ok(validateRecord(r,assets).length);
  assert.ok(validateGuide({schemaVersion:999,champions:{},matchups:{Ahri:null},presets:{}},assets).length);
});
test('hostile JSON types in every nested recommendation and preset cannot crash validation',()=>{
  const values=[null,true,0,'',[],{}, {toString:null}];
  for(const field of Object.keys(emptyMatchup('Ahri')))for(const value of values){const r=emptyMatchup('Ahri');r[field]=value;assert.doesNotThrow(()=>validateRecord(r,assets),field);}
  for(const collection of ['runePages','summonerSpellSets','startingItemSets','builds'])for(const value of values){const r=emptyMatchup('Ahri');r[collection]=[value];assert.doesNotThrow(()=>validateRecord(r,assets),collection);}
  for(const field of Object.keys(legalRunePage()))for(const value of values){const r=emptyMatchup('Ahri'),page=legalRunePage();page[field]=value;r.runePages=[page];assert.doesNotThrow(()=>validateRecord(r,assets),field);}
  const r=emptyMatchup('Ahri');r.builds=[{items:[{itemId:{toString:null},quantity:1}]}];assert.ok(validateRecord(r,assets).length);
  const malformed={schemaVersion:1,champions:[null,{},[]],matchups:{Ahri:r},presets:[{id:{toString:null},type:{toString:null},name:{toString:null}}]};assert.doesNotThrow(()=>validateGuide(malformed,assets));assert.ok(validateGuide(malformed,assets).length);
});
test('partly unspecified skill orders cannot hide impossible known allocations',()=>{
  assert.ok(validateAbilityOrder([null,'Q','Q','Q',null,null]).length);
  assert.ok(validateAbilityOrder([null,null,null,null,'R',null]).length);
  assert.deepEqual(validateAbilityOrder([null,null,'Q',null,'Q',null]),[]);
});
test('all local game metadata and cached official image files validate',async()=>{const report=await validateZoeData();assert.equal(report.champions,champions.length);assert.equal(report.assetVersion,assets.version);assert.ok(report.cachedAssets>champions.length);});
