import assert from 'node:assert/strict';
import test from 'node:test';
import {announcement, announcements, compare, decision, noticeText} from '../app/readings.js';
import {filingChanges} from '../app/work-history.js';
import {integrity} from '../room/verify.js';
import {desk, notice, reference, review} from './support.js';

test('旧公告独立于新工作状态和后续重审，修订签发保留版次链', t => {
  const app = desk(t);
  const id = app.supported();
  const {noticeId} = app.act('release', {id, ...notice});
  const older = app.load();
  const old = announcement(older, noticeId);
  const frozen = noticeText(old);
  assert.equal(old.conclusion, 'supported');
  assert.equal(old.references.length, 2);
  assert.match(frozen, /第一|第1版/u);
  assert.throws(() => app.act('release', {id, ...notice}), {code: 'already_published'});
  assert.throws(() => app.act('review', {id, ...review}), {code: 'review_exists'});
  app.act('detach', {id, key: 'rounds:1:1', reason: '现场记录需要另行核对'});
  const current = app.load();
  const gap = filingChanges(older, current, id);
  assert.equal(gap.before.outcome, 'supported');
  assert.equal(gap.after.outcome, 'insufficient');
  assert.equal(gap.after.phase, '待重审');
  assert.deepEqual(gap.references.removed.map(item => item.key), ['rounds:1:1']);
  assert.equal(gap.actions[0].reason, '现场记录需要另行核对');
  assert.deepEqual(announcement(current, noticeId), old);
  app.act('review', {id, ...review, outcome: 'insufficient'});
  const second = app.act('release', {id, ...notice, heading: '更正核验'});
  const final = app.load();
  assert.deepEqual(announcements(final, id).items.map(item => item.id), [second.noticeId, noticeId]);
  assert.equal(compare(final, noticeId, second.noticeId).removed[0].key, 'rounds:1:1');
  assert.equal(noticeText(announcement(final, noticeId)), frozen);
  assert.equal(announcement(final, second.noticeId).supersedes, noticeId);
});

test('同一陈述更正范围后旧稿与新稿分别解释引用适用性', t => {
  const app = desk(t);
  const id = app.supported();
  const first = app.act('release', {id, ...notice});
  const before = app.load();
  app.act('amend', {id, statement: '邻区阅读点周末晨间可使用', district: 'hill', from: 4, through: 9});
  const refiled = app.load();
  const old = decision(refiled, id);
  assert.equal(old.review.outcome, 'supported');
  assert.equal(old.deduced, '依据不足');
  assert.equal(old.summary.phase, 'needs_review');
  assert.equal(old.publicationDraft, null);
  assert.throws(() => app.act('archive', {id, reason: '申请归档'}), {code: 'unreviewed'});
  const changes = filingChanges(before, refiled, id);
  assert.equal(changes.before.scope.district, 'harbor');
  assert.equal(changes.after.scope.district, 'hill');
  assert.deepEqual(changes.references.updated.map(item => item.after.scope), ['another_district', 'another_district']);
  assert.throws(() => filingChanges(refiled, before, id), {code: 'version_order'});
  assert.throws(() => filingChanges(app.load(0), refiled, id), {code: 'not_found'});
  app.act('review', {id, ...review, outcome: 'insufficient'});
  const second = app.act('release', {id, ...notice});
  const state = app.load();
  const delta = compare(state, first.noticeId, second.noticeId);
  assert.equal(delta.changed.length, 2);
  assert.ok(delta.changed.every(item => item.before.scope === 'applies'));
  assert.ok(delta.changed.every(item => item.after.scope === 'another_district'));
  assert.match(noticeText(announcement(state, first.noticeId)), /港湾片区/u);
  assert.match(noticeText(announcement(state, second.noticeId)), /松岭片区/u);
});

test('归档停止后续办理并允许继续查历史，跨陈述不能比较公告', t => {
  const app = desk(t);
  const first = app.supported();
  const a = app.act('release', {id: first, ...notice});
  const second = app.supported();
  const b = app.act('release', {id: second, ...notice, heading: '另一条陈述'});
  app.act('archive', {id: first, reason: '核验已交档'});
  const before = app.load();
  assert.equal(decision(before, first).summary.phase, 'closed');
  assert.equal(decision(before, first).events.at(-1).reason, '核验已交档');
  for (const [action, fields] of [
    ['archive', {reason: '再归档'}], ['attach', reference('room')],
    ['detach', {key: 'notice:1:1', reason: '调整'}], ['release', notice], ['review', review],
  ]) assert.throws(() => app.act(action, {id: first, ...fields}), {code: 'archived'});
  assert.throws(() => compare(before, a.noticeId, b.noticeId), {code: 'unrelated'});
  assert.deepEqual(app.load(), before);
  assert.equal(announcements(before, first).items[0].id, a.noticeId);
  assert.equal(announcements(before).items.length, 2);
});

test('一致性审计识别原文偏离、当前判断和公告绑定失真', t => {
  const app = desk(t);
  const id = app.supported();
  app.act('release', {id, ...notice});
  const state = app.load();
  assert.equal(integrity(state), true);
  const edited = structuredClone(state);
  edited.claims[id].references['notice:1:1'].quote = '拼接后的引用';
  assert.throws(() => integrity(edited), /原文摘录不一致/u);
  const falseReview = structuredClone(state);
  falseReview.claims[id].review.outcome = 'disputed';
  assert.throws(() => integrity(falseReview), /核验依据不一致/u);
  const history = structuredClone(state);
  history.claims[id].events[2].record = 1;
  assert.throws(() => integrity(history), /操作版次不一致/u);
  const pasted = structuredClone(state);
  pasted.notices['N-001'].supersedes = 'N-888';
  assert.throws(() => integrity(pasted), /公告谱系不一致/u);
  pasted.notices['N-001'].supersedes = null;
  pasted.notices['N-001'].claimId = 'C-888';
  assert.throws(() => integrity(pasted), /签发版本不一致/u);
});
