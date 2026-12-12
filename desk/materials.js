import {elm, button, field, choices, submit, titled, list} from './elements.js';
import {Answer, read} from './requests.js';

const orientations = [
  {id: 'support', name: '支持'}, {id: 'contrary', name: '反证'}, {id: 'context', name: '背景'},
];
const applicability = {
  applies: '完整适用', partially_applies: '只覆盖部分日期', another_district: '其他片区', another_period: '其他时段',
};

const pattern = {mixed: '相互抵触', contrary: '仅反证', multiple: '有独立支持', single: '单一支持', none: '无覆盖'};

async function draftAction(name, data, keepalive = false) {
  const response = await fetch('/api/draft/' + name, {
    method: 'POST',
    headers: {'content-type': 'application/json', 'x-op': crypto.randomUUID()},
    body: JSON.stringify(data), keepalive,
  });
  const result = await response.json();
  if (!response.ok) throw new Answer(response.status, result);
  return result;
}

let leaving = () => {};
addEventListener('pagehide', () => leaving());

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

function where(scope, districts) {
  return (districts[scope.district] ?? scope.district) + '第 ' + scope.from + ' 至 ' + scope.through + ' 日';
}

function span(value) {
  return value ? '第 ' + value.from + ' 至 ' + value.through + ' 日（' + value.days + ' 天）' : '无重叠';
}

function motion(draft, districts, go) {
  const {difference} = draft;
  return elm('article', {class: 'record warning', 'data-draft-change': draft.id},
    elm('h3', {}, '陈述自开始填写后已变动'),
    elm('p', {}, '草稿 ' + draft.id + ' 仍保留当时选择的材料与说明。请先核对原证据范围与现范围的差异。'),
    list('原范围与现范围的差异', ['项目', '原证据范围', '现范围'], [
      ['陈述', difference.statement.before, difference.statement.after],
      ['片区与日期', where(difference.scope.before, districts), where(difference.scope.after, districts)],
      ['本材料适用', applicability[difference.applies.before], applicability[difference.applies.after]],
      ['与材料重叠', span(difference.overlap.before), span(difference.overlap.after)],
    ]),
    draft.retired
      ? elm('p', {}, '该陈述已归档，不能再办理这条草稿。')
      : button('确认按现范围继续办理 ' + draft.id, async () => {
        try {
          await draftAction('confirm', {
            draftId: draft.id,
            seen: {statement: draft.current.statement, scope: draft.current.scope},
          });
        } catch (error) {
          if (!(error instanceof Answer && error.code === 'draft_changed')) throw error;
        }
        await go({view: 'evidence', id: draft.claimId, source: draft.source.id,
          edition: draft.source.edition, draftId: draft.id});
      }));
}

function draftNotes(drafts, districts, go, claimId, reload) {
  if (!drafts.length) return null;
  return elm('section', {class: 'record', 'aria-label': '未办理的引用草稿'},
    elm('h3', {}, '未办理的引用草稿'),
    elm('p', {class: 'subtle'}, '这些草稿尚未计入证据，也未进入签发。可继续填写或放弃。'),
    drafts.map(draft => elm('article', {class: 'record', 'data-draft': draft.id},
      elm('h3', {}, (draft.changed ? '待核对 · ' : '') + draft.source.title + ' · 第' + draft.source.edition + '版'),
      elm('p', {}, '第 ' + draft.paragraph + ' 段 · ' +
        (orientations.find(item => item.id === draft.orientation)?.name ?? '未选性质') +
        ' · ' + (draft.note || '尚未填写说明')),
      elm('blockquote', {}, draft.quote),
      draft.changed
        ? elm('p', {class: 'warning'}, '陈述范围已变动：' + where(draft.difference.scope.before, districts) +
          ' → ' + where(draft.difference.scope.after, districts))
        : null,
      elm('div', {class: 'row'},
        button('继续填写 ' + draft.id, () => go({view: 'evidence', id: draft.claimId,
          source: draft.source.id, edition: draft.source.edition, draftId: draft.id})),
        button('放弃 ' + draft.id, () => discard(draft.id, claimId, go, draft.source, reload))))));
}

async function discard(draftId, claimId, go, source, reload) {
  await draftAction('discard', {draftId}).catch(error => {
    if (!(error instanceof Answer)) throw error;
  });
  await reload();
  await go({view: 'evidence', id: claimId, source: source.id, edition: source.edition});
}

function sourcePanel(source, card, target, send, go, drafts, districts, version) {
  const resumed = drafts.find(item => item.id === target.draftId) ??
    drafts.find(item => item.source.id === source.id && item.source.edition === source.edition);
  const paragraph = choices('引用段落', 'paragraph', source.paragraphs.map((text, index) =>
    ({id: index + 1, name: '第 ' + (index + 1) + ' 段'})), resumed?.paragraph ?? 1);
  const orientation = choices('引用性质', 'orientation', orientations, resumed?.orientation ?? '');
  const note = field('引用说明', 'note', {maxlength: 160, value: resumed?.note ?? ''});
  let draftId = resumed?.id ?? null;
  let queue = Promise.resolve();
  let running = false;
  let latest = null;
  let sent = null;
  let timer = null;

  function values() {
    const form = paragraph.closest('form');
    const data = new FormData(form);
    return {
      paragraph: Number(data.get('paragraph')), orientation: data.get('orientation') ?? '',
      note: data.get('note') ?? '',
    };
  }

  async function flush(keepalive) {
    while (latest !== sent) {
      sent = latest;
      const body = {...sent};
      if (draftId) body.draftId = draftId;
      else body.baseVersion = version;
      try {
        const result = await draftAction('save', body, keepalive);
        if (result.draftId) draftId = result.draftId;
      } catch {
        // The next edit or submit carries the same fields again.
        return;
      }
    }
  }

  function persist(keepalive = false) {
    latest = {claimId: card.id, sourceId: source.id, edition: source.edition, ...values()};
    if (running) return queue;
    running = true;
    queue = queue.then(async () => {
      await flush(keepalive);
      running = false;
    });
    return queue;
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => void persist(), 180);
  }

  function leave() {
    clearTimeout(timer);
    const data = values();
    if (!draftId && !data.orientation && !data.note) return;
    if (running) latest = {claimId: card.id, sourceId: source.id, edition: source.edition, ...data};
    else if (latest !== sent || !draftId) {
      latest = {claimId: card.id, sourceId: source.id, edition: source.edition, ...data};
      running = true;
      queue = queue.then(async () => {
        await flush(true);
        running = false;
      });
    }
  }

  leaving = leave;

  const form = elm('form', {onSubmit: async event => {
    event.preventDefault();
    clearTimeout(timer);
    await persist();
    const data = values();
    send('attach', {
      id: card.id, sourceId: source.id, edition: source.edition,
      paragraph: Number(data.paragraph), orientation: data.orientation, note: data.note,
      ...(draftId ? {draftId} : {}),
    });
  }}, [paragraph, orientation, note], elm('button', {class: 'primary', type: 'submit'}, '保存引用'));

  form.addEventListener('change', () => void persist());
  form.addEventListener('input', event => {
    if (event.target.matches('input:not([type="number"]), input[type="text"]')) schedule();
  });
  form.addEventListener('submit', () => {
    leaving = () => {};
  });

  if (resumed?.changed) {
    return elm('article', {class: 'record'}, elm('h3', {}, source.title),
      motion(resumed, districts, go),
      button('返回材料目录', () => go({view: 'evidence', id: target.id})));
  }

  return elm('article', {class: 'record'}, elm('h3', {}, source.title),
    elm('p', {class: 'subtle'}, `${source.id} · 第 ${source.edition} 版 · 来源 ${source.lineage}` +
      (resumed ? ' · 继续草稿 ' + resumed.id : '')),
    elm('ol', {}, source.paragraphs.map(text => elm('li', {}, text))),
    card.phase !== 'closed' && form,
    button('返回材料目录', () => go({view: 'evidence', id: target.id})));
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

export async function paint({dashboard, target, signal, go, send, reload}) {
  const dataset = read('/api/evidence/' + target.id, signal, {version: dashboard.version});
  const input = target.source
    ? read('/api/sources/' + target.source + '/' + target.edition, signal)
    : target.pair
      ? read('/api/source-pair/' + target.pair.id, signal, {from: target.pair.from, to: target.pair.to})
      : read('/api/sources', signal);
  const [view, raw] = await Promise.all([dataset, input]);
  const active = view.drafts ?? [];
  return titled(target.id + ' 材料对照',
    elm('p', {}, view.summary.statement),
    elm('p', {class: 'subtle'}, '按整段适用范围计算，独立支持来源 ' + view.supports.length +
      ' 个，适用反证来源 ' + view.contrary.length + ' 个，排除 ' + view.excluded + ' 则。'),
    view.categories.length > 0 && list('来源归并', ['来源', '原材料版次', '支持', '反证', '排除'], view.categories.map(group =>
      [group.root, group.versions.join('、'), group.support, group.contrary, group.excluded])),
    coverage(view.coverage),
    target.source ? sourcePanel(raw, view.summary, target, send, go, active, dashboard.districts, dashboard.version)
      : target.pair ? sourceDifference(raw, target, go) : materials(raw, target, go),
    !target.source && draftNotes(active, dashboard.districts, go, target.id, reload),
    elm('h3', {}, '此陈述引用'), citations(view, send),
    button('转到核验', () => go({view: 'review', id: target.id})));
}
