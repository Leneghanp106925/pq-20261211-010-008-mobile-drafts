import {sourceAt} from './catalog.js';

function common(a, b) {
  const counts = Array.from({length: a.length + 1}, () => Array(b.length + 1).fill(0));
  for (let left = a.length - 1; left >= 0; left--) {
    for (let right = b.length - 1; right >= 0; right--) {
      counts[left][right] = a[left] === b[right] ? 1 + counts[left + 1][right + 1]
        : Math.max(counts[left + 1][right], counts[left][right + 1]);
    }
  }
  return counts;
}

export function compareParagraphs(first, second) {
  const cost = common(first, second);
  const together = [];
  const deleted = [];
  const inserted = [];
  let from = 0;
  let to = 0;
  while (from < first.length && to < second.length) {
    if (first[from] === second[to]) {
      together.push({from: from + 1, to: to + 1, text: first[from]});
      from++;
      to++;
    } else if (cost[from + 1][to] >= cost[from][to + 1]) {
      deleted.push({paragraph: from + 1, text: first[from]});
      from++;
    } else {
      inserted.push({paragraph: to + 1, text: second[to]});
      to++;
    }
  }
  while (from < first.length) {
    deleted.push({paragraph: from + 1, text: first[from]});
    from++;
  }
  while (to < second.length) {
    inserted.push({paragraph: to + 1, text: second[to]});
    to++;
  }
  return {together, deleted, inserted};
}

export function compareVersions(id, from, to) {
  const previous = sourceAt(id, from);
  const current = sourceAt(id, to);
  if (!previous || !current) return null;
  return {
    source: id, from, to,
    scopeChanged: previous.district !== current.district ||
      previous.start !== current.start || previous.end !== current.end,
    ...compareParagraphs(previous.paragraphs, current.paragraphs),
  };
}
