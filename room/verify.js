import {sourceAt} from '../sources/catalog.js';
import {basis} from '../sources/citations.js';

function expect(value, item, invariant) {
  if (!value) throw new Error(item + ' 的' + invariant + '不一致');
}

function approved(claim) {
  if (claim.review?.record !== claim.record) return;
  const computed = basis(claim);
  const recorded = claim.review;
  expect(recorded.outcome === computed.outcome &&
    JSON.stringify(recorded.supports) === JSON.stringify(computed.supports) &&
    JSON.stringify(recorded.contrary) === JSON.stringify(computed.contrary),
  claim.id, '核验依据');
}

function closed(claim, notices) {
  if (!claim.retired) return;
  expect(claim.review?.record === claim.record, claim.id, '归档核验');
  expect(Object.values(notices).filter(item => item.claimId === claim.id)
    .every(item => item.record <= claim.record), claim.id, '归档公告');
}

export function integrity(state) {
  for (const claim of Object.values(state.claims)) {
    expect(claim.events[0]?.type === 'opened', claim.id, '登记记录');
    let prior = 0;
    for (const event of claim.events) {
      const record = event.record ?? prior;
      expect(record >= prior && record <= claim.record, claim.id, '操作版次');
      prior = record;
    }
    for (const item of Object.values(claim.references)) {
      expect(sourceAt(item.sourceId, item.edition)?.paragraphs[item.paragraph - 1] === item.quote,
        item.key, '原文摘录');
    }
    approved(claim);
    closed(claim, state.notices);
  }
  const latest = new Map();
  for (const note of Object.values(state.notices)) {
    const claim = state.claims[note.claimId];
    const previous = latest.get(note.claimId);
    expect(claim && note.record <= claim.record && note.review.record === note.record &&
      note.review.outcome === note.conclusion, note.id, '签发版本');
    expect(note.supersedes === (previous?.id ?? null) &&
      (!previous || previous.record < note.record), note.id, '公告谱系');
    expect(claim.events.some(event => event.type === 'issued' && event.notice === note.id &&
      event.record === note.record), note.id, '签发操作');
    latest.set(note.claimId, note);
  }
  return true;
}
