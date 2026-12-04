import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadData} from '../zoe/js/shared.js';
import {displayAssets} from './zoe-display-assets.mjs';

const read=async name=>JSON.parse(await readFile(new URL(`../zoe/data/${name}.json`,import.meta.url),'utf8'));

test('page-specific loading preserves guide data without requesting unrelated catalogs',async()=>{
  const requested=[];
  const fetcher=async path=>{requested.push(path);return Response.json(await read(path.split('/').at(-1).slice(0,-5)));};
  const patchData=await loadData(['patch-history','display-assets'],fetcher);
  assert.deepEqual(requested,['/zoe/data/patch-history.json','/zoe/data/display-assets.json']);
  assert.deepEqual(patchData.history,await read('patch-history'));
  assert.deepEqual(patchData.assets,displayAssets(await read('game-assets')));
  requested.length=0;
  const listData=await loadData(['champions','matchups','metadata','presets'],fetcher);
  assert.equal(requested.length,4);assert.equal(listData.assets,undefined);
  assert.deepEqual(listData.champions,await read('champions'));
  assert.deepEqual(listData.matchups,(await read('matchups')).matchups);
  const full=await loadData(undefined,fetcher);
  assert.deepEqual(full.assets,await read('game-assets'));
  assert.deepEqual(full.presets,(await read('presets')).presets);
});

test('failed or malformed guide downloads remain visible errors and can be retried',async()=>{
  await assert.rejects(loadData(['patch-history'],async()=>new Response('',{status:503})),/patch-history.json \(503\)/);
  await assert.rejects(loadData(['game-assets'],async()=>new Response('{')),/game-assets.json is invalid/);
  const recovered=await loadData(['game-assets'],async()=>Response.json(await read('game-assets')));
  assert.ok(recovered.assets.items);
});
