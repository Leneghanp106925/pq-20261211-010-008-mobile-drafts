import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {repository} from '../app/store.js';
import {evidence} from '../app/readings.js';
import {spare, statement} from './support.js';

function open(app, fields = {}) {
  return app.apply('open', 'open_case_1', {version: 0, ...statement, ...fields}).claimId;
}

test('草稿保留材料版次、段落、性质与说明，未办理前不计入证据', t => {
  const app = repository(':memory:');
  t.after(() => app.close());
  const id = open(app);
  const saved = app.saveDraft('draft_save_1', {
    claimId: id, baseVersion: 1, sourceId: 'notice', edition: 1, paragraph: 2,
    orientation: 'contrary', note: '先记下这一段',
  });
  assert.equal(saved.draftId, 'D-001');
  assert.equal(saved.draft.source.edition, 1);
  assert.equal(saved.draft.paragraph, 2);
  assert.equal(saved.draft.orientation, 'contrary');
  assert.equal(saved.draft.note, '先记下这一段');
  assert.equal(evidence(app.load(), id).references.length, 0, '草稿不能计入证据');
  assert.deepEqual(app.draftCounts(), {[id]: 1});

  const edited = app.saveDraft('draft_save_2', {
    claimId: id, draftId: saved.draftId, note: '补写后的说明',
  });
  assert.equal(edited.draft.paragraph, 2, '只改说明时保留原段落');
  assert.equal(edited.draft.orientation, 'contrary');
  assert.equal(edited.draft.note, '补写后的说明');
  assert.equal(edited.draft.createdAt, saved.draft.createdAt);
});

test('陈述变动后必须核对差异并确认，之后才可按新版办理同一条旧草稿', t => {
  const app = repository(':memory:');
  t.after(() => app.close());
  const id = open(app);
  const {draftId} = app.saveDraft('draft_save_1', {
    claimId: id, baseVersion: 1, sourceId: 'notice', edition: 1, paragraph: 1,
    orientation: 'support', note: '原公告表述',
  });
  app.apply('amend', 'amend_case_1', {
    id, version: 1, statement: '港湾阅读服务周末晨间开放', district: 'harbor', from: 5, through: 9,
  });
  const moved = app.drafts(id);
  assert.equal(moved.items.length, 1);
  assert.equal(moved.items[0].changed, true);
  assert.deepEqual(moved.items[0].difference.scope.before, {district: 'harbor', from: 4, through: 8});
  assert.deepEqual(moved.items[0].difference.scope.after, {district: 'harbor', from: 5, through: 9});
  assert.equal(moved.items[0].difference.applies.before, 'applies');
  assert.equal(moved.items[0].difference.applies.after, 'applies');

  assert.throws(() => app.apply('attach', 'attach_case_1', {
    version: 2, id, sourceId: 'notice', edition: 1, paragraph: 1,
    orientation: 'support', note: '原公告表述', draftId,
  }), {code: 'draft_changed'});
  assert.equal(app.load().version, 2);
  assert.equal(evidence(app.load(), id).references.length, 0);

  assert.throws(() => app.confirmDraft('draft_conf_stale', {
    draftId, seen: {statement: '港湾阅读服务周末晨间开放', scope: {district: 'harbor', from: 4, through: 8}},
  }), {code: 'draft_changed'});

  const confirmed = app.confirmDraft('draft_conf_1', {
    draftId, seen: {statement: '港湾阅读服务周末晨间开放', scope: {district: 'harbor', from: 5, through: 9}},
  });
  assert.equal(confirmed.draft.changed, false);
  assert.equal(confirmed.draft.base.version, 2);
  app.apply('attach', 'attach_case_2', {
    version: 2, id, sourceId: 'notice', edition: 1, paragraph: 1,
    orientation: 'support', note: '原公告表述', draftId,
  });
  const applied = evidence(app.load(), id);
  assert.equal(applied.references.length, 1);
  assert.equal(applied.references[0].orientation, 'support');
  assert.deepEqual(app.drafts(id).items, [], '办理后草稿不再可续填');
  assert.equal(app.draftCounts()[id], undefined);
});

test('草稿按陈述隔离，切换材料不覆盖他人页面，放弃后不可再办理', t => {
  const app = repository(':memory:');
  t.after(() => app.close());
  const first = open(app);
  const second = app.apply('open', 'open_case_2', {
    version: 1, statement: '另一条陈述', district: 'hill', from: 1, through: 4,
  }).claimId;
  const harbor = app.saveDraft('draft_save_1', {
    claimId: first, baseVersion: 2, sourceId: 'notice', edition: 1, paragraph: 1,
    orientation: 'support', note: '港湾',
  });
  const hill = app.saveDraft('draft_save_2', {
    claimId: second, baseVersion: 2, sourceId: 'hill', edition: 1, paragraph: 1,
    orientation: 'context', note: '松岭',
  });
  assert.deepEqual(app.drafts(first).items.map(item => item.id), [harbor.draftId]);
  assert.deepEqual(app.drafts(second).items.map(item => item.id), [hill.draftId]);
  assert.throws(() => app.saveDraft('draft_save_3', {
    claimId: first, draftId: hill.draftId, note: '串案',
  }), {code: 'draft_claim'});
  assert.throws(() => app.apply('attach', 'attach_case_1', {
    version: 2, id: second, sourceId: 'hill', edition: 1, paragraph: 1,
    orientation: 'context', note: '松岭', draftId: harbor.draftId,
  }), {code: 'draft_claim'});
  app.discardDraft('draft_discard_1', {draftId: harbor.draftId});
  assert.deepEqual(app.drafts(first).items, []);
  assert.throws(() => app.apply('attach', 'attach_case_2', {
    version: 2, id: first, sourceId: 'notice', edition: 1, paragraph: 1,
    orientation: 'support', note: '港湾', draftId: harbor.draftId,
  }), {code: 'draft_missing'});
  assert.equal(app.load().version, 2);
});

test('刷新后仍可取回未办理草稿，重放原草稿操作不会重复入账', async t => {
  const filename = join(await spare(t), 'drafts.sqlite');
  const first = repository(filename, () => new Date('2026-12-11T07:00:00Z'));
  const id = open(first);
  const saved = first.saveDraft('draft_save_1', {
    claimId: id, baseVersion: 1, sourceId: 'notice', edition: 1, paragraph: 1,
    orientation: 'support', note: '刷新前填写',
  });
  first.close();
  const second = repository(filename);
  t.after(() => second.close());
  const restored = second.drafts(id);
  assert.equal(restored.items[0].id, saved.draftId);
  assert.equal(restored.items[0].note, '刷新前填写');
  const replay = second.saveDraft('draft_save_1', {
    claimId: id, baseVersion: 1, sourceId: 'notice', edition: 1, paragraph: 1,
    orientation: 'support', note: '刷新前填写',
  });
  assert.equal(replay.duplicate, true);
  assert.equal(second.drafts(id).items.length, 1);
});

test('一个陈述的多条草稿互不影响，可按各自版次继续', t => {
  const app = repository(':memory:');
  t.after(() => app.close());
  const id = open(app);
  const one = app.saveDraft('draft_save_1', {
    claimId: id, baseVersion: 1, sourceId: 'notice', edition: 1, paragraph: 1,
    orientation: 'support', note: '原版',
  });
  const two = app.saveDraft('draft_save_2', {
    claimId: id, baseVersion: 1, sourceId: 'notice', edition: 2, paragraph: 1,
    orientation: 'contrary', note: '更正版',
  });
  assert.deepEqual(app.drafts(id).items.map(item => [item.id, item.source.edition]), [
    [one.draftId, 1], [two.draftId, 2],
  ]);
  app.apply('attach', 'attach_case_1', {
    version: 1, id, sourceId: 'notice', edition: 2, paragraph: 1,
    orientation: 'contrary', note: '更正版', draftId: two.draftId,
  });
  assert.deepEqual(app.drafts(id).items.map(item => item.id), [one.draftId]);
});

test('草稿只绑定陈述内容和范围，不占用陈述记录版次', t => {
  const app = repository(':memory:');
  t.after(() => app.close());
  const id = open(app);
  app.saveDraft('draft_save_1', {
    claimId: id, baseVersion: 1, sourceId: 'notice', edition: 1, paragraph: 1,
    orientation: 'support', note: '待定',
  });
  assert.equal(app.load().version, 1);
  assert.equal(app.load().claims[id].record, 1);
  assert.equal(app.drafts(id).version, 1);
});
