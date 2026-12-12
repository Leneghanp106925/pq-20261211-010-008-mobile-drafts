import {sourceAt} from '../sources/catalog.js';
import {applies} from '../sources/citations.js';
import {check, integer} from './criteria.js';

const orientations = new Set(['support', 'contrary', 'context']);

export function sameScope(left, right) {
  return left.district === right.district && left.from === right.from && left.through === right.through;
}

function overlap(scope, source) {
  const from = Math.max(scope.from, source.start);
  const through = Math.min(scope.through, source.end);
  return from <= through ? {from, through, days: through - from + 1} : null;
}

export function draftFields(input, fallback = {}) {
  check(input && typeof input === 'object' && !Array.isArray(input), 'bad_packet', '提交必须为对象', 400);
  const sourceId = input.sourceId ?? fallback.sourceId;
  check(typeof sourceId === 'string' && /^[a-z-]+$/u.test(sourceId), 'invalid_source', '请选择材料来源', 400);
  const edition = integer(input.edition ?? fallback.edition, '版次', 1, 99);
  const source = sourceAt(sourceId, edition);
  check(source, 'source_missing', '该材料版次不存在', 404);
  const paragraph = integer(input.paragraph ?? fallback.paragraph, '原文段落', 1, source.paragraphs.length);
  const orientation = input.orientation ?? fallback.orientation ?? '';
  check(orientation === '' || orientations.has(orientation), 'bad_orientation', '请选择支持、反证或背景');
  const note = input.note ?? fallback.note ?? '';
  check(typeof note === 'string' && note.length <= 160 && !/[\u0000-\u001f]/u.test(note),
    'invalid_text', '引用说明内容或长度无效');
  return {sourceId, edition, paragraph, orientation, note};
}

export function draftBase(claim, version) {
  return {version, record: claim.record, scope: {...claim.scope}, statement: claim.statement};
}

export function draftMoved(payload, claim) {
  return payload.base.statement !== claim.statement || !sameScope(payload.base.scope, claim.scope);
}

export function draftView(payload, claim, version) {
  const source = sourceAt(payload.sourceId, payload.edition);
  check(source, 'source_missing', '该材料版次不存在', 404);
  return {
    id: payload.id, claimId: payload.claimId,
    source: {
      id: source.id, edition: source.edition, title: source.title, lineage: source.lineage,
      district: source.district, start: source.start, end: source.end,
      paragraphCount: source.paragraphs.length,
    },
    paragraph: payload.paragraph, orientation: payload.orientation, note: payload.note,
    quote: source.paragraphs[payload.paragraph - 1],
    base: {...payload.base, scope: {...payload.base.scope}},
    current: {version, record: claim.record, scope: {...claim.scope}, statement: claim.statement},
    changed: draftMoved(payload, claim),
    retired: Boolean(claim.retired),
    difference: {
      statement: {before: payload.base.statement, after: claim.statement},
      scope: {before: {...payload.base.scope}, after: {...claim.scope}},
      applies: {
        before: applies(payload.base.scope, source),
        after: applies(claim.scope, source),
      },
      overlap: {
        before: overlap(payload.base.scope, source),
        after: overlap(claim.scope, source),
      },
    },
    createdAt: payload.createdAt, updatedAt: payload.updatedAt,
  };
}

export function draftConflict(payload, claim) {
  return claim && draftMoved(payload, claim) ? draftView(payload, claim, null).difference : null;
}
