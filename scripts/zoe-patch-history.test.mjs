import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validatePatchEntries, mergePatchHistory } from './zoe-patch-history-source.mjs';

const entry = () => ({
  patch: '26.24', releaseDate: '2026-12-09', summary: 'Reviewed maintenance fixture',
  changes: [{ classification: 'Adjustment', ability: 'Q', description: 'Fixture description', previousValue: 'before', newValue: 'after' }],
  sources: [{ title: 'Riot source fixture', url: 'https://www.leagueoflegends.com/en-us/news/game-updates/' }],
  authorCommentary: ''
});
const history = entries => ({ schemaVersion: 1, entries, coverage: { complete: false, gaps: ['Keep this unresolved gap'], checkedThroughPatch: '26.23' } });

test('the checked-in patch dataset validates and has explicit source coverage', async () => {
  const data = JSON.parse(await readFile(new URL('../zoe/data/patch-history.json', import.meta.url), 'utf8'));
  assert.deepEqual(validatePatchEntries(data.entries), []);
  assert.equal(data.entries.at(-1).patch, '7.23');
  assert.ok(data.coverage.gaps.length);
  assert.ok(data.undatedChanges.some(change => change.ability === 'W'));
  assert.ok(data.entries.some(patch => patch.changes.some(change => change.effectiveDate === '2017-11-22')));
});

test('merging cannot replace existing commentary and does not mutate either input', () => {
  const original = entry();
  original.authorCommentary = 'My manually authored observations';
  const current = history([original]);
  const incoming = entry();
  incoming.authorCommentary = 'Unwanted replacement';
  incoming.changes[0].newValue = 'corrected after';
  const before = JSON.stringify(current), inputBefore = JSON.stringify(incoming);
  const result = mergePatchHistory(current, [incoming], '2026-12-01');
  assert.equal(result.history.entries[0].authorCommentary, original.authorCommentary);
  assert.equal(result.history.entries[0].changes.length, 1);
  assert.equal(result.history.entries[0].changes[0].newValue, 'corrected after');
  assert.equal(JSON.stringify(current), before);
  assert.equal(JSON.stringify(incoming), inputBefore);
  assert.deepEqual(result.history.coverage.gaps, ['Keep this unresolved gap']);
});

test('repeat imports are idempotent and merge source URLs without duplicates', () => {
  const incoming = entry();
  const first = mergePatchHistory(history([]), [incoming], '2026-12-01').history;
  const second = mergePatchHistory(first, [incoming], '2026-12-01').history;
  assert.deepEqual(second, first);
  assert.equal(second.entries[0].sources.length, 1);
});

test('zero-padded patch aliases do not create duplicate patch records', () => {
  const original = entry(); original.patch = '26.09'; original.releaseDate = '2026-04-29';
  const incoming = structuredClone(original); incoming.patch = '26.9';
  const result = mergePatchHistory(history([original]), [incoming], '2026-12-01');
  assert.equal(result.history.entries.length, 1);
  assert.ok(validatePatchEntries([original, incoming]).some(error => error.includes('duplicate patch')));
});

test('new patches are sorted without discarding existing events or undated records', () => {
  const old = entry(); old.patch = '26.21'; old.releaseDate = '2026-10-21';
  const current = history([old]); current.undatedChanges = [{ description: 'Preserve unknown-patch data' }];
  const result = mergePatchHistory(current, [entry()], '2026-12-01', '26.24');
  assert.equal(result.history.entries[0].patch, '26.24');
  assert.equal(result.history.entries[1].patch, '26.21');
  assert.equal(result.history.coverage.checkedThroughPatch, '26.24');
  assert.deepEqual(result.history.undatedChanges, current.undatedChanges);
});

test('invalid imported entries are rejected before replacement', () => {
  const invalid = entry();
  invalid.releaseDate = '2026-02-30';
  invalid.sources[0].url = 'javascript:alert(1)';
  invalid.changes[0].classification = 'Invented';
  const errors = validatePatchEntries([invalid]);
  assert.ok(errors.some(error => error.includes('release date')));
  assert.ok(errors.some(error => error.includes('HTTPS')));
  assert.ok(errors.some(error => error.includes('classification')));
  assert.throws(() => mergePatchHistory(history([]), [invalid], '2026-12-01'));
  assert.throws(() => mergePatchHistory(history([]), [entry()], '2026-02-30'), /verification date/);
});
