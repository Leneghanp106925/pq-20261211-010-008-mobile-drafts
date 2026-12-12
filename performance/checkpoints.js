import assert from 'node:assert/strict';

const expected = {
  inbox: {
    required: ['/api/desk'],
    forbidden: ['/api/sources', '/api/decision/', '/api/notices', '/api/evidence/', '/api/drafts/'],
  },
  materials: {required: ['/api/evidence/C-001', '/api/sources', '/api/source-pair/notice'], forbidden: ['/api/notices', '/api/decision/']},
  review: {required: ['/api/decision/C-001', '/api/apply/review', '/api/apply/release'], forbidden: ['/api/notices']},
  notice: {required: ['/api/notices/N-001'], forbidden: ['/api/delta']},
  revisit: {required: ['/api/delta', '/api/notices/N-001'], forbidden: []},
};

export function judgeRequests(result) {
  for (const item of result.stages) {
    const expectations = expected[item.name];
    assert.ok(expectations, '未知浏览器阶段');
    for (const desired of expectations.required) {
      assert.ok(item.api.includes(desired), item.name + ' 缺少实际请求 ' + desired);
    }
    for (const prohibited of expectations.forbidden) {
      assert.ok(!item.api.some(path => path.startsWith(prohibited)), item.name + ' 请求了不需要的资料 ' + prohibited);
    }
    assert.ok(item.shift <= 0.05, item.name + ' 布局变化超出移动端稳定范围');
  }
  assert.ok(result.stages[0].paint > 0, '缺少浏览器首次内容绘制样本');
}

export function confirmStages(left, right) {
  assert.deepEqual(left.stages.map(item => item.name), right.stages.map(item => item.name));
  judgeRequests(left);
  judgeRequests(right);
}
