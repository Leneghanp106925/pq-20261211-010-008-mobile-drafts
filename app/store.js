import {DatabaseSync} from 'node:sqlite';
import {integer, packet, check} from '../room/criteria.js';
import {newDesk} from '../room/state.js';
import {perform} from '../room/work.js';
import {integrity} from '../room/verify.js';
import {draftBase, draftFields, draftConflict, draftView, sameScope} from '../room/drafts.js';

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
}

function operation(op) {
  check(typeof op === 'string' && /^[a-z0-9_-]{8,90}$/iu.test(op),
    'invalid_operation', '操作号无效', 400);
  return op;
}

export function repository(filename, clock = () => new Date()) {
  const sqlite = new DatabaseSync(filename);
  sqlite.exec(`
    PRAGMA busy_timeout=3000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS desks (version INTEGER PRIMARY KEY, state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS changes (op TEXT PRIMARY KEY, request TEXT NOT NULL, receipt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS drafts (
      id TEXT PRIMARY KEY, seq INTEGER NOT NULL, claim_id TEXT NOT NULL,
      status TEXT NOT NULL, payload TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS draft_ops (op TEXT PRIMARY KEY, request TEXT NOT NULL, receipt TEXT NOT NULL);
  `);
  sqlite.prepare('INSERT OR IGNORE INTO desks VALUES (0, ?)').run(JSON.stringify(newDesk()));
  const last = sqlite.prepare('SELECT state FROM desks ORDER BY version DESC LIMIT 1');
  const row = sqlite.prepare('SELECT state FROM desks WHERE version = ?');
  const receiptRow = sqlite.prepare('SELECT request, receipt FROM changes WHERE op = ?');
  const save = sqlite.prepare('INSERT INTO desks VALUES (?, ?)');
  const acknowledge = sqlite.prepare('INSERT INTO changes VALUES (?, ?, ?)');
  const draftRow = sqlite.prepare('SELECT * FROM drafts WHERE id = ?');
  const openRows = sqlite.prepare("SELECT * FROM drafts WHERE status = 'open' AND claim_id = ? ORDER BY seq");
  const topSeq = sqlite.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM drafts');
  const insertDraft = sqlite.prepare('INSERT INTO drafts VALUES (?, ?, ?, ?, ?, ?)');
  const updateDraft = sqlite.prepare('UPDATE drafts SET payload = ?, updated_at = ? WHERE id = ?');
  const closeDraft = sqlite.prepare("UPDATE drafts SET status = ?, updated_at = ? WHERE id = ?");
  const draftReceiptRow = sqlite.prepare('SELECT request, receipt FROM draft_ops WHERE op = ?');
  const acknowledgeDraft = sqlite.prepare('INSERT INTO draft_ops VALUES (?, ?, ?)');
  const draftTally = sqlite.prepare("SELECT claim_id, COUNT(*) AS total FROM drafts WHERE status = 'open' GROUP BY claim_id");

  function load(version = null) {
    const result = version === null ? last.get() : row.get(version);
    check(result, 'version_missing', '找不到工作版次', 404);
    return JSON.parse(result.state);
  }

  function claimOf(desk, id) {
    check(typeof id === 'string' && Object.hasOwn(desk.claims, id), 'not_found', '陈述不存在', 404);
    return desk.claims[id];
  }

  function payloadOf(id) {
    const record = draftRow.get(id);
    check(record && record.status === 'open', 'draft_missing', '找不到可续填的草稿', 404);
    return JSON.parse(record.payload);
  }

  function presented(desk, payload) {
    return draftView(payload, claimOf(desk, payload.claimId), desk.version);
  }

  function drafts(claimId, version = null) {
    const desk = load(version);
    claimOf(desk, claimId);
    return {version: desk.version, items: openRows.all(claimId).map(item => presented(desk, JSON.parse(item.payload)))};
  }

  function draftCounts() {
    const counts = {};
    for (const item of draftTally.all()) counts[item.claim_id] = item.total;
    return counts;
  }

  function draft(action, op, raw, write) {
    operation(op);
    const input = packet(raw);
    const signature = JSON.stringify(stable({action, input}));
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      const prior = draftReceiptRow.get(op);
      if (prior) {
        check(prior.request === signature, 'op_changed', '原操作号已有不同请求内容', 409);
        sqlite.exec('COMMIT');
        return {...JSON.parse(prior.receipt), duplicate: true};
      }
      const desk = load();
      const at = clock().toISOString();
      const result = write(desk, input, at);
      acknowledgeDraft.run(op, signature, JSON.stringify(result));
      sqlite.exec('COMMIT');
      return {...result, duplicate: false};
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  function saveDraft(op, raw) {
    return draft('draft.save', op, raw, (desk, input, at) => {
      if (input.draftId !== undefined) {
        check(typeof input.draftId === 'string', 'draft_missing', '找不到可续填的草稿', 404);
        const stored = payloadOf(input.draftId);
        check(stored.claimId === input.claimId, 'draft_claim', '草稿不属于该陈述', 409);
        claimOf(desk, stored.claimId);
        const fields = draftFields(input, stored);
        Object.assign(stored, fields, {updatedAt: at});
        updateDraft.run(JSON.stringify(stored), at, stored.id);
        return {draftId: stored.id, draft: presented(desk, stored)};
      }
      integer(input.baseVersion, '所看工作版次', 0, Number.MAX_SAFE_INTEGER);
      const seen = load(input.baseVersion);
      const claim = claimOf(seen, input.claimId);
      check(!claim.retired, 'archived', '归档陈述只可查阅', 409);
      const fields = draftFields(input);
      const seq = topSeq.get().seq + 1;
      const payload = {
        id: 'D-' + String(seq).padStart(3, '0'), claimId: claim.id, ...fields,
        base: draftBase(claim, seen.version), createdAt: at, updatedAt: at,
      };
      insertDraft.run(payload.id, seq, claim.id, 'open', JSON.stringify(payload), at);
      return {draftId: payload.id, draft: presented(desk, payload)};
    });
  }

  function confirmDraft(op, raw) {
    return draft('draft.confirm', op, raw, (desk, input, at) => {
      const payload = payloadOf(input.draftId);
      const claim = claimOf(desk, payload.claimId);
      check(!claim.retired, 'archived', '归档陈述只可查阅', 409);
      const seen = input.seen;
      check(seen && seen.statement === claim.statement && seen.scope && sameScope(seen.scope, claim.scope),
        'draft_changed', '陈述已再次变动，请重新核对差异', 409,
        {difference: draftView(payload, claim, desk.version).difference});
      Object.assign(payload, draftFields(payload, payload), {
        base: draftBase(claim, desk.version), updatedAt: at,
      });
      updateDraft.run(JSON.stringify(payload), at, payload.id);
      return {draftId: payload.id, draft: draftView(payload, claim, desk.version)};
    });
  }

  function discardDraft(op, raw) {
    return draft('draft.discard', op, raw, (desk, input, at) => {
      const payload = payloadOf(input.draftId);
      closeDraft.run('discarded', at, payload.id);
      return {draftId: payload.id, version: desk.version};
    });
  }

  function apply(action, op, raw) {
    operation(op);
    const {version, ...input} = packet(raw);
    integer(version, '工作版次', 0, Number.MAX_SAFE_INTEGER);
    const signature = JSON.stringify(stable({action, version, input}));
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      const prior = receiptRow.get(op);
      if (prior) {
        check(prior.request === signature, 'op_changed', '原操作号已有不同请求内容', 409);
        sqlite.exec('COMMIT');
        return {...JSON.parse(prior.receipt), duplicate: true};
      }
      const state = load();
      check(state.version === version, 'stale', '工作台已有更新，请按新版核对后再办理', 409, {version: state.version});
      let draft = null;
      if (action === 'attach' && input.draftId !== undefined) {
        draft = payloadOf(input.draftId);
        check(draft.claimId === input.id, 'draft_claim', '草稿不属于该陈述', 409);
        const difference = draftConflict(draft, state.claims[input.id]);
        check(!difference, 'draft_changed', '陈述范围已变更，请核对差异后再确认草稿', 409, {difference});
      }
      const at = clock().toISOString();
      const impact = perform(state, action, input, at);
      integrity(state);
      const receipt = {...impact, at, version: ++state.version, op};
      save.run(state.version, JSON.stringify(state));
      if (draft) closeDraft.run('applied', at, draft.id);
      acknowledge.run(op, signature, JSON.stringify(receipt));
      sqlite.exec('COMMIT');
      return {...receipt, duplicate: false};
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  return {load, apply, drafts, draftCounts, saveDraft, confirmDraft, discardDraft, close: () => sqlite.close()};
}
