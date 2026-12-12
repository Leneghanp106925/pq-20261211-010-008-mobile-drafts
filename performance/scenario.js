import assert from 'node:assert/strict';

const button = (page, name) => page.getByRole('button', {name, exact: true});
const heading = (page, name) => page.getByRole('heading', {name, exact: true});
const labeled = (page, name) => page.getByLabel(name, {exact: true});

async function state(page, path) {
  const response = await page.request.get(path);
  assert.equal(response.status(), 200);
  return response.json();
}

async function waitForDraft(page, id, note) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const {items} = await state(page, '/api/drafts/C-001');
    if (items.some(item => item.note === note && (!id || item.id === id))) return;
    await page.waitForTimeout(120);
  }
  assert.fail('草稿未保存：' + note);
}

async function cite(page, source, edition, nature, note, interrupt = false) {
  await button(page, '查阅 ' + source + '/' + edition).click();
  await labeled(page, '引用性质').selectOption(nature);
  await labeled(page, '引用说明').fill(note);
  await settle(page, interrupt);
  await page.locator('[data-reference="' + source + ':' + edition + ':1"]').waitFor();
  await button(page, '返回材料目录').click();
}

async function settle(page, interrupt = false) {
  if (interrupt) {
    await page.route('**/api/apply/attach', async interception => {
      const original = await interception.fetch();
      assert.equal(original.status(), 201);
      await interception.abort('connectionreset');
    }, {times: 1});
  }
  await button(page, '保存引用').click();
  if (interrupt) {
    await page.getByRole('status').filter({hasText: '未收到回执'}).waitFor();
    await button(page, '重试原操作').click();
    await page.getByRole('status').filter({hasText: '已找回原回执'}).waitFor();
  }
}

async function review(page, outcome, note) {
  await labeled(page, '核验结论').selectOption(outcome);
  await labeled(page, '核验员').fill('复核席');
  await labeled(page, '核验说明').fill(note);
  await button(page, '确认核验').click();
  await heading(page, '本版核验').waitFor();
}

async function release(page, title, id) {
  await labeled(page, '公告标题').fill(title);
  await labeled(page, '签发岗位').fill('公共说明席');
  await button(page, '签发公告').click();
  await button(page, '查看 ' + id).waitFor();
}

async function download(page, id) {
  const event = page.waitForEvent('download');
  await page.getByRole('link', {name: '下载 ' + id + ' 原稿'}).click();
  const item = await event;
  assert.equal(item.suggestedFilename(), 'notice-' + id + '.txt');
  const stream = await item.createReadStream();
  stream.setEncoding('utf8');
  let body = '';
  for await (const chunk of stream) body += chunk;
  return body;
}

async function register(page, statement, district) {
  const entry = page.getByText('登记陈述', {exact: true});
  if (!(await labeled(page, '待核陈述').isVisible())) await entry.click();
  await labeled(page, '待核陈述').fill(statement);
  await labeled(page, '适用片区').selectOption(district);
  await button(page, '登记待核陈述').click();
  await page.getByRole('heading', {name: statement, exact: true}).waitFor();
}

export async function exercise(page, observe) {
  await page.goto('/', {waitUntil: 'networkidle'});
  await heading(page, '待核陈述').waitFor();
  assert.ok(await labeled(page, '待核陈述').isEditable());
  await observe('inbox');
  await register(page, '港湾阅读点周末晨间开放', 'harbor');

  await button(page, '查阅 C-001 材料').click();
  await heading(page, 'C-001 材料对照').waitFor();
  await button(page, '比较 notice 原文版次').click();
  await heading(page, 'notice · 版次 1 → 2').waitFor();
  await page.getByRole('table', {name: '原文变动'}).waitFor();
  await button(page, '返回材料目录').click();

  // Start a citation from its usual entrance, then leave before settling it.
  await button(page, '查阅 notice/1').click();
  await labeled(page, '引用段落').selectOption('1');
  await labeled(page, '引用性质').selectOption('support');
  await labeled(page, '引用说明').fill('原公告表述');
  await waitForDraft(page, 'D-001', '原公告表述');
  const parked = await state(page, '/api/evidence/C-001');
  assert.equal(parked.references.length, 0, '未办理的草稿不能计入证据');
  assert.equal(parked.drafts.length, 1);
  assert.equal(parked.drafts[0].source.id, 'notice');
  assert.equal(parked.drafts[0].source.edition, 1);
  assert.equal(parked.drafts[0].paragraph, 1);
  assert.equal(parked.drafts[0].orientation, 'support');
  assert.equal(parked.drafts[0].note, '原公告表述');

  // Another statement, another material, then back to the first draft.
  await button(page, '待核陈述').click();
  await heading(page, '待核陈述').waitFor();
  const board = await state(page, '/api/desk');
  assert.equal(board.claims[0].draftCount, 1);
  await register(page, '松岭阅读点周末晨间开放', 'hill');
  await button(page, '待核陈述').click();
  await heading(page, '待核陈述').waitFor();
  await button(page, '查阅 C-002 材料').click();
  await heading(page, 'C-002 材料对照').waitFor();
  await button(page, '查阅 hill/1').click();
  await heading(page, '松岭服务点公告').waitFor();
  const strays = await state(page, '/api/evidence/C-001');
  assert.equal(strays.references.length, 0, '查看另一陈述不会改动原案证据');
  assert.equal(strays.drafts.length, 1);

  // A late answer for the other case must not replace the reopened case.
  await page.route('**/api/evidence/C-002', async interception => {
    await new Promise(done => setTimeout(done, 1200));
    await interception.continue();
  }, {times: 1});
  await button(page, '待核陈述').click();
  await heading(page, '待核陈述').waitFor();
  await button(page, '查阅 C-002 材料').click();
  await page.waitForTimeout(80);
  await button(page, '待核陈述').click();
  await heading(page, '待核陈述').waitFor();
  await button(page, '查阅 C-001 材料').click();
  await heading(page, 'C-001 材料对照').waitFor();
  await page.waitForTimeout(1500);
  assert.equal(await page.getByRole('heading', {name: 'C-002 材料对照'}).count(), 0,
    '迟到的另一案材料响应覆盖了当前页面');

  await button(page, '继续填写 D-001').click();
  await heading(page, 'C-001 材料对照').waitFor();
  assert.equal(await labeled(page, '引用段落').inputValue(), '1');
  assert.equal(await labeled(page, '引用性质').inputValue(), 'support');
  assert.equal(await labeled(page, '引用说明').inputValue(), '原公告表述');

  // A colleague changes the date range while the editor is parked on the draft.
  const desk = await state(page, '/api/desk');
  const amended = await page.request.post('/api/apply/amend', {
    headers: {'x-op': 'acceptance_amend_1', 'content-type': 'application/json'},
    data: {
      version: desk.version, id: 'C-001', statement: '港湾阅读点周末晨间开放',
      district: 'harbor', from: 5, through: 9,
    },
  });
  assert.equal(amended.status(), 201);
  await button(page, '刷新工作台').click();
  await heading(page, 'C-001 材料对照').waitFor();
  await heading(page, '陈述自开始填写后已变动').waitFor();
  const motion = await page.locator('[data-draft-change="D-001"]').innerText();
  assert.match(motion, /第 4 至 8 日/u);
  assert.match(motion, /第 5 至 9 日/u);
  assert.match(motion, /完整适用/u);
  assert.equal(await button(page, '保存引用').count(), 0, '差异未确认前不能直接对新版办理');
  await button(page, '确认按现范围继续办理 D-001').click();
  await heading(page, 'C-001 材料对照').waitFor();
  await labeled(page, '引用说明').waitFor();
  await settle(page, true);
  await page.locator('[data-reference="notice:1:1"]').waitFor();
  await button(page, '返回材料目录').click();
  await cite(page, 'digest', 1, 'support', '转述同一公告');
  const sameRoot = await state(page, '/api/evidence/C-001');
  assert.deepEqual(sameRoot.supports, ['library']);
  assert.equal(sameRoot.outcome, 'insufficient');
  await cite(page, 'rounds', 1, 'support', '现场记录可独立印证');
  await cite(page, 'hill', 1, 'contrary', '另一片区的通告');
  const valid = await state(page, '/api/evidence/C-001');
  assert.equal(valid.outcome, 'supported');
  assert.equal(valid.excluded, 1);
  assert.equal(valid.drafts.length, 0, '办理后的草稿不再作为未办理项出现');
  await observe('materials');

  await button(page, '转到核验').click();
  await heading(page, 'C-001 核验与签发').waitFor();
  await review(page, 'supported', '两组各自独立，另一区域不适用。');
  await release(page, '第一期核验', 'N-001');
  await observe('review');
  await button(page, '查看 N-001').click();
  await heading(page, 'N-001 · 第一期核验').waitFor();
  const original = await download(page, 'N-001');
  assert.match(original, /有独立支持/u);
  await observe('notice');

  await button(page, '待核陈述').click();
  await button(page, '查阅 C-001 材料').click();
  await heading(page, 'C-001 材料对照').waitFor();
  await cite(page, 'room', 1, 'contrary', '适用范围内另有停用公告');
  await button(page, '转到核验').click();
  await page.getByText(/待重审.*存在冲突/u).waitFor();
  assert.equal(await button(page, '签发公告').count(), 0);
  await review(page, 'disputed', '新加入的场地管理记录与原结论抵触。');
  await release(page, '第二期核验', 'N-002');

  await button(page, '核验公告').click();
  await heading(page, '核验公告').waitFor();
  await page.getByText('比较 C-001 公开版次', {exact: true}).click();
  await button(page, '比较 C-001').click();
  await heading(page, 'N-001 → N-002').waitFor();
  const delta = await state(page, '/api/delta?earlier=N-001&later=N-002');
  assert.deepEqual(delta.conclusion, {before: 'supported', after: 'disputed'});
  assert.equal(delta.added[0].key, 'room:1:1');
  await button(page, '返回公告列表').click();
  await button(page, '打开 N-001').click();
  await heading(page, 'N-001 · 第一期核验').waitFor();
  assert.equal(await download(page, 'N-001'), original);
  const current = await state(page, '/api/notices/N-002');
  await observe('revisit');

  // A browser refresh still exposes the unfinished draft of the reopened case.
  await button(page, '待核陈述').click();
  await button(page, '查阅 C-001 材料').click();
  await heading(page, 'C-001 材料对照').waitFor();
  await button(page, '查阅 room/1').click();
  await labeled(page, '引用性质').selectOption('context');
  await labeled(page, '引用说明').fill('刷新前尚未提交');
  await waitForDraft(page, null, '刷新前尚未提交');
  await page.reload({waitUntil: 'networkidle'});
  await heading(page, 'C-001 材料对照').waitFor();
  assert.equal(await labeled(page, '引用说明').inputValue(), '刷新前尚未提交');
  assert.equal(await labeled(page, '引用性质').inputValue(), 'context');
  const refreshed = await state(page, '/api/evidence/C-001');
  assert.equal(refreshed.references.length, 5, '刷新与未办理草稿都不改变已办理证据');
  assert.equal(refreshed.drafts.length, 1);
  assert.equal(refreshed.drafts[0].source.id, 'room');

  return {
    original, delta, current, sameRoot: sameRoot.outcome,
    evidence: {
      record: refreshed.summary.record,
      version: refreshed.version,
      references: refreshed.references.map(item => [item.key, item.orientation, item.scope]),
      outcome: refreshed.outcome,
    },
  };
}
