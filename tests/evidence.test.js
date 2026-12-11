import assert from 'node:assert/strict';
import test from 'node:test';
import {applies, capture, basis} from '../sources/citations.js';
import {compareParagraphs, compareVersions} from '../sources/revisions.js';
import {decision, evidence, landing, sources, document} from '../app/readings.js';
import {desk, notice, reference, review} from './support.js';

test('同一事实根只计一次，不适用的地区与部分时段不作整条证据', t => {
  const app = desk(t);
  const id = app.create();
  app.cite(id, 'notice');
  app.cite(id, 'digest');
  const existing = evidence(app.load(), id);
  assert.equal(existing.outcome, 'insufficient');
  assert.deepEqual(existing.supports, ['library']);
  assert.deepEqual(existing.categories[0].versions, ['notice:1', 'digest:1']);
  app.cite(id, 'hill', 1, 'contrary');
  const partial = app.create({from: 2, through: 9});
  app.cite(partial, 'notice');
  app.cite(partial, 'room', 1, 'contrary');
  const partly = evidence(app.load(), partial);
  assert.equal(partly.outcome, 'insufficient');
  assert.equal(partly.excluded, 1);
  assert.deepEqual(partly.coverage.spans.map(item => [item.from, item.through, item.label]), [[2, 3, 'single'], [4, 9, 'mixed']]);
  const before = evidence(app.load(), id);
  assert.equal(before.references.at(-1).scope, 'another_district');
  app.cite(id, 'rounds');
  const current = evidence(app.load(), id);
  assert.deepEqual(current.supports, ['library', 'volunteer']);
  assert.equal(current.outcome, 'supported');
  assert.equal(current.excluded, 1);
  assert.equal(current.coverage.unsupported, 0);
});

test('完整适用反证造成冲突，正式核验以证据为准且允许保留初次签发', t => {
  const app = desk(t);
  const id = app.supported();
  const first = app.act('release', {id, ...notice});
  const prev = app.load();
  app.cite(id, 'room', 1, 'contrary');
  const newer = app.load();
  assert.equal(decision(newer, id).summary.phase, 'needs_review');
  assert.equal(decision(newer, id).review.outcome, 'supported');
  assert.equal(decision(newer, id).deduced, '存在冲突');
  assert.throws(() => app.act('review', {id, ...review}), {code: 'basis_conflict', details: {
    label: '存在冲突', expected: 'disputed', received: '有独立支持',
  }});
  assert.throws(() => app.act('release', {id, ...notice}), {code: 'unreviewed'});
  assert.deepEqual(app.load(), newer);
  app.act('review', {id, ...review, outcome: 'disputed'});
  const second = app.act('release', {id, ...notice, heading: '次轮核验'});
  const latest = app.load();
  assert.equal(latest.notices[second.noticeId].supersedes, first.noticeId);
  assert.deepEqual(latest.notices[first.noticeId], prev.notices[first.noticeId]);
  assert.equal(latest.notices[second.noticeId].conclusion, 'disputed');
  assert.equal(landing(latest).publications, 2);
});

test('移除与重分类需要重审且快照保留原引用', t => {
  const app = desk(t);
  const id = app.supported();
  const first = app.load();
  app.act('attach', {id, ...reference('rounds', 1, 'context')});
  const edited = app.load();
  assert.equal(edited.claims[id].events.at(-1).type, 'reclassified');
  assert.equal(evidence(edited, id).outcome, 'insufficient');
  assert.equal(evidence(app.load(first.version), id).outcome, 'supported');
  assert.throws(() => app.act('attach', {id, ...reference('rounds', 1, 'context')}), {code: 'unchanged'});
  assert.throws(() => app.act('detach', {id, key: 'notice:1:1', reason: '  '}), {code: 'invalid_text'});
  assert.deepEqual(app.load(), edited);
  app.act('detach', {id, key: 'notice:1:1', reason: '使用更正公告'});
  app.cite(id, 'notice', 2, 'contrary');
  const changed = evidence(app.load(), id);
  assert.equal(changed.outcome, 'contradicted');
  assert.deepEqual(changed.contrary, ['library']);
  assert.equal(changed.references.some(item => item.key === 'notice:1:1'), false);
  assert.equal(changed.references.find(item => item.key === 'notice:2:1').quote,
    '周末晨间服务调整为下午开放，晨间服务暂停。');
});

test('日期采用闭区间，数据库拒绝错误片区和空陈述', t => {
  const app = desk(t);
  const claim = {district: 'harbor', from: 4, through: 8};
  assert.equal(applies(claim, {district: 'harbor', start: 4, end: 8}), 'applies');
  assert.equal(applies(claim, {district: 'harbor', start: 8, end: 10}), 'partially_applies');
  assert.equal(applies(claim, {district: 'harbor', start: 9, end: 10}), 'another_period');
  assert.equal(applies(claim, {district: 'hill', start: 4, end: 8}), 'another_district');
  for (const fields of [
    {from: 0}, {from: 9}, {through: 32}, {district: 'constructor'},
    {statement: ' '}, {statement: '一'.repeat(161)}, {through: 4.5},
  ]) {
    assert.throws(() => app.create(fields));
    assert.equal(app.load().version, 0);
  }
  assert.equal(app.create(), 'C-001');
});

test('材料目录可定向读取原版与更正版，段落固定而引用附注可更新', () => {
  const index = sources();
  assert.equal(index.filter(item => item.id === 'notice').length, 2);
  assert.ok(!Object.hasOwn(index[0], 'paragraphs'));
  const first = document('notice', 1);
  assert.equal(first.paragraphs.length, 2);
  assert.throws(() => document('notice', 3), {code: 'source_missing'});
  const firstCapture = capture({...reference('notice'), note: '编辑说明', quote: '不能覆盖原文'});
  assert.equal(firstCapture.quote, first.paragraphs[0]);
  assert.equal(firstCapture.note, '编辑说明');
  assert.throws(() => capture({...reference('notice'), paragraph: 0}), {code: 'invalid_number'});
  assert.throws(() => capture({...reference('notice'), orientation: 'unknown'}), {code: 'bad_orientation'});
  assert.equal(basis({scope: {}, references: {}}).outcome, 'insufficient');
});

test('按段落原文比较重复行及重新编号，保留序列的共同部分', () => {
  const diff = compareParagraphs(['甲', '同', '乙', '同'], ['甲', '乙', '不同', '同']);
  assert.deepEqual(diff.together.map(item => [item.from, item.to, item.text]), [[1, 1, '甲'], [3, 2, '乙'], [4, 4, '同']]);
  assert.deepEqual(diff.deleted, [{paragraph: 2, text: '同'}]);
  assert.deepEqual(diff.inserted, [{paragraph: 3, text: '不同'}]);
  const revision = compareVersions('notice', 1, 2);
  assert.equal(revision.scopeChanged, false);
  assert.equal(revision.deleted.length, 2);
  assert.match(revision.inserted[0].text, /晨间服务暂停/u);
  assert.equal(compareVersions('notice', 1, 3), null);
});
