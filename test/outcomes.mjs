import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// The saved file must be compared with the intended target by a reviewer.
export function outcomes(rows, verdicts = {}) {
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('No trial rows');
  if (!verdicts || typeof verdicts !== 'object' || Array.isArray(verdicts)) throw new Error('Expected verdict map');
  const runId = rows[0].runId;
  if (rows.some(row => row.runId !== runId)) throw new Error('Mixed trial rows');
  if (runId !== undefined) {
    if (typeof runId !== 'string' || !runId) throw new Error('Invalid run ID');
    if (Object.keys(verdicts).length) {
      if (verdicts.runId !== runId) throw new Error('Review run mismatch');
      verdicts = verdicts.verdicts;
      if (!verdicts || typeof verdicts !== 'object' || Array.isArray(verdicts)) throw new Error('Expected verdict map');
    }
  }
  const counts = { correct: 0, wrong: 0, pending: 0, prompts: 0, failures: 0, gone: 0 };
  const ids = new Set();
  for (const row of rows) {
    if (!Number.isSafeInteger(row.id) || row.id < 0) throw new Error('Invalid target id');
    const id = String(row.id);
    if (ids.has(id)) throw new Error('Duplicate target ' + id);
    ids.add(id);
    if (row.path) {
      const result = Object.hasOwn(verdicts, id) ? verdicts[id] : 'pending';
      if (!['correct', 'wrong', 'pending'].includes(result)) throw new Error('Invalid verdict for ' + id);
      counts[result]++;
    } else {
      if (Object.hasOwn(verdicts, id)) throw new Error('No saved file for ' + id);
      if (['low', 'unsure'].includes(row.status)) counts.prompts++;
      else if (row.status === 'gone') counts.gone++;
      else counts.failures++;
    }
  }
  for (const id of Object.keys(verdicts)) if (!ids.has(id)) throw new Error('Unknown target ' + id);
  return counts;
}

export function trialSummary(rows, verdicts, targets) {
  const counts = outcomes(rows, verdicts);
  if (targets.some(t => t.runId !== rows[0].runId)) throw new Error('Target run mismatch');
  const planned = targets.filter(t => t.eligible);
  const ids = new Set(planned.map(t => t.id));
  if (ids.size !== planned.length || rows.some(r => !ids.has(r.id))) throw new Error('Target list mismatch');
  const attempted = rows.length - counts.gone;
  const missing = planned.length - rows.length;
  return { ...counts, planned: planned.length, missing, attempted,
    promptRate: attempted ? counts.prompts / attempted : null,
    automaticAccuracy: counts.correct + counts.wrong ? counts.correct / (counts.correct + counts.wrong) : null };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const load = file => JSON.parse(readFileSync(file, 'utf8'));
  const rows = load(process.argv[2]);
  const verdicts = process.argv[3] ? load(process.argv[3]) : {};
  const result = process.argv[4] ? trialSummary(rows, verdicts, load(process.argv[4]).targets) : outcomes(rows, verdicts);
  console.log(result);
  if (result.wrong || result.pending || result.missing || !result.correct) process.exitCode = 1;
}
