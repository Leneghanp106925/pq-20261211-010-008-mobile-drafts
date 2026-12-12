import {elm, button, field, choices, submit, titled, list} from './elements.js';
import {scopeFields, scopeForm} from './inbox.js';
import {read} from './requests.js';

const events = {
  opened: '登记', amended: '修改陈述', attached: '添加引用', reclassified: '调整引用',
  detached: '移除引用', reviewed: '登记核验', issued: '签发说明', archived: '归档',
};

function instructions(view, send) {
  const id = view.summary.id;
  const verdicts = Object.entries(view.decisions).map(([id, name]) => ({id, name}));
  return submit('确认核验', input => send('review', {id, ...input}), [
    choices('核验结论', 'outcome', verdicts),
    field('核验员', 'reviewer', {maxlength: 40}),
    field('核验说明', 'explanation', {maxlength: 300}),
  ]);
}

function release(view, send) {
  if (!view.publicationDraft) return null;
  return elm('details', {open: true}, elm('summary', {}, '签发核验说明'),
    elm('p', {}, '签发使用记录 ' + view.publicationDraft.record + ' 的陈述和原文摘录。'),
    submit('签发公告', input => send('release', {id: view.summary.id, ...input}), [
      field('公告标题', 'heading', {maxlength: 80}),
      field('签发岗位', 'writer', {maxlength: 40}),
    ]));
}

function amendment(target, view, districts, send) {
  return elm('details', {}, elm('summary', {}, '修改陈述及范围'),
    submit('保存陈述变更', values => send('amend', {id: target.id, ...scopeForm(values)}), [
      field('待核陈述', 'statement', {maxlength: 160, value: view.summary.statement}),
      scopeFields(districts, view.summary.scope),
    ]));
}

function recap(target, version, go) {
  return elm('details', {}, elm('summary', {}, '核对两个工作版次'),
    submit('查看工作版差异', data => go({...target, from: Number(data.from)}), [
      field('原工作版次', 'from', {type: 'number', min: 1, max: version}),
    ]));
}

function workDelta(data, target, go) {
  const {added, removed, updated} = data.references;
  const rows = [
    ...added.map(item => ['新增', item.title, item.orientation, item.scope]),
    ...removed.map(item => ['移除', item.title, item.orientation, item.scope]),
    ...updated.map(({after}) => ['变更', after.title, after.orientation, after.scope]),
  ];
  return titled(target.id + ' · 工作版 ' + data.from + ' → ' + data.to,
    elm('p', {}, '原核验状态：' + data.before.phase + ' · 现状态：' + data.after.phase),
    data.before.statement !== data.after.statement && elm('p', {}, '原陈述：' + data.before.statement),
    elm('p', {}, '现陈述：' + data.after.statement),
    rows.length ? list('工作引用差异', ['变化', '来源', '性质', '适用'], rows)
      : elm('p', {class: 'quiet'}, '引用无变化'),
    list('期间实际办理', ['日期', '操作'], data.actions.map(item => [item.at, events[item.type]])),
    button('返回核验与签发', () => go({view: 'review', id: target.id})));
}

export async function paint({dashboard, target, signal, send, go}) {
  if (target.from) {
    const data = await read('/api/filing/' + target.id, signal, {from: target.from, version: dashboard.version});
    return workDelta(data, target, go);
  }
  const view = await read('/api/decision/' + target.id, signal, {version: dashboard.version});
  const phase = view.summary.phase;
  return titled(target.id + ' 核验与签发', elm('p', {}, view.summary.statement),
    elm('p', {class: 'subtle'}, view.summary.phaseLabel + ' · 记录 ' + view.summary.record + ' · 证据指向：' + view.deduced),
    view.review && elm('article', {class: 'record'},
      elm('h3', {}, view.review.record === view.summary.record ? '本版核验' : '前次核验'),
      elm('p', {}, view.decisions[view.review.outcome] + ' · ' + view.review.reviewer),
      elm('p', {}, view.review.explanation)),
    ['collecting', 'needs_review'].includes(phase) && instructions(view, send),
    phase !== 'closed' && amendment(target, view, dashboard.districts, send),
    release(view, send),
    phase === 'reviewed' && elm('details', {}, elm('summary', {}, '归档陈述'),
      submit('确认归档', values => send('archive', {id: target.id, ...values}), [
        field('归档缘由', 'reason', {maxlength: 120}),
      ])),
    view.previous && button('查看 ' + view.previous.id, () => go({view: 'notices', notice: view.previous.id})),
    recap(target, dashboard.version, go),
    list('操作记录', ['时刻', '操作', '依据'], view.events.map(item =>
      [item.at, events[item.type], item.key ?? item.notice ?? item.reason ?? item.outcome ?? item.draftId ?? '—'])));
}
