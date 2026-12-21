import { existsSync, readFileSync } from 'node:fs';
const read = (file) => readFileSync(process.argv[2] + '/' + file, 'utf8').trim();
const { metrics } = JSON.parse(read('k6.json'));
const { samples, failures } = JSON.parse(read('browser.json'));
const [before, initial] = read('before').split('|').map(Number);
const [after, total, errors] = read('after').split('|').map(Number);
const sold = metrics.sold_items?.count ?? 0;
const p95 = samples.sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1];
console.log('# Basartag auf dem Demo-Server\n');
console.log(read('profile'));
console.log(read('images').replaceAll('\n', '  \n'));
console.log('\n| Messung | p95 (ms) |\n|---|---:|');
for (const name of [
  'scan',
  'sale',
  'page_load',
  'page_load_signed_in',
  'update_refetch',
  'http_req_duration',
]) {
  console.log('|', name, '|', metrics[name]?.['p(95)']?.toFixed(1) ?? '–', '|');
}
console.log('| Chromium |', p95 ?? '–', '|\n');
console.log(
  samples.length,
  'Seitenaufrufe,',
  failures,
  'Browserfehler. HTTP-Fehlerquote',
  ((metrics.http_req_failed?.value ?? 0) * 100).toFixed(3) + ' %.\n'
);
console.log(
  sold,
  'bestätigte Artikel,',
  after - before,
  'neue Buchungen,',
  (total - initial).toFixed(2),
  '€ Umsatz,',
  errors,
  'Inkonsistenzen.'
);
if (!sold || after - before !== sold || errors !== 0 || !p95 || failures || p95 > 3000)
  process.exitCode = 1;

if (metrics.catalog_loads) {
  console.log(
    '\nArtikelliste ·',
    metrics.catalog_loads.count,
    'vollständige Antworten,',
    metrics.catalog_updates?.count ?? 0,
    'kompakte Verkaufsstände.',
    Math.round(metrics.data_received.count / 1e6),
    'MB insgesamt im Basartag.'
  );
}

const rows = read('server.log').split('\n');
const cpu = rows
  .filter((line) => line.startsWith('cpu '))
  .map((line) => line.trim().split(/\s+/).slice(1, 9).map(Number));
const utilization = [];
for (let i = 1; i < cpu.length; i++) {
  const delta = cpu[i].map((n, j) => n - cpu[i - 1][j]);
  const sum = delta.reduce((a, b) => a + b, 0);
  if (sum) utilization.push(100 * (1 - (delta[3] + delta[4]) / sum));
}
if (utilization.length) {
  const memory = rows
    .filter((line) => line.startsWith('MemAvailable'))
    .map((line) => Number(line.split(/\s+/)[1]) / 1024);
  console.log(
    '\nServer-CPU im Mittel',
    (utilization.reduce((a, b) => a + b, 0) / utilization.length).toFixed(1) + ' %, maximal',
    Math.max(...utilization).toFixed(1) + ' %. Mindestens',
    Math.floor(Math.min(...memory)),
    'MiB verfügbar.'
  );
  console.log('\nServer-CPU je Messintervall (0–100 %)\n');
  for (let i = 0; i < utilization.length; i += 100) {
    console.log(
      '    ' +
        utilization
          .slice(i, i + 100)
          .map((n) => '▁▂▃▄▅▆▇█'[Math.min(7, Math.floor(n / 12.5))])
          .join('')
    );
  }
}
if (existsSync(process.argv[2] + '/generator.log')) {
  const stats = read('generator.log')
    .split('\n')
    .map((line) => line.split(/\s+/).filter(Boolean).map(Number));
  console.log(
    '\nk6 erreichte',
    Math.ceil(Math.max(...stats.map((row) => row[2])) / 1024),
    'MiB RAM und',
    stats.at(-1)[1],
    '% CPU im Prozessmittel (100 % je Kern).'
  );
}
if (existsSync(process.argv[2] + '/firstvisit.json')) {
  const first = JSON.parse(read('firstvisit.json')).metrics;
  console.log(
    '\nErstaufrufe',
    first.iterations.count,
    'mit p95',
    Math.round(first.iteration_duration['p(95)']),
    'ms und',
    first.dropped_iterations?.count ?? 0,
    'ausgefallenen Starts.'
  );
}

if (metrics.scan_total && metrics.sale_total) {
  console.log('\n| p95 (ms) | Scan | Verkauf |\n|---|---:|---:|');
  for (const phase of ['total', 'pool', 'permit', 'sql', 'backoff', 'outside']) {
    const p = (name) => metrics[name + '_' + phase]?.['p(95)']?.toFixed(2) ?? '–';
    console.log('|', phase, '|', p('scan'), '|', p('sale'), '|');
  }
  console.log('\nWiederholungen beim Verkauf', metrics.sale_retries?.count ?? 0);
  const builds = metrics.catalog_builds?.count ?? 0;
  console.log(
    'Katalogberechnungen',
    builds,
    'pro gebuchtem Artikel',
    sold ? (builds / sold).toFixed(3) : '–',
    'gzip-Antworten',
    metrics.catalog_compressions?.count ?? '–'
  );
  for (const phase of ['sql', 'fingerprint', 'json', 'gzip']) {
    console.log(
      'Katalog',
      phase,
      'p95',
      metrics['catalog_' + phase]?.['p(95)']?.toFixed(2) ?? '–',
      'ms'
    );
  }
}
if (existsSync(process.argv[2] + '/backend.cpu')) {
  const [start, end] = read('backend.cpu').split(/\s+/).map(Number);
  if (end >= start) console.log('\nBackend-CPU', ((end - start) / 1e6).toFixed(2), 's');
}
if (existsSync(process.argv[2] + '/local.log')) {
  const probe = read('local.log')
    .split('\n')
    .filter((line) => line.startsWith('200 '))
    .map((line) => Number(line.split(' ')[1]) * 1000)
    .sort((a, b) => a - b);
  if (probe.length)
    console.log(
      'Lokale Sonde events.get',
      probe.length,
      'Aufrufe, p95',
      probe[Math.ceil(0.95 * probe.length) - 1].toFixed(1),
      'ms'
    );
}
