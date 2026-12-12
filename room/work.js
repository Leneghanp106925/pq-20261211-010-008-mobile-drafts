import {basis, capture} from '../sources/citations.js';
import {check, member, phrase, scope} from './criteria.js';
import {release} from './releases.js';
import {claimPhase, history, number, statuses} from './state.js';

function openClaim(state, input, at) {
  const statement = phrase(input.statement, '待核陈述', 160);
  const region = scope(input);
  const id = number('C', state.nextCase++);
  const claim = {
    id, statement, scope: region, record: 1, references: {}, review: null, retired: null, events: [],
  };
  state.claims[id] = claim;
  history(claim, 'opened', at, {record: claim.record});
  return {claimId: id};
}

function amend(claim, input, at) {
  const statement = phrase(input.statement, '待核陈述', 160);
  const region = scope(input);
  const same = statement === claim.statement && JSON.stringify(region) === JSON.stringify(claim.scope);
  check(!same, 'unchanged', '陈述内容和范围未改变', 409);
  claim.statement = statement;
  claim.scope = region;
  claim.record++;
  history(claim, 'amended', at, {record: claim.record});
}

function attach(claim, input, at) {
  const reference = capture(input);
  const previous = claim.references[reference.key];
  check(!previous || previous.orientation !== reference.orientation || previous.note !== reference.note,
    'unchanged', '该原文摘录已有相同的引用说明', 409);
  claim.references[reference.key] = reference;
  claim.record++;
  history(claim, previous ? 'reclassified' : 'attached', at,
    {key: reference.key, record: claim.record, ...(input.draftId ? {draftId: input.draftId} : {})});
}

function detach(claim, input, at) {
  member(claim.references, input.key, '引用');
  const reason = phrase(input.reason, '移除原因', 100);
  delete claim.references[input.key];
  claim.record++;
  history(claim, 'detached', at, {key: input.key, reason, record: claim.record});
}

function review(claim, input, at) {
  check(claim.review?.record !== claim.record, 'review_exists', '正在查阅的证据已有正式核验', 409);
  const reviewer = phrase(input.reviewer, '核验员', 40);
  const explanation = phrase(input.explanation, '核验说明', 300);
  const decision = member(statuses, input.outcome, '核验结论');
  const computed = basis(claim);
  check(input.outcome === computed.outcome, 'basis_conflict', '结论与当前证据范围或独立来源不一致',
    409, {label: statuses[computed.outcome], expected: computed.outcome, received: decision});
  claim.review = {
    record: claim.record, outcome: computed.outcome, reviewer, explanation, at,
    supports: computed.supports, contrary: computed.contrary,
  };
  history(claim, 'reviewed', at, {record: claim.record, reviewer, outcome: computed.outcome});
}

function archive(claim, input, at) {
  check(claimPhase(claim) === 'reviewed', 'unreviewed', '归档前须完成当前材料的核验', 409);
  claim.retired = {reason: phrase(input.reason, '归档缘由', 120), at};
  history(claim, 'archived', at, claim.retired);
}

const changes = {amend, attach, detach, review, archive};

export function perform(state, action, input, at) {
  if (action === 'open') return openClaim(state, input, at);
  const claim = member(state.claims, input.id, '陈述');
  check(!claim.retired, 'archived', '归档陈述只可查阅', 409);
  if (action === 'release') return release(state, claim, input, at);
  member(changes, action, '办理动作')(claim, input, at);
  return {claimId: claim.id};
}
