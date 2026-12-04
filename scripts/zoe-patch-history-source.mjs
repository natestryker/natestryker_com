#!/usr/bin/env node
/** Source checks and deliberate, non-destructive updates for Zoe's patch archive. */
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

export const CLASSIFICATIONS = ['Buff', 'Nerf', 'Adjustment', 'Bug fix', 'System interaction'];
export const PATCH_ABILITIES = ['passive', 'Q', 'W', 'E', 'R', 'Base stats', 'Miscellaneous'];
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const HISTORY = path.join(ROOT, 'zoe/data/patch-history.json');
const PRIVATE = path.join(ROOT, '.zoe-local/patch-history');
const isoDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const patchKey = value => String(value || '').toLowerCase().replace(/^v/, '').replace(/(^|\.)0+(\d)/g, '$1$2');
const changeKey = change => change.id || `${change.classification}|${change.ability}|${change.description.trim().toLowerCase()}`;
const approvedSource = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (url.hostname === 'wiki.leagueoflegends.com' || url.hostname.endsWith('.leagueoflegends.com') || url.hostname === 'leagueoflegends.com' || url.hostname.endsWith('.riotgames.com') || url.hostname === 'riotgames.com');
  } catch { return false; }
};

export function validatePatchEntries(entries) {
  const errors = [];
  if (!Array.isArray(entries) || !entries.length) return ['Provide at least one reviewed patch entry.'];
  const patches = new Set();
  entries.forEach((entry, index) => {
    const prefix = `Entry ${index + 1} (${entry?.patch || 'missing patch'})`;
    if (!entry || typeof entry !== 'object') { errors.push(`${prefix}: expected an object.`); return; }
    if (typeof entry.patch !== 'string' || !/^\d{1,2}\.(?:S\d\.)?\d{1,2}[a-z]?$/i.test(entry.patch)) errors.push(`${prefix}: invalid patch number.`);
    const key = patchKey(entry.patch);
    if (patches.has(key)) errors.push(`${prefix}: duplicate patch. Combine hotfixes into the same patch, using effectiveDate on individual changes.`);
    patches.add(key);
    if (!isoDate(entry.releaseDate)) errors.push(`${prefix}: supply a verified YYYY-MM-DD release date, not the patch-note publication date.`);
    if (typeof entry.summary !== 'string' || !entry.summary.trim()) errors.push(`${prefix}: summary is required.`);
    if (entry.authorCommentary != null && typeof entry.authorCommentary !== 'string') errors.push(`${prefix}: authorCommentary must be text.`);
    if (!Array.isArray(entry.sources) || !entry.sources.length) errors.push(`${prefix}: at least one primary Riot or secondary Wiki source is required.`);
    else entry.sources.forEach(source => {
      if (!source || typeof source.title !== 'string' || !source.title.trim() || !approvedSource(source.url)) errors.push(`${prefix}: each source needs a title and an HTTPS Riot/Wiki URL.`);
    });
    if (!Array.isArray(entry.changes) || !entry.changes.length) errors.push(`${prefix}: at least one change is required.`);
    else {
      const seen = new Set();
      entry.changes.forEach((change, changeIndex) => {
        const where = `${prefix}, change ${changeIndex + 1}`;
        if (!change || typeof change !== 'object') { errors.push(`${where}: expected an object.`); return; }
        if (!CLASSIFICATIONS.includes(change.classification)) errors.push(`${where}: unknown classification.`);
        if (!PATCH_ABILITIES.includes(change.ability)) errors.push(`${where}: unknown ability.`);
        if (typeof change.description !== 'string' || !change.description.trim()) errors.push(`${where}: description is required.`);
        else {
          const identity = changeKey(change);
          if (seen.has(identity)) errors.push(`${where}: duplicate change.`);
          seen.add(identity);
        }
        if (change.effectiveDate != null && !isoDate(change.effectiveDate)) errors.push(`${where}: invalid hotfix effectiveDate.`);
      });
    }
  });
  return errors;
}

/** Merge only reviewed factual changes. Existing author commentary always wins. */
export function mergePatchHistory(current, incoming, verifiedDate, checkedThroughPatch) {
  if (!isoDate(verifiedDate)) throw new Error('An explicit, valid verification date is required.');
  if (!current || current.schemaVersion !== 1 || !Array.isArray(current.entries)) throw new Error('Unsupported current patch-history schema. Restore a valid backup first.');
  const errors = validatePatchEntries(incoming);
  if (errors.length) throw new Error(errors.join('\n'));
  const output = structuredClone(current);
  const byPatch = new Map(output.entries.map(entry => [patchKey(entry.patch), entry]));
  const report = [];
  for (const entry of incoming) {
    const old = byPatch.get(patchKey(entry.patch));
    const sources = [...new Map([...(old?.sources || []), ...entry.sources].map(source => [source.url, structuredClone(source)])).values()];
    const changes = new Map((old?.changes || []).map(change => [changeKey(change), change]));
    let added = 0, updated = 0;
    for (const change of entry.changes) {
      const key = changeKey(change), previous = changes.get(key);
      if (!previous) added++;
      else if (JSON.stringify(previous) !== JSON.stringify(change)) updated++;
      changes.set(key, { ...structuredClone(previous || {}), ...structuredClone(change) });
    }
    byPatch.set(patchKey(entry.patch), {
      ...old,
      ...structuredClone(entry),
      // Refuse incoming authorCommentary replacements, including empty strings.
      authorCommentary: old ? (old.authorCommentary || '') : (entry.authorCommentary || ''),
      sources,
      changes: [...changes.values()],
      verifiedDate
    });
    report.push(`${old ? 'Updated' : 'Added'} ${entry.patch}: ${added} new changes, ${updated} corrected changes; ${old ? 'existing commentary preserved' : 'new record'}.`);
  }
  output.entries = [...byPatch.values()].sort((a, b) => b.releaseDate.localeCompare(a.releaseDate) || b.patch.localeCompare(a.patch, 'en', { numeric: true }));
  const finalErrors = validatePatchEntries(output.entries);
  if (finalErrors.length) throw new Error(finalErrors.join('\n'));
  output.lastSuccessfulVerification = verifiedDate;
  output.lastVerified = verifiedDate;
  output.coverage = { ...output.coverage, fromPatch: output.entries.at(-1).patch, toPatch: output.entries[0].patch };
  if (checkedThroughPatch) {
    if (!/^\d{1,2}\.(?:S\d\.)?\d{1,2}[a-z]?$/i.test(checkedThroughPatch)) throw new Error('Invalid --checked-through patch.');
    output.coverage.checkedThroughPatch = checkedThroughPatch;
  }
  // Coverage gaps are never silently cleared by an update.
  return { history: output, report };
}

async function checkSource(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'ZoeGuideSourceCheck/1.0 (local maintenance)' } });
    if (!response.ok) return { url, status: response.status, reachable: false };
    const html = await response.text();
    const plain = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const snippets = [...plain.matchAll(/.{0,100}\bZoe.{0,250}/gi)].slice(0, 12).map(match => match[0]);
    return { url, status: response.status, reachable: true, zoeMentions: snippets.length, snippets, warning: 'Reachability is not factual verification. Inspect each relevant source; game-mode and cosmetic mentions are not direct Summoner\'s Rift changes.' };
  } catch (error) { return { url, reachable: false, error: error.message }; }
}

async function main() {
  const [command = 'help', ...args] = process.argv.slice(2);
  if (command === 'help' || command === '--help') {
    console.log('Read-only source report: node scripts/zoe-patch-history-source.mjs check [official-url ...]\nValidated update: node scripts/zoe-patch-history-source.mjs merge reviewed.json --verified YYYY-MM-DD [--checked-through 26.23]\nDry run: add --dry-run to merge. Review source text manually before marking anything verified.');
    return;
  }
  const history = JSON.parse(await readFile(HISTORY, 'utf8'));
  if (command === 'check') {
    const urls = args.length ? args : [...new Set(history.entries.slice(0, 5).flatMap(entry => entry.sources.filter(source => !source.url.includes('wiki.')).map(source => source.url)))];
    if (urls.some(url => !approvedSource(url))) throw new Error('Only HTTPS Riot Games or League of Legends Wiki sources are supported.');
    const results = [];
    // A small batch avoids overwhelming source hosts.
    for (let index = 0; index < urls.length; index += 3) results.push(...await Promise.all(urls.slice(index, index + 3).map(checkSource)));
    await mkdir(PRIVATE, { recursive: true });
    const reportPath = path.join(PRIVATE, 'latest-source-check.json');
    await writeFile(reportPath, JSON.stringify({ checkedAt: new Date().toISOString(), note: 'Retrieval report only; no verification dates or public data changed.', results }, null, 2) + '\n');
    results.forEach(result => console.log(`${result.reachable ? 'Retrieved' : 'Unavailable'} ${result.url}${result.status ? ` (${result.status})` : ''}`));
    console.log(`Local report: ${reportPath}\nNo public data or verification date was changed.`);
    return;
  }
  if (command !== 'merge' || !args[0] || args[0].startsWith('--')) throw new Error('Use --help for the supported commands.');
  const option = name => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1]; };
  const reviewed = JSON.parse(await readFile(path.resolve(args[0]), 'utf8'));
  if (reviewed.schemaVersion != null && reviewed.schemaVersion !== 1) throw new Error('Unsupported incoming schema version.');
  const incoming = Array.isArray(reviewed) ? reviewed : reviewed.entries || [reviewed];
  const { history: next, report } = mergePatchHistory(history, incoming, option('--verified'), option('--checked-through'));
  console.log(report.join('\n'));
  if (args.includes('--dry-run')) { console.log('Dry run: no files changed.'); return; }
  await mkdir(PRIVATE, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(PRIVATE, `patch-history-${stamp}.json`);
  await writeFile(backup, JSON.stringify(history, null, 2) + '\n', { flag: 'wx' });
  const temporary = `${HISTORY}.tmp`;
  await writeFile(temporary, JSON.stringify(next, null, 2) + '\n');
  await rename(temporary, HISTORY);
  console.log(`Saved ${HISTORY}\nBackup: ${backup}\nReview the diff before committing; no Git commands were run.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
