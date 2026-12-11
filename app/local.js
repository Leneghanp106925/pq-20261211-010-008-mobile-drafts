import {resolve} from 'node:path';
import {serve} from './http.js';
import {repository} from './store.js';

const variant = process.env.NOTICE_VIEW ?? 'split';
if (!['single', 'split'].includes(variant)) throw new Error('构建方式无效');
const store = repository(process.env.NOTICE_DB ?? 'notice-desk.sqlite');
const server = serve(store, resolve('dist', variant));
server.listen(Number(process.env.PORT ?? 8080), '127.0.0.1', () =>
  console.log('公告核验室正在监听 http://127.0.0.1:' + server.address().port));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => store.close()));
}
