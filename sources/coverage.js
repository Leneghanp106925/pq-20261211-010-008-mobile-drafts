function same(left, right) {
  return left.support.join(',') === right.support.join(',') &&
    left.contrary.join(',') === right.contrary.join(',');
}

function tally(references, day) {
  const support = new Set();
  const contrary = new Set();
  for (const item of references) {
    if (item.start > day || item.end < day) continue;
    if (item.orientation === 'support') support.add(item.lineage);
    if (item.orientation === 'contrary') contrary.add(item.lineage);
  }
  return {support: [...support].sort(), contrary: [...contrary].sort()};
}

function track({support, contrary}) {
  if (support.length && contrary.length) return 'mixed';
  if (contrary.length) return 'contrary';
  if (support.length >= 2) return 'multiple';
  if (support.length === 1) return 'single';
  return 'none';
}

export function mapCoverage(claim) {
  const source = Object.values(claim.references).filter(item => item.district === claim.scope.district);
  const spans = [];
  for (let day = claim.scope.from; day <= claim.scope.through; day++) {
    const rank = tally(source, day);
    const previous = spans.at(-1);
    if (previous && same(previous, rank)) {
      previous.through = day;
    } else {
      spans.push({from: day, through: day, ...rank, label: track(rank)});
    }
  }
  const unsupported = spans.filter(item => ['single', 'none'].includes(item.label))
    .reduce((days, item) => days + item.through - item.from + 1, 0);
  const mixed = spans.filter(item => item.label === 'mixed')
    .reduce((days, item) => days + item.through - item.from + 1, 0);
  return {spans, unsupported, mixed};
}
