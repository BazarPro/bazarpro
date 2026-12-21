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
