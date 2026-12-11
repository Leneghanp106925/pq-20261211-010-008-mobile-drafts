import {DatabaseSync} from 'node:sqlite';
import {integer, packet, check} from '../room/criteria.js';
import {newDesk} from '../room/state.js';
import {perform} from '../room/work.js';
import {integrity} from '../room/verify.js';

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
}

export function repository(filename, clock = () => new Date()) {
  const sqlite = new DatabaseSync(filename);
  sqlite.exec(`
    PRAGMA busy_timeout=3000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS desks (version INTEGER PRIMARY KEY, state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS changes (op TEXT PRIMARY KEY, request TEXT NOT NULL, receipt TEXT NOT NULL);
  `);
  sqlite.prepare('INSERT OR IGNORE INTO desks VALUES (0, ?)').run(JSON.stringify(newDesk()));
  const last = sqlite.prepare('SELECT state FROM desks ORDER BY version DESC LIMIT 1');
  const row = sqlite.prepare('SELECT state FROM desks WHERE version = ?');
  const receiptRow = sqlite.prepare('SELECT request, receipt FROM changes WHERE op = ?');
  const save = sqlite.prepare('INSERT INTO desks VALUES (?, ?)');
  const acknowledge = sqlite.prepare('INSERT INTO changes VALUES (?, ?, ?)');

  function load(version = null) {
    const result = version === null ? last.get() : row.get(version);
    check(result, 'version_missing', '找不到工作版次', 404);
    return JSON.parse(result.state);
  }

  function apply(action, op, raw) {
    check(typeof op === 'string' && /^[a-z0-9_-]{8,90}$/iu.test(op),
      'invalid_operation', '操作号无效', 400);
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
      const at = clock().toISOString();
      const impact = perform(state, action, input, at);
      integrity(state);
      const receipt = {...impact, at, version: ++state.version, op};
      save.run(state.version, JSON.stringify(state));
      acknowledge.run(op, signature, JSON.stringify(receipt));
      sqlite.exec('COMMIT');
      return {...receipt, duplicate: false};
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  return {load, apply, close: () => sqlite.close()};
}
