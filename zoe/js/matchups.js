import {loadData,esc,icon,tierBadge,TIERS,ROLES,dateLabel,renderMatchup,matchesChampion,showError} from './shared.js';
const $ = selector => document.querySelector(selector);
try {
  const data=await loadData(['champions','matchups','metadata','presets']); const {champions,matchups,metadata,presets}=data;
  let role='All',view='list',expanded=null,visible=[],assets={},assetRequest,pendingExpansion=0;
  const championsById=new Map(champions.map(c=>[c.id,c]));
  function ensureAssets() {
    if(!assetRequest)assetRequest=loadData(['game-assets']).then(data=>{assets=data.assets;}).catch(error=>{assetRequest=null;throw error;});
    return assetRequest;
  }
  const record = c => matchups[c.id] || {};
  $('#guide-meta').textContent=`Guide patch ${metadata.guideTargetPatch || 'not set'} · Updated ${dateLabel(metadata.lastUpdated)}`;
  $('#tier-filter').innerHTML += TIERS.map(t=>`<option value="${t}">${t}</option>`).join('')+'<option value="unrated">Unrated</option><option value="na">Not applicable</option>';
  $('#role-tabs').innerHTML=['All',...ROLES].map(name=>`<button type="button" data-role="${name}" aria-pressed="${name==='All'}">${name}</button>`).join('');
  function updateURL(id) { const url=new URL(location); if(id) url.searchParams.set('champion',id); else url.searchParams.delete('champion'); history.replaceState(null,'',url.pathname+url.search); }
  function listRow(c) { const m=record(c),isOpen=c.id===expanded; return `<article class="champion-entry" id="champion-${esc(c.id)}"><button type="button" class="champion-row" data-champion="${esc(c.id)}" aria-expanded="${isOpen}" aria-controls="detail-${esc(c.id)}">${icon(c.icon,c.name,38)}<span class="champion-name">${esc(c.name)}</span><span class="champion-roles">${esc((c.roles || []).join(' / '))}</span>${tierBadge(m.ratings?.overall,'Overall')}<span class="secondary-rating">${tierBadge(m.ratings?.laning,'Laning')}</span><span class="secondary-rating">${tierBadge(m.ratings?.outOfLane,'Out of lane')}</span><span class="expand-chevron" aria-hidden="true"></span></button><div id="detail-${esc(c.id)}" class="champion-expanded"${isOpen?'':' hidden'}>${isOpen?renderMatchup(c,m,assets,presets):''}</div></article>`; }
  function filter() { const query=$('#champion-search').value,status=$('#status-filter').value,tier=$('#tier-filter').value,dimension=view==='tier'?$('#rating-dimension').value:'overall',sort=$('#sort').value;
    const result=champions.filter(c=>{ const m=record(c),rating=m.ratings?.[dimension],rated=TIERS.includes(m.ratings?.overall); return matchesChampion(c,query) && (role==='All' || c.roles?.includes(role)) && (status==='all' || status==='rated' && rated || status==='unrated' && !rated && m.ratings?.overall!=='na' || status==='completed' && m.status==='completed' || status==='review' && m.needsReview) && (!tier || tier==='unrated' && !rating || tier==='na' && rating==='na' || tier===rating); });
    result.sort((a,b)=>{ const alpha=a.name.localeCompare(b.name); if(sort==='za') return -alpha; if(sort==='updated') return String(record(b).lastModified || '').localeCompare(String(record(a).lastModified || '')) || alpha; const [field,direction]=sort.split('-'); if(['overall','laning','outOfLane'].includes(field)) { const ia=TIERS.indexOf(record(a).ratings?.[field]),ib=TIERS.indexOf(record(b).ratings?.[field]); if(ia===-1 && ib===-1) return alpha; if(ia===-1) return 1; if(ib===-1) return -1; return (direction==='worst'? ib-ia:ia-ib) || alpha; } return alpha; }); return result;
  }
  function render() { pendingExpansion++;visible=filter(); $('#clear-search').hidden=!$('#champion-search').value; $('#result-count').textContent=`${visible.length} ${visible.length===1?'champion':'champions'}${role==='All'?'':` · ${role}`}`; $('#list-view').setAttribute('aria-pressed',String(view==='list'));$('#tier-view').setAttribute('aria-pressed',String(view==='tier'));$('#rating-label').hidden=view!=='tier';
    const results=$('#matchup-results'); $('#tier-detail').hidden=true;
    if(!visible.length) { results.innerHTML='<div class="no-results">No champions match these filters. Try another name or role.</div>';return; }
    if(view==='list') { results.innerHTML='<div class="column-labels" aria-hidden="true"><span class="name-label">Champion</span><span>Roles</span><span>Overall</span><span class="secondary-rating">Laning</span><span class="secondary-rating">Out of lane</span></div><div class="champion-list">'+visible.map(listRow).join('')+'</div>'; }
    else { const dimension=$('#rating-dimension').value;const groups=[...TIERS,'unrated','na'],buckets=new Map(groups.map(tier=>[tier,[]]));for(const c of visible)buckets.get(record(c).ratings?.[dimension] || 'unrated')?.push(c); results.innerHTML='<div class="tier-board">'+groups.map(tier=>{ const members=buckets.get(tier);if(tier==='na'&&!members.length)return '';return `<div class="tier-row"><div class="tier-row-label tier-${TIERS.includes(tier)?tier[0].toLowerCase():'unrated'}">${tier==='unrated'?'Unrated':tier==='na'?'N/A':tier}</div><div class="tier-row-champions">${members.length?members.map(c=>`<button type="button" class="tier-champion" data-champion="${esc(c.id)}" title="${esc(c.name)} · ${esc(tier)}" aria-label="Open ${esc(c.name)} matchup" aria-pressed="${expanded===c.id}">${icon(c.icon,c.name,42)}<span>${esc(c.name)}</span></button>`).join(''):'<span class="tier-empty">No champions</span>'}</div></div>`; }).join('')+'</div>'; if(expanded && visible.some(c=>c.id===expanded)) showTierDetail(expanded); }
  }
  function showTierDetail(id) { const c=championsById.get(id); const detail=$('#tier-detail'); if(!c)return;detail.hidden=false; detail.innerHTML='<button class="tier-detail-close" type="button" aria-label="Close matchup">Close</button>'+renderMatchup(c,record(c),assets,presets); }
  async function toggle(id,scroll=false) {
    const request=++pendingExpansion,next=expanded===id && !scroll ? null:id;
    if(next) {
      const button=document.querySelector(`[data-champion="${CSS.escape(id)}"]`);button?.setAttribute('aria-busy','true');
      try {await ensureAssets();}catch(error){if(request===pendingExpansion)showError(error);return;}finally{button?.removeAttribute('aria-busy');}
    }
    if(request!==pendingExpansion)return;
    const previous=expanded;expanded=next;updateURL(expanded);$('#load-status').hidden=true;
    if(view==='list') {
      // Keep all other champion rows, loaded images and keyboard focus in place.
      for(const changed of new Set([previous,expanded])) {
        if(!changed)continue;const entry=document.getElementById(`champion-${changed}`);if(!entry)continue;
        const open=changed===expanded,detail=entry.querySelector('.champion-expanded');
        entry.querySelector('.champion-row').setAttribute('aria-expanded',String(open));detail.hidden=!open;
        if(open)detail.innerHTML=renderMatchup(championsById.get(changed),record(championsById.get(changed)),assets,presets);else detail.replaceChildren();
      }
    }else render();
    if(scroll) { const target=view==='tier'?$('#tier-detail'):document.getElementById(`champion-${id}`);target?.scrollIntoView({block:'start',behavior:'auto'}); } else if(view==='list') { document.querySelector(`[data-champion="${CSS.escape(id)}"]`)?.focus({preventScroll:true}); } else if(expanded) { $('#tier-detail').scrollIntoView({block:'start',behavior:'auto'});$('#tier-detail .tier-detail-close').focus({preventScroll:true}); }
  }
  $('#role-tabs').addEventListener('click',event=>{ const button=event.target.closest('[data-role]');if(!button)return;role=button.dataset.role;$('#role-tabs').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));render(); });
  $('#champion-search').addEventListener('input',render);$('#clear-search').addEventListener('click',()=>{ $('#champion-search').value='';render();$('#champion-search').focus(); });
  for(const id of ['sort','status-filter','tier-filter','rating-dimension']) $(`#${id}`).addEventListener('change',render);
  $('#list-view').addEventListener('click',()=>{view='list';render();});$('#tier-view').addEventListener('click',()=>{view='tier';render();});
  $('#matchup-results').addEventListener('click',event=>{ const target=event.target.closest('[data-champion]');if(target)toggle(target.dataset.champion); });
  $('#tier-detail').addEventListener('click',event=>{if(event.target.closest('.tier-detail-close')) {expanded=null;updateURL(null);render();$('#tier-view').focus();} });
  $('#champion-search').addEventListener('keydown',event=>{if(['ArrowDown','Enter'].includes(event.key)&&visible.length) {event.preventDefault();if(event.key==='Enter')toggle(visible[0].id,true);else $('#matchup-results [data-champion]')?.focus();}if(event.key==='Escape') {$('#champion-search').value='';render();} });
  $('#matchup-results').addEventListener('keydown',event=>{ const target=event.target.closest('[data-champion]');if(!target)return;const buttons=[...$('#matchup-results').querySelectorAll('[data-champion]')],index=buttons.indexOf(target);if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)) {event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:Math.min(buttons.length-1,Math.max(0,index+(event.key==='ArrowDown'?1:-1)));buttons[next]?.focus();}if(event.key==='Escape') {expanded=null;updateURL(null);render();$('#champion-search').focus();} });
  document.addEventListener('keydown',event=>{if(event.key==='/'&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)) {event.preventDefault();$('#champion-search').focus();} });
  $('#load-status').hidden=true;$('#matchups-content').hidden=false; render();
  function directLink() { const id=new URLSearchParams(location.search).get('champion') || decodeURIComponent(location.hash.slice(1)); const c=championsById.get(id) || champions.find(c=>c.name.toLowerCase()===String(id).toLowerCase()); if(c)toggle(c.id,true); }
  directLink(); window.addEventListener('popstate',directLink);
}catch(error){showError(error);}
