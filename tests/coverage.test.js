import assert from 'node:assert/strict';
import test from 'node:test';
import {evidence} from '../app/readings.js';
import {desk} from './support.js';

test('按天覆盖保留部分支持和部分反证，日期边界两端都算实际覆盖', t => {
  const app = desk(t);
  const id = app.create({from: 1, through: 14});
  app.cite(id, 'notice');
  app.cite(id, 'rounds');
  app.cite(id, 'room', 1, 'contrary');
  app.cite(id, 'old-log');
  const report = evidence(app.load(), id);
  assert.equal(report.outcome, 'insufficient');
  assert.equal(report.excluded, 4);
  assert.equal(report.coverage.mixed, 6);
  assert.equal(report.coverage.unsupported, 5);
  assert.deepEqual(report.coverage.spans.map(item => [item.from, item.through, item.label]), [
    [1, 1, 'single'], [2, 3, 'multiple'], [4, 9, 'mixed'],
    [10, 10, 'multiple'], [11, 12, 'single'], [13, 14, 'single'],
  ]);
  assert.deepEqual(report.coverage.spans.at(-1).support, ['archive']);
  assert.deepEqual(report.supports, []);
});

test('原版引用适用地区和新档期范围可以在相邻工作版分别复算', t => {
  const app = desk(t);
  const id = app.create();
  app.cite(id, 'notice');
  const former = app.load();
  app.act('amend', {id, statement: '公开说明待勘误', district: 'harbor', from: 19, through: 25});
  const next = evidence(app.load(), id);
  assert.equal(next.references[0].scope, 'another_period');
  assert.deepEqual(next.coverage.spans, [{from: 19, through: 25, support: [], contrary: [], label: 'none'}]);
  assert.equal(next.coverage.unsupported, 7);
  assert.equal(evidence(app.load(former.version), id).references[0].scope, 'applies');
  assert.equal(evidence(app.load(former.version), id).summary.statement, former.claims[id].statement);
});
