import {elm, choices, field, submit, button, titled} from './elements.js';

export function scopeFields(options, scope = {}) {
  return [
    choices('适用片区', 'district', options, scope.district),
    field('开始日', 'from', {type: 'number', min: 1, max: 31, value: scope.from ?? 4}),
    field('结束日', 'through', {type: 'number', min: 1, max: 31, value: scope.through ?? 8}),
  ];
}

export function scopeForm(values) {
  return {...values, from: Number(values.from), through: Number(values.through)};
}

function card(claim, go) {
  return elm('article', {class: 'record', 'data-id': claim.id},
    elm('div', {class: 'row'}, elm('h3', {}, claim.statement),
      elm('span', {class: 'phase'}, claim.phaseLabel)),
    elm('p', {class: 'subtle'}, `${claim.id} · ${claim.area}第 ${claim.scope.from} 至 ${claim.scope.through} 日 · ${claim.referenceCount} 则引用`),
    claim.draftCount ? elm('p', {class: 'warning'}, claim.draftCount + ' 条未办理草稿，未计入证据。') : null,
    elm('div', {class: 'row'}, button('查阅 ' + claim.id + ' 材料', () => go({view: 'evidence', id: claim.id})),
      button('核验 ' + claim.id, () => go({view: 'review', id: claim.id}))));
}

export function showDesk(board, send, go, filter, choose) {
  const filters = [
    {id: 'all', name: '全部陈述'}, {id: 'active', name: '待办理'},
    {id: 'reviewed', name: '已核验'}, {id: 'closed', name: '已归档'},
  ];
  const selector = choices('查看状态', 'filter', filters, filter);
  selector.querySelector('select').addEventListener('change', event => choose(event.target.value));
  const cards = board.claims.filter(item => filter === 'all' || item.phase === filter ||
    (filter === 'active' && ['collecting', 'needs_review'].includes(item.phase)));
  return titled('待核陈述', elm('details', {open: !board.claims.length}, elm('summary', {}, '登记陈述'),
    submit('登记待核陈述', values => send('open', scopeForm(values)), [
      field('待核陈述', 'statement', {maxlength: 160}), scopeFields(board.districts),
    ])), selector, cards.length ? cards.map(item => card(item, go)) : elm('p', {class: 'quiet'}, '暂无符合条件的陈述'));
}
