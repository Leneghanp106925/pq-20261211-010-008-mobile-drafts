import {sourceAt} from './catalog.js';
import {check, integer, phrase} from '../room/criteria.js';

const orientations = new Set(['support', 'contrary', 'context']);

export function capture(input) {
  const edition = integer(input.edition, '版次', 1, 99);
  const source = sourceAt(input.sourceId, edition);
  check(source, 'source_missing', '该材料版次不存在', 404);
  const paragraph = integer(input.paragraph, '原文段落', 1, source.paragraphs.length);
  const exact = source.paragraphs[paragraph - 1];
  check(orientations.has(input.orientation), 'bad_orientation', '请选择支持、反证或背景');
  const note = phrase(input.note, '引用说明', 160);
  return {
    key: source.id + ':' + edition + ':' + paragraph,
    sourceId: source.id, edition, paragraph, orientation: input.orientation, note,
    lineage: source.lineage, title: source.title, quote: exact,
    district: source.district, start: source.start, end: source.end,
  };
}

export function applies(claimScope, reference) {
  if (claimScope.district !== reference.district) return 'another_district';
  if (reference.end < claimScope.from || claimScope.through < reference.start) return 'another_period';
  if (reference.start > claimScope.from || reference.end < claimScope.through) return 'partially_applies';
  return 'applies';
}

export function basis(claim) {
  const supporting = new Set();
  const contrary = new Set();
  const references = Object.values(claim.references).map(reference => {
    const scope = applies(claim.scope, reference);
    if (scope === 'applies') {
      if (reference.orientation === 'support') supporting.add(reference.lineage);
      if (reference.orientation === 'contrary') contrary.add(reference.lineage);
    }
    return {...reference, scope};
  });
  let outcome = 'insufficient';
  if (contrary.size) outcome = supporting.size ? 'disputed' : 'contradicted';
  else if (supporting.size >= 2) outcome = 'supported';
  return {
    outcome, references, supports: [...supporting].sort(), contrary: [...contrary].sort(),
    excluded: references.filter(item => item.scope !== 'applies').length,
  };
}

export function balanceBySource(references) {
  const roots = new Map();
  for (const item of references) {
    const group = roots.get(item.lineage) ?? {root: item.lineage, versions: new Set(), support: 0, contrary: 0, excluded: 0};
    group.versions.add(item.sourceId + ':' + item.edition);
    if (item.scope !== 'applies') group.excluded++;
    else if (item.orientation === 'support') group.support++;
    else if (item.orientation === 'contrary') group.contrary++;
    roots.set(item.lineage, group);
  }
  return [...roots.values()].map(group => ({...group, versions: [...group.versions]}));
}
