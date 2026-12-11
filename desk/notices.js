import {elm, button, choices, submit, titled, list} from './elements.js';
import {read} from './requests.js';

const labels = {
  insufficient: '依据不足', supported: '有独立支持', disputed: '存在冲突', contradicted: '受到反证',
};

function showOne(data, go) {
  return titled(data.id + ' · ' + data.heading, elm('p', {}, data.statement),
    elm('p', {}, '结论：' + labels[data.conclusion]),
    elm('p', {class: 'subtle'}, `案号 ${data.claimId} · 材料记录 ${data.record} · 签发 ${data.writer}`),
    elm('p', {}, data.review.explanation),
    data.supersedes && button('查看原版 ' + data.supersedes, () => go({view: 'notices', notice: data.supersedes})),
    elm('a', {href: '/api/notices/' + data.id + '.txt'}, '下载 ' + data.id + ' 原稿'),
    elm('ol', {}, data.references.map(item =>
      elm('li', {}, item.title + ' · ' + item.edition + '版 · 第' + item.paragraph + '段：', elm('blockquote', {}, item.quote)))),
    button('返回公告列表', () => go({view: 'notices'})));
}

function describe(label, items, columns, row) {
  return items.length ? list(label, columns, items.map(row)) : elm('p', {class: 'quiet'}, label + '：无');
}

function delta(data, go) {
  return titled(data.earlier + ' → ' + data.later, elm('p', {},
    '结论：' + labels[data.conclusion.before] + ' → ' + labels[data.conclusion.after]),
    data.statement.before !== data.statement.after && elm('p', {}, '陈述已有变更。'),
    describe('新增原文', data.added, ['材料', '片段'], item => [item.title, item.quote]),
    describe('移除原文', data.removed, ['材料', '片段'], item => [item.title, item.quote]),
    describe('变更引用判定', data.changed, ['材料', '原判定', '现判定'], ({before, after}) =>
      [after.title, before.orientation + ' / ' + before.scope, after.orientation + ' / ' + after.scope]),
    button('返回公告列表', () => go({view: 'notices'})));
}

function comparisonFor(claim, items, go) {
  const set = items.map(item => ({id: item.id, name: item.id + ' · ' + item.heading}));
  return elm('details', {}, elm('summary', {}, '比较 ' + claim + ' 公开版次'),
    submit('比较 ' + claim, values => go({view: 'notices', pair: values}), [
      choices('较早版次', 'earlier', set, set.at(-1).id),
      choices('较晚版次', 'later', set, set[0].id),
    ]));
}

export async function paint({dashboard, target, signal, go}) {
  const params = {version: dashboard.version};
  if (target.notice) return showOne(await read('/api/notices/' + target.notice, signal, params), go);
  if (target.pair) return delta(await read('/api/delta', signal, {...params, ...target.pair}), go);
  const {items} = await read('/api/notices', signal, params);
  const cases = Map.groupBy(items, item => item.claimId);
  return titled('核验公告',
    items.length ? items.map(item => elm('article', {class: 'record'},
      elm('h3', {}, item.heading),
      elm('p', {}, item.id + ' · ' + item.claimId + ' · ' + labels[item.conclusion]),
      button('打开 ' + item.id, () => go({view: 'notices', notice: item.id}))))
      : elm('p', {class: 'quiet'}, '暂无已签发公告'),
    [...cases].filter(([, rows]) => rows.length > 1).map(([claim, rows]) => comparisonFor(claim, rows, go)));
}
