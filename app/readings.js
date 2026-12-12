import {districts, inventory, sourceAt} from '../sources/catalog.js';
import {balanceBySource, basis} from '../sources/citations.js';
import {mapCoverage} from '../sources/coverage.js';
import {compareVersions} from '../sources/revisions.js';
import {check, member} from '../room/criteria.js';
import {candidate, publications} from '../room/releases.js';
import {claimPhase, phaseLabels, statuses} from '../room/state.js';

function card(claim) {
  const phase = claimPhase(claim);
  return {
    id: claim.id, statement: claim.statement, scope: claim.scope,
    area: districts[claim.scope.district], record: claim.record,
    phase, phaseLabel: phaseLabels[phase],
    lastConclusion: claim.review?.outcome ?? null,
    referenceCount: Object.keys(claim.references).length,
  };
}

export function landing(state, draftCounts = {}) {
  const cards = Object.values(state.claims).reverse().map(claim => ({
    ...card(claim), draftCount: draftCounts[claim.id] ?? 0,
  }));
  return {
    version: state.version,
    districts: Object.entries(districts).map(([id, name]) => ({id, name})),
    claims: cards,
    publications: Object.keys(state.notices).length,
  };
}

export function sources() {
  return inventory();
}

export function document(id, edition) {
  const entry = sourceAt(id, edition);
  check(entry, 'source_missing', '找不到该材料版次', 404);
  return entry;
}

export function sourcesDelta(id, from, to) {
  const result = compareVersions(id, from, to);
  check(result, 'source_missing', '找不到指定材料的两个版次', 404);
  return result;
}

export function evidence(state, id) {
  const claim = member(state.claims, id, '待核陈述');
  const result = basis(claim);
  return {
    version: state.version,
    summary: card(claim),
    ...result,
    categories: balanceBySource(result.references),
    coverage: mapCoverage(claim),
  };
}

export function decision(state, id) {
  const claim = member(state.claims, id, '待核陈述');
  const data = evidence(state, id);
  const prior = publications(state, id).at(0);
  return {
    ...data,
    previous: prior ?? null,
    decisions: statuses,
    review: claim.review,
    deduced: statuses[data.outcome],
    events: claim.events,
    publicationDraft: data.summary.phase === 'reviewed' && prior?.record !== claim.record ? candidate(claim) : null,
  };
}

export function announcements(state, id = null) {
  if (id) member(state.claims, id, '待核陈述');
  return {version: state.version, items: publications(state, id)};
}

export function announcement(state, id) {
  const notice = member(state.notices, id, '核验公告');
  return structuredClone(notice);
}

export function compare(state, earlier, later) {
  const first = announcement(state, earlier);
  const last = announcement(state, later);
  check(first.claimId === last.claimId, 'unrelated', '请选择同一陈述的公告版次', 422);
  const old = new Map(first.references.map(item => [item.key, item]));
  const next = new Map(last.references.map(item => [item.key, item]));
  const added = last.references.filter(item => !old.has(item.key));
  const removed = first.references.filter(item => !next.has(item.key));
  const changed = last.references.filter(item => old.has(item.key) &&
    (old.get(item.key).scope !== item.scope || old.get(item.key).orientation !== item.orientation))
    .map(after => ({before: old.get(after.key), after}));
  return {
    claimId: first.claimId, earlier, later, added, removed, changed,
    conclusion: {before: first.conclusion, after: last.conclusion},
    statement: {before: first.statement, after: last.statement},
  };
}

export function noticeText(value) {
  return [
    value.heading,
    value.id + ' · ' + value.claimId + ' · 记录 ' + value.record,
    value.statement,
    districts[value.scope.district] + '第 ' + value.scope.from + ' 至 ' + value.scope.through + ' 日',
    '结论：' + statuses[value.conclusion],
    value.review.explanation,
    ...value.references.map(item => item.title + ' 第' + item.edition + '版 第' + item.paragraph + '段 [' +
      item.orientation + '/' + item.scope + '] ' + item.quote),
  ].join('\n') + '\n';
}
