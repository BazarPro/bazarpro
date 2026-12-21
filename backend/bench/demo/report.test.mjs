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
  write('after', '22|415.40|0');
  assert.equal(report().status, 1);
  write('after', '23|425.40|1');
  assert.equal(report().status, 1);
  write('after', '23|425.40|0');
  write('browser.json', JSON.stringify({ samples: [3100], failures: 0 }));
  assert.equal(report().status, 1);
});
