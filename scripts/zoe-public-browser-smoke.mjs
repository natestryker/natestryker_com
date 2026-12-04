// Optional real-browser verification. Start the local Zoe server first.
// node scripts/zoe-public-browser-smoke.mjs [http://127.0.0.1:4173]
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBrowser} from './zoe-browser-helper.mjs';
const base=process.argv[2] || 'http://127.0.0.1:4173';
const champions=JSON.parse(await readFile(new URL('../zoe/data/champions.json',import.meta.url),'utf8')),championCount=champions.length;
const records=JSON.parse(await readFile(new URL('../zoe/data/matchups.json',import.meta.url),'utf8')).matchups;
const {hasAuthoredContent}=await import('../zoe/js/core.mjs');
const patchCount=JSON.parse(await readFile(new URL('../zoe/data/patch-history.json',import.meta.url),'utf8')).entries.length;
const browser=await createBrowser(base);
const {command,evaluate,until,navigate,input,change,click,screenshot,errors,badResponses}=browser;
try {
  await navigate('/zoe/',"document.querySelector('#home-content')?.hidden===false");
  assert.equal(await evaluate("performance.getEntriesByType('resource').some(r=>r.name.includes('/game-assets.json')||r.name.includes('/presets.json'))"),false,'Homepage must not download the full recommendation catalog');
  assert.equal(await evaluate("document.querySelectorAll('.creator-card').length"),3);
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.creator-card')].map(a=>a.href)"),['https://www.youtube.com/@zoebf_kr','https://www.youtube.com/@witt123-y7r','https://www.youtube.com/@Detentionlol']);
  assert.equal(await evaluate("document.querySelectorAll('#recent-patches>.patch-entry').length"),5);
  await until("document.querySelector('#hero-art').complete&&document.querySelector('#hero-art').naturalWidth>0");
  await screenshot('zoe-home-desktop.png');
  await navigate('/zoe/matchups/',"document.querySelectorAll('.champion-row').length>0");
  assert.equal(await evaluate("performance.getEntriesByType('resource').some(r=>r.name.includes('/game-assets.json'))"),false,'List browsing must not download recommendation details');
  await evaluate("window.qaRow=document.querySelector('[data-champion=Ahri]');window.qaFetch=window.fetch;window.qaFailOnce=true;window.fetch=(...args)=>{if(String(args[0]).includes('/game-assets.json')&&window.qaFailOnce){window.qaFailOnce=false;return Promise.resolve(new Response('',{status:503}));}return window.qaFetch(...args);}");
  await click('[data-champion=Ahri]');await until("document.querySelector('#load-status').textContent.includes('(503)')");
  assert.equal(await evaluate("document.querySelector('[data-champion=Ahri]').getAttribute('aria-expanded')"),'false');
  await evaluate("document.querySelector('[data-champion=Ahri]').click();document.querySelector('[data-champion=Akali]').click()");
  await until("document.querySelector('[data-champion=Akali]').getAttribute('aria-expanded')==='true'");
  assert.equal(await evaluate("document.querySelector('[data-champion=Ahri]').getAttribute('aria-expanded')"),'false','The latest champion click wins while assets load');
  await click('[data-champion=Ahri]');await until("document.querySelector('[data-champion=Ahri]').getAttribute('aria-expanded')==='true'");
  assert.equal(await evaluate("window.qaRow===document.querySelector('[data-champion=Ahri]')"),true,'Opening matchups must preserve other rows and focus');
  assert.equal(await evaluate("performance.getEntriesByType('resource').filter(r=>r.name.includes('/game-assets.json')).length"),1,'Recommendation catalog loads once per page');
  await navigate('/zoe/matchups/',"document.querySelectorAll('.champion-row').length>0");
  await evaluate("window.qaFetch=window.fetch;window.fetch=(...args)=>String(args[0]).includes('/game-assets.json')?new Promise(resolve=>{window.qaResolveAssets=()=>window.qaFetch(...args).then(resolve);}):window.qaFetch(...args)");
  await click('[data-champion=Ahri]');await until("typeof window.qaResolveAssets==='function'");
  await evaluate("document.querySelector('[data-champion=Ahri]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  await evaluate('window.qaResolveAssets()');
  assert.equal(await evaluate("document.querySelectorAll('[data-champion][aria-expanded=true]').length"),0,'Escape cancels a pending expansion');
  await navigate('/zoe/',"document.querySelector('#home-content')?.hidden===false");
  await input('#home-search','syndra');await until("document.querySelectorAll('.search-result').length===1");
  await evaluate("document.querySelector('#home-search').focus()");
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',code:'ArrowDown',windowsVirtualKeyCode:40});
  assert.equal(await evaluate("document.querySelector('#home-search').getAttribute('aria-activedescendant')"),'search-result-0');
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await until("document.querySelector('[data-champion=Syndra]')?.getAttribute('aria-expanded')==='true'");
  assert.match(await evaluate('location.search'),/champion=Syndra/);
  assert.equal(await evaluate("document.querySelectorAll('.champion-row').length"),championCount);
  if(!hasAuthoredContent(records.Syndra))assert.match(await evaluate("document.querySelector('#detail-Syndra').textContent"),/has not been reviewed/);
  await input('#champion-search','ahri');assert.equal(await evaluate("document.querySelectorAll('.champion-row').length"),1);
  await click('[data-role=Jungle]');assert.equal(await evaluate("document.querySelectorAll('.champion-row').length"),0);
  await click('[data-role=Mid]');assert.equal(await evaluate("document.querySelectorAll('.champion-row').length"),1);
  await click('[data-role=All]');await input('#champion-search','cho gath');
  assert.equal(await evaluate("document.querySelector('.champion-name').textContent"),"Cho'Gath");
  await click('#clear-search');await click('#tier-view');assert.equal(await evaluate("document.querySelectorAll('.tier-row').length"),17);
  await change('#rating-dimension','laning');assert.equal(await evaluate("document.querySelector('#rating-dimension').value"),'laning');
  await click('[data-champion=Ahri]');assert.equal(await evaluate("document.querySelector('#tier-detail').hidden"),false);
  await click('.tier-detail-close');await click('#list-view');await evaluate('window.scrollTo(0,0)');await screenshot('zoe-matchups-desktop.png');
  await navigate('/zoe/matchups/?champion=Zoe',"document.querySelector('[data-champion=Zoe]')?.getAttribute('aria-expanded')==='true'");
  if(!hasAuthoredContent(records.Zoe)&&records.Zoe.status!=='completed')assert.match(await evaluate("document.querySelector('#detail-Zoe').textContent"),/mirror matchup is not applicable/);
  await navigate('/zoe/patches/',"document.querySelector('#patches-content')?.hidden===false");
  assert.equal(await evaluate("performance.getEntriesByType('resource').filter(r=>r.name.includes('/zoe/data/')).length"),2,'Patch archive needs only history and display assets');
  assert.equal(await evaluate("document.querySelectorAll('#patch-results>.patch-entry').length"),patchCount);
  await change('#change-filter','Buff');assert.equal(await evaluate("[...document.querySelectorAll('#patch-results .patch-change .change-tag')].every(tag=>tag.textContent==='Buff')"),true);
  await change('#ability-filter','Q');assert.equal(await evaluate("[...document.querySelectorAll('#patch-results .change-header>strong')].every(tag=>tag.textContent==='Q')"),true);
  await change('#year-filter','2017');assert.match(await evaluate("document.querySelector('#patch-count').textContent"),/patch/);
  await change('#year-filter','');await change('#change-filter','');await change('#ability-filter','');await change('#patch-sort','oldest');
  assert.match(await evaluate("document.querySelector('#patch-results>.patch-entry summary').textContent"),/7\.23/);
  await click('#expand-patches');assert.equal(await evaluate("[...document.querySelectorAll('#patch-results details')].every(entry=>entry.open)"),true);
  await screenshot('zoe-patches-desktop.png');
  await command('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  for(const [path,ready] of [['/zoe/',"document.querySelector('#home-content')?.hidden===false"],['/zoe/matchups/?champion=Ahri',"document.querySelector('[data-champion=Ahri]')?.getAttribute('aria-expanded')==='true'"],['/zoe/patches/',"document.querySelector('#patches-content')?.hidden===false"]]){
    await navigate(path,ready);assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,`Mobile overflow ${path}`);
  }
  await screenshot('zoe-patches-mobile.png');
  assert.deepEqual(errors,[]);assert.deepEqual(badResponses,[]);
  console.log(`PASS: public homepage, ${championCount} champions, direct links, search, keyboard Enter, role filtering, 15-tier board, rating dimensions, Zoe N/A, ${patchCount} dated patches, type/ability/year filters, sorting, mobile390px, official cached images; no JS errors or failed network responses.`);
} finally {
  await browser.close();
}
