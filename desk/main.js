import {Answer, post, read} from './requests.js';
import {button, elm} from './elements.js';
import {showDesk} from './inbox.js';

const root = document.getElementById('app');
const area = elm('main', {'aria-label': '公告核验工作区'});
const status = elm('p', {role: 'status', 'aria-live': 'polite'});
const versionLabel = elm('p', {class: 'subtle'});
const retry = button('重试原操作', () => run(pending), {hidden: true});
const refresh = button('刷新工作台', () => reload());
const routes = {
  evidence: () => import('./materials.js'),
  review: () => import('./review.js'),
  notices: () => import('./notices.js'),
};
root.append(
  elm('header', {}, elm('div', {}, elm('h1', {}, '公告核验室'), versionLabel),
    elm('nav', {'aria-label': '视图'}, button('待核陈述', () => go({view: 'inbox'})),
      button('核验公告', () => go({view: 'notices'})), refresh)),
  elm('div', {class: 'notice'}, status, retry), area);

function stored() {
  try {
    return JSON.parse(sessionStorage.getItem('notice-view') ?? 'null') ?? {};
  } catch {
    return {};
  }
}

const saved = stored();
let dashboard;
let selection = saved.selection ?? {view: 'inbox'};
let filter = saved.filter ?? 'all';
let latestBoard;
let latestView;
let pending;
let saving = false;

function tell(message, warning = false) {
  status.textContent = message;
  status.classList.toggle('warning', warning);
}

async function reload() {
  latestBoard?.abort();
  const request = new AbortController();
  latestBoard = request;
  refresh.disabled = true;
  try {
    const result = await read('/api/desk', request.signal);
    if (request.signal.aborted) return;
    dashboard = result;
    versionLabel.textContent = '工作版 ' + dashboard.version;
    if (selection.id && !result.claims.some(item => item.id === selection.id)) selection = {view: 'inbox'};
    await go(selection);
  } catch (error) {
    if (!request.signal.aborted) tell(error.message, true);
  } finally {
    if (latestBoard === request) refresh.disabled = false;
  }
}

function send(action, values) {
  if (saving) return;
  if (pending) {
    tell('请先核对未收到回执的原操作。', true);
    return;
  }
  pending = {action, op: crypto.randomUUID(), data: {version: dashboard.version, ...values}};
  void run(pending);
}

async function run(item) {
  if (saving || !item) return;
  saving = true;
  retry.disabled = true;
  area.toggleAttribute('inert', true);
  try {
    const receipt = await post(item.action, item.op, item.data);
    pending = null;
    if (item.action === 'open') {
      filter = 'all';
      selection = {view: 'inbox'};
    }
    tell(receipt.duplicate ? '已找回原回执，工作版 ' + receipt.version : '已办理，工作版 ' + receipt.version);
    await reload();
  } catch (error) {
    if (error instanceof Answer && error.status < 500) {
      pending = null;
      tell(error.message, true);
      if (['stale', 'draft_changed'].includes(error.code)) await reload();
    } else {
      tell('未收到回执，可重试同一原操作。', true);
    }
  } finally {
    saving = false;
    retry.hidden = !pending;
    retry.disabled = false;
    area.removeAttribute('inert');
  }
}

async function go(target) {
  if (!dashboard) return;
  const request = new AbortController();
  const stale = latestView;
  latestView = request;
  stale?.abort();
  selection = target;
  try {
    sessionStorage.setItem('notice-view', JSON.stringify({selection, filter}));
  } catch {
    // The drafts themselves live on the server; only the last view is advisory.
  }
  area.setAttribute('aria-busy', 'true');
  const current = () => latestView === request && !request.signal.aborted;
  try {
    let visible;
    if (target.view === 'inbox') {
      visible = showDesk(dashboard, send, go, filter, value => {
        filter = value;
        void go(target);
      });
    } else {
      area.replaceChildren(elm('p', {class: 'quiet'}, '正在读取材料…'));
      const module = await routes[target.view]();
      if (!current()) return;
      visible = await module.paint({dashboard, target, signal: request.signal, send, go, reload});
    }
    if (current()) area.replaceChildren(visible);
  } catch (error) {
    if (current()) area.replaceChildren(elm('p', {role: 'alert', class: 'warning'}, error.message),
      button('重试载入', () => go(target)));
  } finally {
    if (latestView === request) area.removeAttribute('aria-busy');
  }
}

void reload();
