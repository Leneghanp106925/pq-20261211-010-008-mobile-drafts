import {member, check} from '../room/criteria.js';
import {claimPhase, phaseLabels} from '../room/state.js';
import {basis} from '../sources/citations.js';

function changed(first, current) {
  const afterByKey = new Map(current.map(item => [item.key, item]));
  const oldByKey = new Map(first.map(item => [item.key, item]));
  const added = current.filter(item => !oldByKey.has(item.key));
  const removed = first.filter(item => !afterByKey.has(item.key));
  const updated = [];
  for (const fresh of current) {
    const previous = oldByKey.get(fresh.key);
    if (!previous) continue;
    if (fresh.scope !== previous.scope || fresh.orientation !== previous.orientation || fresh.note !== previous.note) {
      updated.push({before: previous, after: fresh});
    }
  }
  return {added, removed, updated};
}

function summary(claim) {
  return {
    scope: claim.scope, statement: claim.statement, record: claim.record,
    phase: phaseLabels[claimPhase(claim)], reviewed: claim.review?.record ?? null,
  };
}

export function filingChanges(earlier, later, id) {
  check(later.version >= earlier.version, 'version_order', '对照的终点应在起点之后');
  const one = member(earlier.claims, id, '原工作版陈述');
  const two = member(later.claims, id, '现工作版陈述');
  const before = basis(one);
  const after = basis(two);
  return {
    id, from: earlier.version, to: later.version,
    before: {...summary(one), outcome: before.outcome},
    after: {...summary(two), outcome: after.outcome},
    references: changed(before.references, after.references),
    actions: two.events.slice(one.events.length),
  };
}
