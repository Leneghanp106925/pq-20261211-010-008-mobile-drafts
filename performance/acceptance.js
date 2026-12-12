import assert from 'node:assert/strict';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright-core';
import {repository} from '../app/store.js';
import {serve} from '../app/http.js';
import {destination, verifyBundle} from './compile.js';
import {begin, paired, limit, screen, slowdown} from './reading.js';
import {exercise} from './scenario.js';
import {confirmStages} from './checkpoints.js';

async function use(browser, mode, chunks) {
  let sequence = 0;
  const store = repository(':memory:', () => new Date(Date.UTC(2026, 11, 11, 2, 5, sequence++)));
  const calls = [];
  const server = serve(store, join(destination, mode), event => calls.push(event));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let context;
  try {
    context = await browser.newContext({...screen, baseURL: 'http://127.0.0.1:' + server.address().port});
    const page = await context.newPage();
    page.setDefaultTimeout(6500);
    const probe = await begin(context, page, chunks);
    const consequence = await exercise(page, probe.inspect);
    const attachResults = calls.filter(item => item.path === '/api/apply/attach').map(item => item.status);
    assert.deepEqual(attachResults, [201, 200, 201, 201, 201, 201], '断线时同一动作不能二次写入');
    const drafts = store.drafts('C-001').items;
    assert.equal(drafts.length, 1, '刷新后仍保留未办理草稿');
    assert.equal(drafts[0].note, '刷新前尚未提交');
    return {
      mode, consequence, attachResults, drafts: drafts.length,
      evidence: consequence.evidence, ...await probe.finish(),
    };
  } finally {
    await context?.close();
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
    store.close();
  }
}

const chunks = await verifyBundle();
const executablePath = process.env.NOTICE_CHROMIUM ?? chromium.executablePath();
assert.ok(existsSync(executablePath), '预装 Chromium 不存在');
const browser = await chromium.launch({executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage']});
try {
  const compares = [];
  for (const mode of ['single', 'split']) compares.push(await use(browser, mode, chunks[mode]));
  paired(...compares);
  confirmStages(...compares);
  console.log(JSON.stringify({
    browser: browser.version(), viewport: screen.viewport, limit, slowdown,
    measures: compares.map(({mode, stages, executed, attachResults, drafts}) =>
      ({mode, stages, executed, attachResults, drafts})),
    result: {
      delta: compares[1].consequence.delta, sameRoot: compares[1].consequence.sameRoot,
      publication: compares[1].consequence.current.id,
      evidence: compares[1].evidence,
    },
  }, null, 2));
} finally {
  await browser.close();
}
