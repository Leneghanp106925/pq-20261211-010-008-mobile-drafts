import {districts} from '../sources/catalog.js';

export class Conflict extends Error {
  constructor(code, message, status = 422, details = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function check(value, code, message, status, details) {
  if (!value) throw new Conflict(code, message, status, details);
}

export function phrase(value, name, max) {
  check(typeof value === 'string', 'invalid_text', name + '应为文字');
  const result = value.trim();
  check(result.length && result.length <= max && !/[\u0000-\u001f]/u.test(result),
    'invalid_text', name + '内容或长度无效');
  return result;
}

export function integer(value, name, min, max) {
  check(Number.isSafeInteger(value) && value >= min && value <= max,
    'invalid_number', name + '不在允许区间');
  return value;
}

export function member(items, key, label) {
  check(typeof key === 'string' && Object.hasOwn(items, key), 'not_found', label + '不存在', 404);
  return items[key];
}

export function scope(input) {
  member(districts, input.district, '片区');
  const from = integer(input.from, '开始日', 1, 31);
  const through = integer(input.through, '结束日', from, 31);
  return {district: input.district, from, through};
}

export function packet(input) {
  check(input && typeof input === 'object' && !Array.isArray(input), 'bad_packet', '提交必须为对象', 400);
  return input;
}
