import assert from 'node:assert/strict';

export const screen = {viewport: {width: 391, height: 844}, hasTouch: true, isMobile: true, deviceScaleFactor: 2};
export const limit = {offline: false, latency: 65, downloadThroughput: 145 * 1024, uploadThroughput: 88 * 1024};
export const slowdown = 3;

function usedRanges(ranges) {
  const cuts = [...new Set(ranges.flatMap(item => [item.startOffset, item.endOffset]))].sort((a, b) => a - b);
  let used = 0;
  for (let i = 1; i < cuts.length; i++) {
    const left = cuts[i - 1], right = cuts[i];
    const containers = ranges.filter(item => item.startOffset <= left && item.endOffset >= right);
    const closest = containers.toSorted((a, b) => a.endOffset - a.startOffset - (b.endOffset - b.startOffset))[0];
    if (closest?.count) used += right - left;
  }
  return used;
}

export async function begin(context, page, scripts) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', {cacheDisabled: true});
  await cdp.send('Network.emulateNetworkConditions', limit);
  await cdp.send('Emulation.setCPUThrottlingRate', {rate: slowdown});
  await page.addInitScript(() => {
    window.cumulativeShifts = 0;
    performance.setResourceTimingBufferSize(350);
    const changes = new PerformanceObserver(entries => {
      for (const item of entries.getEntries()) {
        if (!item.hadRecentInput) window.cumulativeShifts += item.value;
      }
    });
    changes.observe({type: 'layout-shift', buffered: true});
  });
  await page.coverage.startJSCoverage({resetOnNavigation: false});
  const files = new Map(scripts.map(item => ['/' + item.file, item]));
  const scriptSeen = new Set();
  const paths = [];
  const errors = [];
  const stages = [];
  let cursor = 0;
  page.on('request', request => paths.push(new URL(request.url()).pathname));
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 500) errors.push(new URL(response.url()).pathname + ' ' + response.status());
  });

  async function inspect(name) {
    const read = await page.evaluate(() => ({
      contentWidth: document.documentElement.scrollWidth,
      width: document.documentElement.clientWidth,
      elapsed: Math.round(performance.now()),
      shift: window.cumulativeShifts,
      paint: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0),
      observed: performance.getEntriesByType('resource').map(item => ({
        file: new URL(item.name).pathname, decoded: item.decodedBodySize, wire: item.transferSize,
      })),
    }));
    assert.equal(read.width, read.contentWidth, name + ' 导致整页横向滚动');
    const fresh = [];
    for (const resource of read.observed) {
      if (!files.has(resource.file) || scriptSeen.has(resource.file)) continue;
      scriptSeen.add(resource.file);
      const artifact = files.get(resource.file);
      assert.equal(artifact.actual, resource.decoded);
      assert.ok(resource.wire >= resource.decoded);
      fresh.push({...resource, feature: artifact.source});
    }
    const api = paths.slice(cursor).filter(path => path.startsWith('/api/'));
    cursor = paths.length;
    stages.push({name, api, scripts: fresh,
      decoded: fresh.reduce((all, item) => all + item.decoded, 0),
      wire: fresh.reduce((all, item) => all + item.wire, 0),
      elapsed: read.elapsed, paint: read.paint, shift: Number(read.shift.toFixed(5))});
  }

  async function finish() {
    const result = await page.coverage.stopJSCoverage();
    const executed = result.flatMap(item => {
      if (!item.url.startsWith('http')) return [];
      const path = new URL(item.url).pathname;
      if (!files.has(path)) return [];
      return [{path, characters: item.source.length, used: usedRanges(item.functions.flatMap(fn => fn.ranges))}];
    });
    assert.deepEqual(errors, []);
    assert.ok(executed.some(item => item.used > 0));
    return {stages, executed};
  }
  return {inspect, finish};
}

function undated(value) {
  if (Array.isArray(value)) return value.map(undated);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => key !== 'at')
    .map(([key, item]) => [key, undated(item)]));
}

export function paired(single, split) {
  assert.deepEqual(undated(single.consequence), undated(split.consequence));
  const [initial, materials, adjudication, annex, reopen] = split.stages;
  assert.deepEqual(initial.scripts.map(item => item.feature), ['main.js']);
  assert.deepEqual(initial.api, ['/api/desk']);
  assert.ok(initial.decoded <= 10500, '首页至可选择案件的实际 JS 超出 10,500 字节');
  assert.ok(initial.decoded <= single.stages[0].decoded * 0.8);
  assert.ok(initial.wire < single.stages[0].wire);
  assert.deepEqual(materials.scripts.map(item => item.feature), ['materials.js']);
  assert.deepEqual(adjudication.scripts.map(item => item.feature), ['review.js']);
  assert.deepEqual(annex.scripts.map(item => item.feature), ['notices.js']);
  assert.equal(reopen.scripts.length, 0);
  assert.ok(single.stages.slice(1).every(stage => stage.scripts.length === 0));
}
