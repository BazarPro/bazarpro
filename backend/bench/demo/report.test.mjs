import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

test('report checks new purchases against the seeded baseline and validates browser samples', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bench-report-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const write = (name, value) => writeFileSync(join(dir, name), value);
  const report = () =>
    spawnSync(process.execPath, [fileURLToPath(new URL('./report.mjs', import.meta.url)), dir], {
      encoding: 'utf8',
    });
  for (const file of ['images', 'profile', 'server.log']) write(file, '');
  write('before', '21|405.40|0');
  write('k6.json', JSON.stringify({ metrics: { sold_items: { count: 2 } } }));
  write('browser.json', JSON.stringify({ samples: [150, 100], failures: 0 }));
  write('after', '23|425.40|0');
  const ok = report();
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /20\.00 € Umsatz/);
  write('backend.cpu', '10000\n2010000\n');
  write('local.log', '000 5.000\n200 0.083\n200 0.012\n');
  write(
    'k6.json',
    JSON.stringify({
      metrics: {
        sold_items: { count: 2 },
        catalog_builds: { count: 1 },
        catalog_compressions: { count: 2 },
        scan_total: { 'p(95)': 15 },
        sale_total: { 'p(95)': 70 },
        sale_retries: { count: 3 },
      },
    })
  );
  const measured = report();
  assert.equal(measured.status, 0, measured.stderr);
  assert.match(measured.stdout, /Backend-CPU 2\.00 s/);
  assert.match(measured.stdout, /2 Aufrufe, p95 83\.0 ms/);
  assert.match(measured.stdout, /total \| 15\.00 \| 70\.00/);
  assert.match(measured.stdout, /Wiederholungen beim Verkauf 3/);
  assert.match(measured.stdout, /Katalogberechnungen 1 pro gebuchtem Artikel 0\.500/);
  write('after', '22|415.40|0');
  assert.equal(report().status, 1);
  write('after', '23|425.40|1');
  assert.equal(report().status, 1);
  write('after', '23|425.40|0');
  write('browser.json', JSON.stringify({ samples: [3100], failures: 0 }));
  assert.equal(report().status, 1);
});

test('grid keeps percentiles separate and distinguishes thresholds from incomplete runs', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bench-grid-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const write = (file, value) => writeFileSync(join(dir, file), value);
  const report = () =>
    spawnSync(process.execPath, [fileURLToPath(new URL('./report.mjs', import.meta.url)), dir], {
      encoding: 'utf8',
      env: { ...process.env, GRID_STAGE: '123-1-2025-1500' },
    });
  for (const file of ['images', 'profile', 'server.log']) write(file, '');
  write('before', '21|100|0');
  write('after', '23|120|0');
  write('k6.json', JSON.stringify({ metrics: { sold_items: { count: 2 } } }));
  write('browser.json', JSON.stringify({ samples: [50], failures: 0 }));
  function worker(i, errors = 0) {
    write('visitors-' + i + '.time', 'Command exited with non-zero status 99\n3 1 2 1024');
    write(
      'visitors-' + i + '.json',
      JSON.stringify({
        metrics: {
          http_req_failed: { value: errors },
          checks: { passes: 0, fails: 0, value: 0 },
          updates_received: { count: 10 },
          page_load: { 'p(95)': i * 100 },
          update_refetch: { 'p(95)': i * 50 },
        },
      })
    );
  }
  worker(1);
  worker(2);
  assert.equal(report().status, 1);
  worker(3);
  for (const [name, limit] of [
    ['scan', 300],
    ['sale', 500],
  ]) {
    write(
      'k6.json',
      JSON.stringify({ metrics: { sold_items: { count: 2 }, [name]: { 'p(95)': limit } } })
    );
    assert.equal(report().status, 99);
  }
  write('k6.json', JSON.stringify({ metrics: { sold_items: { count: 2 } } }));
  const ok = report();
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /3 \| 300 \| 150 \| 10 \| 0.000 % \| 200 % \| 1/);
  write('hardware', '1000000000 1000 500 1000 0\n3000000000 3001000 1000500 10485760 0');
  write('relay.log', 'cpu  1 0 0 1 0 0 0 0\ncpu  4 0 0 2 0 0 0 0');
  const hw = report();
  assert.match(hw.stdout, /SSH-Weiterleitung im Mittel 75.0 %, maximal 75.0 %/);
  assert.equal(hw.status, 0, hw.stderr);
  assert.match(hw.stdout, /Stack-CPU 3.00 s, davon Traefik 1.00 s/);
  assert.match(hw.stdout, /1.50 Kerne.*10 MiB/);
  write('hardware', '1000000000 1000 500 1000 0\n3000000000 3001000 1000500 10485760 1');
  assert.equal(report().status, 1);
  rmSync(join(dir, 'hardware'));
  worker(3, 0.005);
  assert.equal(report().status, 99);
  write('after', '24|125|0');
  const unmatched = report();
  assert.equal(unmatched.status, 1);
  assert.match(unmatched.stdout, /WS-Fehler/);
  write('after', '23|120|0');
  worker(3, 0.03);
  assert.equal(report().status, 1);
});
