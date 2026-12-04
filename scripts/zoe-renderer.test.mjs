import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyMatchup,TIERS} from '../zoe/js/core.mjs';
import {renderMatchup,markdown,dateLabel,comparePatches,TIERS as publicTiers} from '../zoe/js/shared.js';
const champion={id:'Ahri',name:'Ahri',classes:['Mage'],roles:['Mid'],icon:'/zoe/assets/test.png'};
const assets={items:{'1':{id:'1',name:'Fixture item',gold:{total:1},description:'Verified fixture description',icon:'/zoe/assets/fixture.png'}},abilities:{}};

test('public empty states distinguish unrated, rated and explicitly completed records',()=>{
  const record=emptyMatchup('Ahri');assert.match(renderMatchup(champion,record),/has not been reviewed yet/);
  record.ratings.overall='B';assert.doesNotMatch(renderMatchup(champion,record),/has not been reviewed yet/);
  record.ratings.overall=null;record.status='completed';assert.doesNotMatch(renderMatchup(champion,record),/has not been reviewed yet/);
  assert.deepEqual(publicTiers,TIERS);
});
test('public renderer keeps quick tips above notes and hides unused optional build sections',()=>{
  const record=emptyMatchup('Ahri');record.quickTip='Author quick tip';record.notes='**Author notes**';record.builds=[{name:'Fixture build',items:[{itemId:'1',quantity:2}],boots:[],components:[],situationalItems:[]}];
  const html=renderMatchup(champion,record,assets);assert.ok(html.indexOf('Author quick tip')<html.indexOf('Author notes'));assert.match(html,/Fixture item/);assert.doesNotMatch(html,/>Boots<|>Components<|>Situational items</);
});
test('situational item categories render safely without losing item quantities',()=>{
  const record=emptyMatchup('Ahri');record.situationalItems=[{itemId:'1',quantity:2,category:'Authored <category>'}];
  const html=renderMatchup(champion,record,assets);assert.match(html,/Authored &lt;category&gt;/);assert.match(html,/class="quantity">2/);assert.doesNotMatch(html,/<category>/);
});
test('Markdown allows the requested formatting while escaping active HTML and unsafe links',()=>{
  const html=markdown('### Subheading\n**Bold** *Italic* `Q`\n- One\n1. Two\n[Safe](https://example.com)\n[Unsafe](javascript:alert)\n<img src=x onerror=alert(1)>');
  for(const pattern of [/<h5>/,/<strong>Bold<\/strong>/,/<em>Italic<\/em>/,/<code>Q<\/code>/,/<ul>/,/<ol>/,/href="https:\/\/example.com\//])assert.match(html,pattern);
  assert.doesNotMatch(html,/<img\b|href="javascript:/);assert.match(html,/&lt;img/);
});
test('timestamp dates use the author timezone while documented patch dates retain their calendar day',()=>{
  assert.equal(dateLabel('2026-12-02T01:00:00Z'),'Dec 1, 2026');assert.equal(dateLabel('2026-12-02'),'Dec 2, 2026');
});
test('patch order uses release dates for lettered and season-style historical patches',()=>{
  const entries=[{patch:'7.24b',releaseDate:'2017-12-14'},{patch:'25.S1.1',releaseDate:'2025-01-09'},{patch:'7.23',releaseDate:'2017-11-21'}];
  assert.deepEqual(entries.sort(comparePatches).map(p=>p.patch),['7.23','7.24b','25.S1.1']);
});
