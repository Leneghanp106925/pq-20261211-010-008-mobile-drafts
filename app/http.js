import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join, extname} from 'node:path';
import {filingChanges} from './work-history.js';
import {Conflict, check} from '../room/criteria.js';
import {landing, sources, document, sourcesDelta, evidence, decision, announcements, announcement, compare, noticeText} from './readings.js';

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

function json(response, status, value) {
  response.writeHead(status, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'});
  response.end(JSON.stringify(value));
}

function selector(query, key) {
  const value = query.get(key);
  if (value === null) return null;
  check(/^\d+$/u.test(value) && Number.isSafeInteger(Number(value)),
    'bad_selector', '工作版次格式无效', 400);
  return Number(value);
}

async function payload(request) {
  check(request.headers['content-type']?.split(';')[0] === 'application/json',
    'bad_type', '办理操作须使用 JSON', 415);
  let count = 0;
  const parts = [];
  for await (const part of request) {
    count += part.length;
    if (count <= 8192) parts.push(part);
  }
  check(count <= 8192, 'size', '内容超出办理限制', 413);
  try {
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } catch {
    throw new Conflict('bad_json', '无法识别请求内容', 400);
  }
}

function readApi(request, response, url, store) {
  check(request.method === 'GET', 'wrong_method', '查询只支持读取', 405);
  const {pathname, searchParams} = url;
  if (pathname === '/api/sources') return json(response, 200, sources());
  const sourcePair = pathname.match(/^\/api\/source-pair\/([a-z-]+)$/u);
  if (sourcePair) {
    const from = selector(searchParams, 'from');
    const to = selector(searchParams, 'to');
    check(from && to && from !== to, 'bad_selector', '请选择两个不同的材料版次', 400);
    return json(response, 200, sourcesDelta(sourcePair[1], from, to));
  }
  const material = pathname.match(/^\/api\/sources\/([a-z-]+)\/(\d+)$/u);
  if (material) return json(response, 200, document(material[1], Number(material[2])));
  const state = store.load(selector(searchParams, 'version'));
  const history = pathname.match(/^\/api\/filing\/(C-\d+)$/u);
  if (history) {
    const from = selector(searchParams, 'from');
    check(from !== null, 'bad_selector', '请指定原工作版次', 400);
    return json(response, 200, filingChanges(store.load(from), state, history[1]));
  }
  if (pathname === '/api/desk') return json(response, 200, landing(state, store.draftCounts()));
  const draftList = pathname.match(/^\/api\/drafts\/(C-\d+)$/u);
  if (draftList) return json(response, 200, store.drafts(draftList[1]));
  if (pathname === '/api/notices') return json(response, 200, announcements(state, searchParams.get('claim')));
  if (pathname === '/api/delta') return json(response, 200, compare(state, searchParams.get('earlier'), searchParams.get('later')));
  const claim = pathname.match(/^\/api\/(evidence|decision)\/(C-\d+)$/u);
  if (claim) {
    const data = (claim[1] === 'evidence' ? evidence : decision)(state, claim[2]);
    return json(response, 200, {...data, drafts: store.drafts(claim[2], state.version).items});
  }
  const match = pathname.match(/^\/api\/notices\/(N-\d+)(\.txt)?$/u);
  check(match, 'missing', '没有对应查询', 404);
  const data = announcement(state, match[1]);
  if (!match[2]) return json(response, 200, data);
  response.writeHead(200, {
    'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store',
    'content-disposition': 'attachment; filename="notice-' + data.id + '.txt"',
  });
  response.end(noticeText(data));
}

async function staticAsset(request, response, pathname, directory) {
  const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
  check(request.method === 'GET' && /^(?:parts\/)?[a-zA-Z0-9_-]+\.(?:html|css|js)$/u.test(relative),
    'missing', '资源不存在', 404);
  const contents = await readFile(join(directory, relative)).catch(error => {
    if (error.code === 'ENOENT') throw new Conflict('missing', '资源不存在', 404);
    throw error;
  });
  response.writeHead(200, {
    'content-type': mime[extname(relative)], 'content-length': contents.length,
    'cache-control': relative.startsWith('parts/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  response.end(contents);
}

export function serve(store, directory, report = null) {
  return createServer(async (request, response) => {

    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('content-security-policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const url = new URL(request.url, 'http://localhost');
      if (report) response.once('finish', () => report({path: url.pathname, method: request.method, status: response.statusCode}));
      const operation = url.pathname.match(/^\/api\/apply\/([a-z]+)$/u);
      if (operation) {
        check(request.method === 'POST', 'wrong_method', '办理须提交操作', 405);
        const receipt = store.apply(operation[1], request.headers['x-op'], await payload(request));
        return json(response, receipt.duplicate ? 200 : 201, receipt);
      }
      const draftAction = url.pathname.match(/^\/api\/draft(s)?(?:\/([a-z]+))?$/u);
      if (draftAction) {
        const name = draftAction[2] ?? 'save';
        const write = {save: 'saveDraft', confirm: 'confirmDraft', discard: 'discardDraft'}[name];
        check(write && !draftAction[1], 'missing', '没有对应操作', 404);
        check(request.method === 'POST', 'wrong_method', '草稿须提交操作', 405);
        const receipt = store[write](request.headers['x-op'], await payload(request));
        return json(response, receipt.duplicate ? 200 : 201, receipt);
      }
      if (url.pathname.startsWith('/api/')) return readApi(request, response, url, store);
      await staticAsset(request, response, url.pathname, directory);
    } catch (error) {
      if (error instanceof Conflict) return json(response, error.status, {error: error.code, message: error.message, details: error.details});
      console.error(error);
      json(response, 500, {error: 'unavailable', message: '暂时无法完成该操作'});
    }
  });
}
