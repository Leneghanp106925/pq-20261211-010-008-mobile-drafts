import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {repository} from '../app/store.js';
import {decision, evidence} from '../app/readings.js';
import {desk, notice, reference, review, spare, statement} from './support.js';

test('连接重启后取回确切原回执和工作版本，不重复增加引用记录', async t => {
  const filename = join(await spare(t), 'journal.sqlite');
  const first = repository(filename, () => new Date('2026-12-11T06:10:00Z'));
  const {claimId} = first.apply('open', 'case_req_01', {version: 0, ...statement});
  const opened = {version: 1, id: claimId, ...reference('rounds')};
  const receipt = first.apply('attach', 'cite_req_01', opened);
  assert.equal(receipt.version, 2);
  assert.equal(receipt.at, '2026-12-11T06:10:00.000Z');
  first.close();
  const second = repository(filename);
  t.after(() => second.close());
  assert.deepEqual(second.apply('attach', 'cite_req_01', {...reference('rounds'), id: claimId, version: 1}),
    {...receipt, duplicate: true});
  assert.equal(second.load().version, 2);
  const these = evidence(second.load(), claimId);
  assert.equal(these.references.length, 1);
  assert.equal(these.summary.record, 2);
  assert.equal(evidence(second.load(1), claimId).references.length, 0);
  assert.deepEqual(second.load(0).claims, {});
  assert.equal(decision(second.load(), claimId).events.length, 2);
});

test('并行连接在同一版提交时只接受其中一个，原操作仍可读取', async t => {
  const filename = join(await spare(t), 'multi.sqlite');
  const left = desk(t, filename);
  const right = desk(t, filename);
  const id = left.create();
  const shared = right.load();
  const mine = {id, version: shared.version, ...reference('notice')};
  const other = {id, version: shared.version, ...reference('rounds')};
  const confirm = left.apply('attach', 'left_case_01', mine);
  assert.throws(() => right.apply('attach', 'right_case_01', other), {code: 'stale', details: {version: 2}});
  assert.throws(() => right.apply('attach', 'left_case_01', other), {code: 'op_changed'});
  assert.deepEqual(right.apply('attach', 'left_case_01', mine), {...confirm, duplicate: true});
  const result = right.apply('attach', 'right_case_01', {...other, version: 2});
  assert.equal(result.duplicate, false);
  assert.equal(result.version, 3);
  assert.deepEqual(left.load(shared.version), shared);
  assert.deepEqual(evidence(left.load(), id).supports, ['library', 'volunteer']);
  assert.equal(decision(left.load(), id).summary.phase, 'collecting');
});

test('失败的审核和签发不占号、不提交操作，不改变快照', t => {
  const app = desk(t);
  const id = app.create();
  const attempt = {id, version: 1, ...review};
  assert.throws(() => app.apply('review', 'review_outcome1', attempt), {code: 'basis_conflict'});
  assert.throws(() => app.apply('release', 'release_outcome1', {id, version: 1, ...notice}), {code: 'unreviewed'});
  assert.equal(app.load().version, 1);
  assert.equal(app.load().nextPublication, 1);
  const outcome = app.apply('review', 'review_outcome1', {...attempt, outcome: 'insufficient'});
  assert.equal(outcome.duplicate, false);
  assert.equal(outcome.version, 2);
  assert.equal(app.apply('release', 'release_outcome1', {id, version: 2, ...notice}).noticeId, 'N-001');
  assert.equal(app.load().claims[id].events.length, 3);
});

test('严格批次版本与操作号校验，序号不存在时明确返回', t => {
  const app = desk(t);
  for (const version of [undefined, null, '0', -1, 1.5, Infinity]) {
    assert.throws(() => app.apply('open', 'change_200', {...statement, version}), {code: 'invalid_number'});
  }
  assert.throws(() => app.apply('open', 'short', {...statement, version: 0}), {code: 'invalid_operation'});
  assert.throws(() => app.apply('open', 'request_x', '{}'), {code: 'bad_packet'});
  assert.throws(() => app.load(9), {code: 'version_missing'});
  const first = app.create();
  assert.equal(app.load().claims[first].scope.through, 8);
  assert.throws(() => app.act('foo', {id: first}), {code: 'not_found'});
  assert.equal(app.load().version, 1);
});
