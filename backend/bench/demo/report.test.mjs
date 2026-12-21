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
