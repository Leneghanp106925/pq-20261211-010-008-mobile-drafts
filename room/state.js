export const statuses = {
  insufficient: '依据不足',
  supported: '有独立支持',
  disputed: '存在冲突',
  contradicted: '受到反证',
};

export function newDesk() {
  return {version: 0, nextCase: 1, nextPublication: 1, claims: {}, notices: {}};
}

export function number(prefix, seq) {
  return prefix + '-' + String(seq).padStart(3, '0');
}

export function history(claim, type, at, changes = {}) {
  claim.events.push({type, at, ...changes});
}

export function claimPhase(claim) {
  if (claim.retired) return 'closed';
  if (!claim.review) return 'collecting';
  if (claim.review.record !== claim.record) return 'needs_review';
  return 'reviewed';
}

export const phaseLabels = {
  collecting: '收集中', needs_review: '待重审', reviewed: '已核验', closed: '已归档',
};
