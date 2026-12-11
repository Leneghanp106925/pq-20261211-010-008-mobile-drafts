import assert from 'node:assert/strict';
import test from 'node:test';
import {http, notice, reference, statement} from './support.js';

test('浏览器查询读取与办理时绑定工作版次，重试只取回原结果', async t => {
  const app = await http(t);
  const entered = await app.post('open', 'http_case_1', statement);
  assert.equal(entered.status, 201);
  const receipt = await entered.json();
  assert.equal(receipt.claimId, 'C-001');
  assert.equal(receipt.version, 1);
  const source = await app.get('/api/sources/notice/1');
  assert.equal((await source.json()).edition, 1);
  const original = {...reference('notice'), id: receipt.claimId};
  const first = await app.post('attach', 'http_cite_1', original);
  assert.equal(first.status, 201);
  const applied = await first.json();
  const replay = await app.post('attach', 'http_cite_1', original, 1);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), {...applied, duplicate: true});
  const stale = await app.post('attach', 'http_cite_2', {...original, sourceId: 'rounds'}, 1);
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).details.version, 2);
  const prior = await (await app.get('/api/evidence/C-001?version=1')).json();
  const current = await (await app.get('/api/evidence/C-001?version=2')).json();
  assert.deepEqual(prior.references, []);
  assert.equal(current.references.length, 1);
  const filing = await (await app.get('/api/filing/C-001?from=1&version=2')).json();
  assert.equal(filing.references.added[0].key, 'notice:1:1');
  assert.equal(filing.actions[0].type, 'attached');
  assert.equal(app.accesses.filter(item => item.path === '/api/apply/attach').length, 3);
});

test('独立可下载签发说明，无意外内部引用附注并显示冻结段落', async t => {
  const app = await http(t);
  const id = app.supported();
  const sent = await app.post('release', 'finalize_web', {id, ...notice});
  assert.equal(sent.status, 201);
  assert.equal((await sent.json()).noticeId, 'N-001');
  const published = await app.get('/api/notices/N-001.txt');
  assert.equal(published.status, 200);
  assert.equal(published.headers.get('content-disposition'), 'attachment; filename="notice-N-001.txt"');
  assert.match(published.headers.get('content-type'), /text\/plain/u);
  const copy = await published.text();
  assert.match(copy, /有独立支持/u);
  assert.match(copy, /晨间服务开放/u);
  assert.doesNotMatch(copy, /原文用作核对/u);
  const list = await (await app.get('/api/notices?claim=C-001')).json();
  assert.equal(list.items[0].conclusion, 'supported');
  const delta = await (await app.get('/api/source-pair/notice?from=1&to=2')).json();
  assert.equal(delta.inserted.length, 2);
  assert.match(delta.inserted[0].text, /暂停/u);
  const missing = await app.get('/api/notices/N-001?version=1');
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error, 'not_found');
});

test('无效资源、请求大小和读写方式失败时保留原数据库', async t => {
  const app = await http(t);
  const home = await app.get('/');
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('cache-control'), 'no-cache');
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  assert.match(home.headers.get('content-security-policy'), /default-src 'self'/u);
  assert.match(await home.text(), /公告核验室/u);
  for (const [target, status, code] of [
    ['/api/evidence/C-001', 404, 'not_found'],
    ['/api/desk?version=90071992547409919', 400, 'bad_selector'],
    ['/api/desk?version=2', 404, 'version_missing'],
    ['/api/filing/C-001', 400, 'bad_selector'],
    ['/api/sources/hill/2', 404, 'source_missing'],
    ['/api/source-pair/notice?from=1&to=1', 400, 'bad_selector'],
    ['/api/apply/open', 405, 'wrong_method'],
    ['/notice-desk.sqlite', 404, 'missing'],
  ]) {
    const response = await app.get(target);
    assert.equal(response.status, status);
    assert.equal((await response.json()).error, code);
  }
  const headers = {'x-op': 'request_too_long', 'content-type': 'application/json'};
  const wrongType = await app.get('/api/apply/open', {method: 'POST', body: '内容'});
  assert.equal(wrongType.status, 415);
  const invalid = await app.get('/api/apply/open', {method: 'POST', body: '{', headers});
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error, 'bad_json');
  const tooLarge = await app.get('/api/apply/open', {method: 'POST', body: '"'.repeat(8193), headers});
  assert.equal(tooLarge.status, 413);
  assert.equal((await tooLarge.json()).error, 'size');
  assert.equal(app.load().version, 0);
});
