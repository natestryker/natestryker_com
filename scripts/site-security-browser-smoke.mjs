import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {startEditor} from '../local-tools/zoe-editor/server.mjs';
import {createBrowser} from './zoe-browser-helper.mjs';
const {server,url}=await startEditor({port:0}),base=new URL(url).origin;
let browser;
try{
  browser=await createBrowser(base);
  await browser.command('Page.addScriptToEvaluateOnNewDocument',{source:"window.securityViolations=[];document.addEventListener('securitypolicyviolation',e=>securityViolations.push({directive:e.effectiveDirective,blocked:e.blockedURI}));"});
  await browser.navigate('/creations/converter/',"document.querySelectorAll('.catalog-item').length>0");
  const python=await readFile('scripts/converter_hub_browser_check.py','utf8'),portion=python.slice(0,python.indexOf('fixtures=page.evaluate'));
  const blocks=[...portion.matchAll(/page\.evaluate\(r'''([\s\S]*?)'''\)/g)];
  for(const [i,match]of blocks.entries()){
    await browser.command('Runtime.evaluate',{expression:'window.qaBlockDone=false;window.qaBlockError=null;('+match[1]+')().then(()=>qaBlockDone=true,e=>qaBlockError=e.stack||e.message)',userGesture:true});
    let finished=false;for(let attempt=0;attempt<300;attempt++){const status=await browser.evaluate('({done:qaBlockDone,error:qaBlockError})');if(status.error)throw new Error(status.error);if(status.done){finished=true;break;}await new Promise(resolve=>setTimeout(resolve,200));}assert.ok(finished,'Converter block timed out: '+(i+1));console.log('PASS converter functional block',i+1,'of',blocks.length);
  }
  assert.deepEqual(await browser.evaluate('securityViolations'),[]);console.log('PASS all legitimate conversions run without CSP violations.');
  await browser.evaluate(`(async()=>{const entries=[{name:'same.txt',bytes:new TextEncoder().encode('first')},{name:'same.txt',bytes:new TextEncoder().encode('second')}], [zip]=await qa('zip',{entries});const out=await qa('convert',{file:new File([zip.bytes],'duplicates.zip'),info:{format:'zip'},target:'extract',options:{engine:'archive'}});if(out.length!==2||new TextDecoder().decode(out[0].bytes)!=='first'||new TextDecoder().decode(out[1].bytes)!=='second')throw new Error('Duplicate ZIP names lost file contents');})()`);
  await browser.evaluate(`(async()=>{const D=await import('/creations/converter/documents.mjs');for(const key of ['__proto__','constructor','prototype']){let rejected=false;try{D.parseXML('<root><'+key+'><polluted>yes</polluted></'+key+'></root>');}catch{rejected=true;}if(!rejected)throw new Error('Reserved XML key accepted: '+key);}if({}.polluted)throw new Error('Prototype polluted');const normal=D.parseXML('<root><name>Résumé</name><name>Zoe</name></root>');if(JSON.stringify(normal)!=='{"root":{"name":["Résumé","Zoe"]}}')throw new Error('Valid XML changed');})()`);
  assert.equal(await browser.evaluate('DOMPurify.version'),'3.5.1');
  await browser.evaluate("window.securityProbe=0;const script=document.createElement('script');script.textContent='window.securityProbe=1';document.body.append(script);const box=document.createElement('div');box.innerHTML='<img src=\"data:image/png;base64,AAAA\" onerror=\"window.securityProbe=2\">';document.body.append(box)");
  await browser.evaluate('new Promise(resolve=>setTimeout(resolve,100))');assert.equal(await browser.evaluate('securityProbe'),0);assert.ok((await browser.evaluate('securityViolations')).some(v=>v.directive==='script-src-elem'));
  console.log('PASS XML prototype defense, updated sanitizer, and CSP blocks injected scripts/event handlers.');
  await browser.navigate('/games/lol-lab/');
  await browser.click('[data-action=forge]');await browser.click('[data-action=save-item]');assert.match(await browser.evaluate("document.querySelector('#navs').textContent"),/Saved \(1\)/);
  await browser.click('[data-action=export]');assert.ok(await browser.evaluate("document.querySelector('#ex').value.length>0"));
  await browser.click('[data-action=remove]');assert.match(await browser.evaluate("document.querySelector('#navs').textContent"),/Saved \(0\)/);
  await browser.click('[data-action=roll]');await browser.click('[data-action=reroll]');await browser.click('[data-action=lock]');assert.equal(await browser.evaluate("document.querySelector('[data-action=lock]').textContent"),'Locked');
  assert.deepEqual(await browser.evaluate('securityViolations'),[]);console.log('PASS LoL Lab generation, rerolls, locks, saving, export, and removal under strict CSP.');
  await browser.navigate('/#secret-welcome');assert.equal(await browser.evaluate("document.querySelector('#secret-welcome').hidden"),false);console.log('PASS hashed homepage inline script retains the hidden-page reward.');
  assert.deepEqual(browser.errors,[]);assert.deepEqual(browser.badResponses,[]);
  console.log('PASS no JavaScript exceptions or failed HTTP responses.');
  process.argv[2]=base;await import('./zoe-public-browser-smoke.mjs');
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
