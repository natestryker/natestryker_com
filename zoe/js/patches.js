import {loadData,esc,dateLabel,renderPatch,showError,comparePatches} from './shared.js';
const $=selector=>document.querySelector(selector);
try {
  const {history,assets}=await loadData(['patch-history','display-assets']);const entries=history.entries || history.patches || [];const coverage=history.coverage || {};
  $('#coverage').innerHTML=`<p><strong>Verification:</strong> ${dateLabel(history.lastSuccessfulVerification || history.lastVerified)}${coverage.checkedThroughPatch?` · Checked through patch ${esc(coverage.checkedThroughPatch)}`:''}</p><details class="coverage-details"><summary>${coverage.gaps?.length ? `${coverage.gaps.length} documented verification gaps and coverage notes` : 'History coverage and source notes'}</summary>${coverage.note?`<p>${esc(coverage.note)}</p>`:''}${coverage.gaps?.length?`<ul>${coverage.gaps.map(gap=>`<li>${esc(typeof gap==='string'?gap:gap.description || JSON.stringify(gap))}</li>`).join('')}</ul>`:''}</details>`;
  const yearOf=entry=>entry.releaseDate?entry.releaseDate.slice(0,4):`season:${String(entry.patch).split('.')[0]}`;
  const years=[...new Set(entries.map(yearOf))].sort().reverse();$('#year-filter').innerHTML+=years.map(year=>`<option value="${esc(year)}">${year.startsWith('season:')?`Season ${year.slice(7)} (date unverified)`:year}</option>`).join('');
  let expanded=false;
  function render() {const year=$('#year-filter').value,type=$('#change-filter').value,ability=$('#ability-filter').value;const matching=entries.filter(entry=>(!year||yearOf(entry)===year)&&entry.changes?.some(change=>(!type||change.classification===type)&&(!ability||change.ability===ability))).map(entry=>({...entry,changes:entry.changes.filter(change=>(!type||change.classification===type)&&(!ability||change.ability===ability))}));
    matching.sort((a,b)=>$('#patch-sort').value==='oldest'?comparePatches(a,b):comparePatches(b,a));
    $('#patch-count').textContent=`${matching.length} ${matching.length===1?'patch':'patches'} · ${matching.reduce((sum,entry)=>sum+entry.changes.length,0)} changes`;
    $('#patch-results').innerHTML=matching.length?matching.map(entry=>renderPatch(entry,assets,expanded)).join(''):'<div class="no-results">No patch changes match these filters.</div>';
    const undated=(history.undatedChanges || []).filter(change=>(!type||change.classification===type)&&(!ability||change.ability===ability));
    if(!year&&undated.length) $('#patch-results').innerHTML+=`<section class="guide-section"><h2>Changes without a documented patch date</h2><p class="section-caption">These historical changes cannot be placed on the dated timeline.</p>${undated.map(change=>renderPatch({patch:'unknown',summary:change.description,changes:[change],sources:change.sources || [],verifiedDate:history.lastSuccessfulVerification},assets,expanded)).join('')}</section>`;
  }
  for(const id of ['year-filter','change-filter','ability-filter','patch-sort']) $(`#${id}`).addEventListener('change',render);
  $('#expand-patches').addEventListener('click',()=>{expanded=!expanded;$('#expand-patches').textContent=expanded?'Collapse all':'Expand all';$('#patch-results').querySelectorAll('details').forEach(detail=>detail.open=expanded);});
  $('#load-status').hidden=true;$('#patches-content').hidden=false;render();
}catch(error){showError(error);}
