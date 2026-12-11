import {elm, button, field, choices, submit, titled, list} from './elements.js';
import {read} from './requests.js';

const orientations = [
  {id: 'support', name: '支持'}, {id: 'contrary', name: '反证'}, {id: 'context', name: '背景'},
];
const applicability = {
  applies: '完整适用', partially_applies: '只覆盖部分日期', another_district: '其他片区', another_period: '其他时段',
};

const pattern = {mixed: '相互抵触', contrary: '仅反证', multiple: '有独立支持', single: '单一支持', none: '无覆盖'};

function coverage(view) {
  return elm('details', {}, elm('summary', {}, '逐日证据覆盖'),
    elm('p', {class: 'subtle'}, '此处显示局部日期覆盖，整条陈述的结论仍以完整适用范围为准。'),
    list('适用日期覆盖', ['日期', '证据情况', '支持来源', '反证来源'], view.spans.map(item =>
      [item.from + '—' + item.through, pattern[item.label], item.support.join('、') || '—', item.contrary.join('、') || '—'])));
}

function revisions(raw, target, go) {
  const ids = Map.groupBy(raw, item => item.id);
  return [...ids].filter(([, versions]) => versions.length > 1).map(([id, versions]) =>
    button('比较 ' + id + ' 原文版次', () => go({
      ...target, pair: {id, from: versions[0].edition, to: versions.at(-1).edition},
    })));
}

function sourceDifference(diff, target, go) {
  const rows = [
    ...diff.deleted.map(item => ['移出', item.paragraph, item.text]),
    ...diff.inserted.map(item => ['加入', item.paragraph, item.text]),
    ...diff.together.map(item => ['沿用', item.from + ' → ' + item.to, item.text]),
  ];
  return elm('article', {class: 'record'},
    elm('h3', {}, diff.source + ' · 版次 ' + diff.from + ' → ' + diff.to),
    elm('p', {}, diff.scopeChanged ? '两版适用范围有变化。' : '两版适用范围相同。'),
    list('原文变动', ['变化', '段落', '原文'], rows),
    button('返回材料目录', () => go({view: 'evidence', id: target.id})));
}

function materials(data, target, go) {
  return elm('details', {open: true},
    elm('summary', {}, '选择材料版次'),
    list('材料目录', ['来源材料', '适用日', '原文'], data.map(source => [
      source.title + ' · 第' + source.edition + '版', source.start + '—' + source.end,
      button('查阅 ' + source.id + '/' + source.edition,
        () => go({...target, source: source.id, edition: source.edition})),
    ])), revisions(data, target, go));
}

function sourcePanel(source, card, target, send, go) {
  return elm('article', {class: 'record'}, elm('h3', {}, source.title),
    elm('p', {class: 'subtle'}, `${source.id} · 第 ${source.edition} 版 · 来源 ${source.lineage}`),
    elm('ol', {}, source.paragraphs.map(text => elm('li', {}, text))),
    card.phase !== 'closed' && submit('保存引用', ({paragraph, orientation, note}) => send('attach', {
      id: card.id, sourceId: source.id, edition: source.edition, paragraph: Number(paragraph), orientation, note,
    }), [
      choices('引用段落', 'paragraph', source.paragraphs.map((text, index) =>
        ({id: index + 1, name: '第 ' + (index + 1) + ' 段'})), 1),
      choices('引用性质', 'orientation', orientations),
      field('引用说明', 'note', {maxlength: 160}),
    ]), button('返回材料目录', () => go({view: 'evidence', id: target.id})));
}

function citations(view, send) {
  if (!view.references.length) return elm('p', {class: 'quiet'}, '尚无引用');
  return view.references.map(item => elm('article', {class: 'record', 'data-reference': item.key},
    elm('h3', {}, item.title + ' · 第' + item.edition + '版'),
    elm('blockquote', {}, item.quote),
    elm('p', {}, orientations.find(value => value.id === item.orientation).name + ' · ' + applicability[item.scope]),
    elm('p', {class: 'subtle'}, item.note),
    view.summary.phase !== 'closed' && elm('details', {}, elm('summary', {}, '移除 ' + item.key),
      submit('确认移除', values => send('detach', {id: view.summary.id, key: item.key, ...values}), [
        field('移除原因', 'reason', {maxlength: 100}),
      ]))));
}

export async function paint({dashboard, target, signal, go, send}) {
  const dataset = read('/api/evidence/' + target.id, signal, {version: dashboard.version});
  const input = target.source
    ? read('/api/sources/' + target.source + '/' + target.edition, signal)
    : target.pair
      ? read('/api/source-pair/' + target.pair.id, signal, {from: target.pair.from, to: target.pair.to})
      : read('/api/sources', signal);
  const [view, raw] = await Promise.all([dataset, input]);
  return titled(target.id + ' 材料对照',
    elm('p', {}, view.summary.statement),
    elm('p', {class: 'subtle'}, '按整段适用范围计算，独立支持来源 ' + view.supports.length +
      ' 个，适用反证来源 ' + view.contrary.length + ' 个，排除 ' + view.excluded + ' 则。'),
    view.categories.length > 0 && list('来源归并', ['来源', '原材料版次', '支持', '反证', '排除'], view.categories.map(group =>
      [group.root, group.versions.join('、'), group.support, group.contrary, group.excluded])),
    coverage(view.coverage),
    target.source ? sourcePanel(raw, view.summary, target, send, go)
      : target.pair ? sourceDifference(raw, target, go) : materials(raw, target, go),
    elm('h3', {}, '此陈述引用'), citations(view, send),
    button('转到核验', () => go({view: 'review', id: target.id})));
}
