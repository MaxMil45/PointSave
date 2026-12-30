import assert from 'node:assert/strict';
import test from 'node:test';
import { outcomes, trialSummary } from './outcomes.mjs';

test('planned trials report missing targets and never count gone images as attempts', () => {
  const planned = [{ id: 1, eligible: true }, { id: 2, eligible: true }, { id: 3, eligible: true }];
  const result = trialSummary([{ id: 1, status: 'gone' }, { id: 2, status: 'low' }], {}, planned);
  assert.equal(result.missing, 1);
  assert.equal(result.promptRate, 1);
  assert.equal(result.automaticAccuracy, null);
  assert.throws(() => trialSummary([{ id: 4 }], {}, planned));
});

const rows = ['ok', 'ok', 'ok', 'low', 'unsure', 'gone', 'error'].map((status, id) =>
  ({ status, id, path: status === 'ok' ? id + '.png' : undefined }));

test('reused numeric IDs cannot cross trial boundaries', () => {
  const batch = [{ runId: 'A', id: 1, path: 'one.png' }];
  const plan = [{ runId: 'A', id: 1, eligible: true }];
  const review = { runId: 'A', verdicts: { 1: 'correct' } };
  assert.equal(trialSummary(batch, review, plan).correct, 1);
  assert.equal(outcomes(batch).pending, 1);
  assert.throws(() => outcomes(batch, { 1: 'correct' }), /Review run/);
  assert.throws(() => outcomes(batch, { ...review, runId: 'B' }), /Review run/);
  assert.throws(() => outcomes([...batch, { id: 2 }]), /Mixed/);
  assert.throws(() => trialSummary(batch, review, [{ ...plan[0], runId: 'B' }]), /Target run/);
});

test('automatic accuracy excludes gone and pending targets while reconciling totals', () => {
  const plan = [
    { runId: 'T', id: 1, eligible: true },
    { runId: 'T', id: 2, eligible: true },
    { runId: 'T', id: 3, eligible: true },
    { runId: 'T', id: 4, eligible: true },
  ];
  const batch = [
    { runId: 'T', id: 1, status: 'ok', path: '1.png' },
    { runId: 'T', id: 2, status: 'ok', path: '2.png' },
    { runId: 'T', id: 3, status: 'ok', path: '3.png' },
    { runId: 'T', id: 4, status: 'gone' },
  ];
  const review = { runId: 'T', verdicts: { 1: 'correct', 2: 'wrong', 3: 'pending' } };
  const summary = trialSummary(batch, review, plan);
  assert.equal(summary.correct, 1);
  assert.equal(summary.wrong, 1);
  assert.equal(summary.pending, 1);
  assert.equal(summary.gone, 1);
  assert.equal(summary.missing, 0);
  assert.equal(summary.automaticAccuracy, 0.5);
});

test('unreviewed downloads never count as correct', () => {
  assert.deepEqual(outcomes(rows, { 0: 'wrong', 1: 'correct' }),
    { correct: 1, wrong: 1, pending: 1, prompts: 2, failures: 1, gone: 1 });
});
test('reject ambiguous or mismatched reviews', () => {
  for (const review of [{ 1: 'yes' }, { 9: 'wrong' }, { 3: 'correct' }])
    assert.throws(() => outcomes(rows, review));
  assert.throws(() => outcomes([...rows, rows[0]]));
  assert.throws(() => outcomes([]));
  assert.throws(() => outcomes([{}]));
  assert.throws(() => outcomes(rows, []));
});
