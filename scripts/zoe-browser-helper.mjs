/** Optional Chrome DevTools helper for local Zoe browser tests. No dependencies. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function createBrowser(base='http://127.0.0.1:4173') {
  const profile=await mkdtemp(join(tmpdir(),'zoe-browser-'));
  assert.equal(dirname(resolve(profile)),resolve(tmpdir()),'Browser profile cleanup must stay inside the selected temp directory');
  const keepAlive=setInterval(()=>{},1000);
  let browser,socket,serial=0;const pending=new Map(),errors=[],badResponses=[];
  function command(method,params={}) {return new Promise((resolve,reject)=>{const id=++serial;const timeout=setTimeout(()=>{pending.delete(id);reject(new Error(`CDP command timed out: ${method}`));},15000);pending.set(id,{resolve:value=>{clearTimeout(timeout);resolve(value);},reject:error=>{clearTimeout(timeout);reject(error);}});socket.send(JSON.stringify({id,method,params}));});}
  async function evaluate(expression) {const result=await command('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails));return result.result.value;}
  async function until(expression) {for(let i=0;i<150;i++){if(await evaluate(expression))return;await wait(100);}throw new Error(`Browser timeout: ${expression}`);}
  async function navigate(path,ready='document.readyState===\'complete\'') {await command('Page.navigate',{url:path.startsWith('http')?path:base+path});await until(ready);}
  async function input(selector,value) {await evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}));})()`);}
  async function change(selector,value) {await evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('change',{bubbles:true}));})()`);}
  async function click(selector) {await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);}
  async function screenshot(name) {const capture=await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});const path=join(tmpdir(),name);await writeFile(path,Buffer.from(capture.data,'base64'));console.log(`Screenshot: ${path}`);return path;}
  async function close() {clearInterval(keepAlive);socket?.close();if(browser&&!browser.killed){browser.kill();await wait(500);}assert.equal(dirname(resolve(profile)),resolve(tmpdir()));await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:300}).catch(()=>{});}
  try {
    browser=spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-gpu','--disable-background-networking','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
    let port;for(let i=0;i<150;i++){try {port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];break;}catch {await wait(100);}}
    assert(port,'Chrome debugging endpoint unavailable');
    const targets=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();socket=new WebSocket(targets.find(target=>target.type==='page').webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
    socket.addEventListener('close',()=>{for(const item of pending.values())item.reject(new Error('Chrome DevTools connection closed.'));pending.clear();});
    socket.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails.text);if(message.method==='Network.responseReceived'&&message.params.response.status>=400)badResponses.push(message.params.response.url);if(message.id){const item=pending.get(message.id);pending.delete(message.id);if(!item)return;if(message.error)item.reject(new Error(message.error.message));else item.resolve(message.result);}});
    await command('Page.enable');await command('Runtime.enable');await command('Network.enable');await command('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});
    return {command,evaluate,until,navigate,input,change,click,screenshot,close,errors,badResponses};
  }catch(error){await close();throw error;}
}
