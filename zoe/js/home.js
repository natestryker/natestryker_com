import {loadData,esc,icon,tierBadge,dateLabel,renderPatch,matchesChampion,safeURL,showError,comparePatches} from './shared.js';
const $ = selector => document.querySelector(selector);
try {
  const data = await loadData(['champions','matchups','metadata','display-assets','patch-history','creators']); const {champions,matchups,metadata,assets,history} = data; const author = metadata.author || {};
  $('#author-introduction').textContent = author.introduction || `A personal champion reference by ${author.name || 'Nate'}.`;
  $('#author-peak').textContent = author.peakRank || 'Not set';
  $('#author-rankings').textContent = typeof author.historicalRankings === 'string' ? author.historicalRankings : '#50 worldwide · #2 North America';
  $('#guide-patch').textContent = metadata.guideTargetPatch || 'Not set'; $('#guide-updated').textContent = dateLabel(metadata.lastUpdated);
  if(assets.splash) $('#hero-art').src = assets.splash;
  const rated = Object.values(matchups).filter(m=>m.ratings?.overall && !['na','N/A'].includes(m.ratings.overall)).length;
  const complete = Object.values(matchups).filter(m=>m.status==='completed').length;
  $('#guide-overview').innerHTML = [[champions.length,'champions'],[rated,'rated matchups'],[complete,'completed'],[dateLabel(metadata.lastUpdated),'last guide update']].map(([count,label])=>`<div class="overview-stat"><strong>${esc(count)}</strong><span>${label}</span></div>`).join('');
  const entries = history.entries || history.patches || (Array.isArray(history) ? history : []);
  const patchSort = (a,b) => comparePatches(b,a);
  $('#recent-patches').innerHTML = entries.slice().sort(patchSort).slice(0,5).map((entry,i)=>renderPatch(entry,assets,i===0)).join('') || '<p class="muted">No verified Zoe changes have been added yet.</p>';
  if(history.coverage?.note) { $('#recent-coverage').hidden=false; $('#recent-coverage').innerHTML = `Verified ${dateLabel(history.lastSuccessfulVerification || history.lastVerified)}${history.coverage.checkedThroughPatch ? ` · Checked through patch ${esc(history.coverage.checkedThroughPatch)}` : ''}${history.coverage.gaps?.length ? ` · <a href="/zoe/patches/">${history.coverage.gaps.length} historical verification gaps</a>` : ''}`; }
  const youtube = '<svg class="youtube-icon" viewBox="0 0 24 24" aria-label="YouTube"><path d="M22 7.1a3 3 0 0 0-2.1-2.2C18 4.4 12 4.4 12 4.4s-6 0-7.9.5A3 3 0 0 0 2 7.1 31 31 0 0 0 1.5 12a31 31 0 0 0 .5 4.9 3 3 0 0 0 2.1 2.2c1.9.5 7.9.5 7.9.5s6 0 7.9-.5a3 3 0 0 0 2.1-2.2 31 31 0 0 0 .5-4.9 31 31 0 0 0-.5-4.9ZM10 15.3V8.7l5.7 3.3Z"/></svg>';
  $('#creators').innerHTML = data.creators.map(creator=>`<a class="creator-card" href="${esc(safeURL(creator.url))}" target="_blank" rel="noopener noreferrer">${creator.profileImage ? icon(creator.profileImage,creator.displayName || creator.handle,42,'creator-avatar') : youtube}<div><strong>${esc(creator.displayName || creator.handle)}</strong>${creator.displayName ? `<span class="creator-handle">${esc(creator.handle)}</span>` : '<span class="creator-handle">YouTube channel</span>'}${creator.description ? `<p>${esc(creator.description)}</p>` : ''}${creator.language ? `<p>${esc(creator.language)}</p>` : ''}${creator.featuredVideo ? '<p>Featured video available on channel</p>' : ''}</div></a>`).join('');
  const input = $('#home-search'),results = $('#home-search-results'); let found = [], selected = -1;
  function close() { results.hidden=true; input.setAttribute('aria-expanded','false'); input.removeAttribute('aria-activedescendant'); }
  function search() { selected=-1; $('#home-clear').hidden=!input.value; found=champions.filter(c=>matchesChampion(c,input.value)).sort((a,b)=>a.name.localeCompare(b.name)).slice(0,12); if(!input.value.trim()) { close(); return; } results.hidden=false; input.setAttribute('aria-expanded','true'); results.innerHTML = found.map((c,i)=>`<a id="search-result-${i}" class="search-result" role="option" aria-selected="false" href="/zoe/matchups/?champion=${encodeURIComponent(c.id)}">${icon(c.icon,c.name,32)}<strong>${esc(c.name)}</strong><span class="role-label">${esc(c.primaryRole || c.roles?.[0] || '')}</span>${tierBadge(matchups[c.id]?.ratings?.overall)}</a>`).join('') || '<p class="search-empty" role="status">No champions found</p>'; }
  function select(index) { selected = (index+found.length)%found.length; const links=[...results.querySelectorAll('a')]; links.forEach((link,i)=>{ link.classList.toggle('selected',i===selected); link.setAttribute('aria-selected',String(i===selected)); }); const active=links[selected]; if(active) { input.setAttribute('aria-activedescendant',active.id); active.scrollIntoView({block:'nearest'}); } }
  input.addEventListener('input',search); input.addEventListener('focus',()=>{ if(input.value) search(); });
  input.addEventListener('keydown',event=>{ if(event.key==='Escape') close(); if(['ArrowDown','ArrowUp'].includes(event.key) && found.length) { event.preventDefault(); if(results.hidden) search(); select(selected + (event.key==='ArrowDown'?1:-1)); } if(event.key==='Enter' && found.length) { event.preventDefault(); location.href=`/zoe/matchups/?champion=${encodeURIComponent(found[Math.max(0,selected)].id)}`; } });
  $('#home-clear').addEventListener('click',()=>{ input.value='';search();input.focus(); });
  document.addEventListener('click',event=>{ if(!event.target.closest('.quick-search')) close(); });
  document.addEventListener('keydown',event=>{ if(event.key==='/' && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)) { event.preventDefault();input.focus(); } });
  $('#load-status').hidden=true; $('#home-content').hidden=false;
} catch(error) { showError(error); }
