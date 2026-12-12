import {once} from 'node:events';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {repository} from '../app/store.js';
import {serve} from '../app/http.js';

export const statement = {statement: '港湾阅读服务周末晨间开放', district: 'harbor', from: 4, through: 8};
export const review = {reviewer: '复核席', explanation: '记录已按适用范围核对', outcome: 'supported'};
export const notice = {heading: '开放说明核验', writer: '公共说明岗'};

export function reference(sourceId, edition = 1, orientation = 'support') {
  return {sourceId, edition, paragraph: 1, orientation, note: '原文用作核对'};
}

export function desk(t, filename = ':memory:') {
  let counter = 0;
  let own = 0;
  const store = repository(filename, () => new Date(Date.UTC(2026, 11, 11, 9, 30, counter++)));
  t.after(() => store.close());
  function act(action, values) {
    return store.apply(action, 'request_' + ++own, {version: store.load().version, ...values});
  }
  return {
    ...store, act,
    create(fields) {
      return act('open', {...statement, ...fields}).claimId;
    },
    cite(id, source, edition = 1, orientation = 'support') {
      return act('attach', {id, ...reference(source, edition, orientation)});
    },
    supported() {
      const id = act('open', statement).claimId;
      act('attach', {id, ...reference('notice')});
      act('attach', {id, ...reference('rounds')});
      act('review', {id, ...review});
      return id;
    },
  };
}

export async function spare(t) {
  const path = await mkdtemp(join(tmpdir(), 'notice-work-'));
  t.after(() => rm(path, {recursive: true, force: true}));
  return path;
}

export async function http(t) {
  const dir = await spare(t);
  await writeFile(join(dir, 'index.html'), '<title>公告核验室</title>');
  const app = desk(t);
  const accesses = [];
  const server = serve(app, dir, entry => accesses.push(entry));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  });
  const get = (path, options) => fetch(host + path, options);
  return {
    ...app, accesses, get,
    post(action, op, body, version = app.load().version) {
      return get('/api/apply/' + action, {
        method: 'POST',
        headers: {'x-op': op, 'content-type': 'application/json'},
        body: JSON.stringify({version, ...body}),
      });
    },
    draft(name, op, body) {
      return get('/api/draft/' + name, {
        method: 'POST',
        headers: {'x-op': op, 'content-type': 'application/json'},
        body: JSON.stringify(body),
      });
    },
  };
}
