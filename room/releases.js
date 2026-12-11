import {basis} from '../sources/citations.js';
import {check, phrase} from './criteria.js';
import {claimPhase, history, number} from './state.js';

function line(item) {
  const {key, title, edition, paragraph, quote, orientation, scope} = item;
  return {key, title, edition, paragraph, quote, orientation, scope};
}

export function candidate(claim) {
  const result = basis(claim);
  return {
    claimId: claim.id,
    record: claim.record,
    statement: claim.statement,
    scope: claim.scope,
    conclusion: result.outcome,
    review: claim.review,
    references: result.references.map(line),
  };
}

export function release(state, claim, input, at) {
  check(claimPhase(claim) === 'reviewed', 'unreviewed', '材料有更新，请先核验这版陈述', 409);
  const all = Object.values(state.notices).filter(item => item.claimId === claim.id);
  const previous = all.at(-1);
  check(!previous || previous.record !== claim.record, 'already_published', '当前核验已签发', 409);
  const writer = phrase(input.writer, '签发岗位', 40);
  const heading = phrase(input.heading, '公告标题', 80);
  const id = number('N', state.nextPublication++);
  const snapshot = structuredClone(candidate(claim));
  state.notices[id] = {...snapshot, id, at, writer, heading, supersedes: previous?.id ?? null};
  history(claim, 'issued', at, {notice: id, record: snapshot.record});
  return {claimId: claim.id, noticeId: id};
}

export function publications(state, claimId = null) {
  return Object.values(state.notices)
    .filter(item => claimId === null || item.claimId === claimId)
    .map(({id, claimId, record, heading, conclusion, at, supersedes}) =>
      ({id, claimId, record, heading, conclusion, at, supersedes}))
    .reverse();
}
