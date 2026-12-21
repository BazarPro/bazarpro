import { existsSync, readFileSync } from 'node:fs';
const read = (file) => readFileSync(process.argv[2] + '/' + file, 'utf8').trim();
const hardware = existsSync(process.argv[2] + '/hardware');
const grid = Boolean(process.env.GRID_STAGE || existsSync(process.argv[2] + '/visitors-1.json'));
const { metrics } = JSON.parse(read('k6.json'));
const { samples, failures } = JSON.parse(read('browser.json'));
const [before, initial] = read('before').split('|').map(Number);
const [after, total, errors] = read('after').split('|').map(Number);
const sold = metrics.sold_items?.count ?? 0;
const p95 = samples.sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1];
console.log(hardware ? '# Hardwarevergleich auf dem Runner\n' : '# Basartag auf dem Demo-Server\n');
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
  if (grid && !metrics[name]) continue;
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

if (hardware) {
  const values = read('hardware').split(/\s+/).map(Number);
  const [start, cpu, proxy, , , end, cpuEnd, proxyEnd, peak, kills] = values;
  if (
    values.length !== 10 ||
    values.some((v) => !Number.isFinite(v)) ||
    end <= start ||
    cpuEnd <= cpu ||
    proxyEnd <= proxy ||
    !peak ||
    kills
  )
    throw Error('Ungültige Hardwaremessung oder OOM-Kill');
  const duration = (end - start) / 1e9;
  const stackSeconds = (cpuEnd - cpu) / 1e6;
  const proxySeconds = (proxyEnd - proxy) / 1e6;
  console.log(
    '\nStack-CPU',
    stackSeconds.toFixed(2),
    's, davon Traefik',
    proxySeconds.toFixed(2),
    's.'
  );
  console.log(
    'Im Mittel',
    (stackSeconds / duration).toFixed(2),
    'Kerne. Speichermaximum seit Stackstart',
    Math.ceil(peak / 1024 ** 2),
    'MiB.'
  );
}
const rows = read('server.log').split('\n');
function cpuIntervals(rows) {
  const cpu = rows
    .filter((line) => line.startsWith('cpu '))
    .map((line) => line.trim().split(/\s+/).slice(1, 9).map(Number));
  const utilization = [];
  for (let i = 1; i < cpu.length; i++) {
    const delta = cpu[i].map((n, j) => n - cpu[i - 1][j]);
    const sum = delta.reduce((a, b) => a + b, 0);
    if (sum) utilization.push(100 * (1 - (delta[3] + delta[4]) / sum));
  }
  return utilization;
}
if (hardware && existsSync(process.argv[2] + '/relay.log')) {
  const relay = cpuIntervals(read('relay.log').split('\n'));
  if (relay.length)
    console.log(
      'CPU des Demo-Hosts mit SSH-Weiterleitung im Mittel',
      (relay.reduce((a, b) => a + b, 0) / relay.length).toFixed(1) + ' %, maximal',
      Math.max(...relay).toFixed(1) + ' %.'
    );
}
const utilization = cpuIntervals(rows);
if (utilization.length) {
  const memory = rows
    .filter((line) => line.startsWith('MemAvailable'))
    .map((line) => Number(line.split(/\s+/)[1]) / 1024);
  console.log(
    hardware ? '\nGesamter Runner, CPU im Mittel' : '\nServer-CPU im Mittel',
    (utilization.reduce((a, b) => a + b, 0) / utilization.length).toFixed(1) + ' %, maximal',
    Math.max(...utilization).toFixed(1) + ' %. Mindestens',
    Math.floor(Math.min(...memory)),
    'MiB verfügbar.'
  );
  console.log('\nHost-CPU je Messintervall (0–100 %)\n');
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
}
if (!grid && metrics.catalog_builds) {
  const builds = metrics.catalog_builds.count;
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
  const calls = read('local.log').split('\n').filter(Boolean);
  const probe = calls
    .filter((line) => line.startsWith('200 '))
    .map((line) => Number(line.split(' ')[1]) * 1000)
    .sort((a, b) => a - b);
  if (calls.length > probe.length)
    console.log('Fehlgeschlagene lokale Sonden', calls.length - probe.length);
  if (probe.length)
    console.log(
      'Lokale Sonde events.get',
      probe.length,
      'Aufrufe, p95',
      probe[Math.ceil(0.95 * probe.length) - 1].toFixed(1),
      'ms'
    );
}

if (grid) {
  const invalid = !sold || after - before !== sold || errors || !p95 || failures;
  const slow = p95 > 3000 || metrics.scan?.['p(95)'] >= 300 || metrics.sale?.['p(95)'] >= 500;
  process.exitCode = invalid ? 1 : slow ? 99 : 0;
  for (const group of ['firstvisit-50', 'firstvisit-100', 'visitors']) {
    if (
      group !== 'visitors' &&
      !process.env.GRID_STAGE?.endsWith('-75-1000') &&
      !existsSync(process.argv[2] + '/' + group + '-1.json')
    )
      continue;
    const visit = group === 'visitors';
    console.log('\n### ' + group + '\n');
    console.log(
      '| Rechner | ' +
        (visit ? 'Seite p95 | Nachladen p95 | Updates' : 'Erstaufruf p95 | Ausfälle | Aufrufe') +
        ' | HTTP-Fehler | k6 CPU | RAM (MiB) | WS-Fehler |\n|---|---:|---:|---:|---:|---:|---:|---:|'
    );
    for (const i of [1, 2, 3]) {
      const [user, system, elapsed, rss] = read(group + '-' + i + '.time')
        .split('\n')
        .at(-1)
        .split(/\s+/)
        .map(Number);
      if (!(elapsed > 0 && rss > 0)) throw Error('Fehlende Prozessmessung');
      const m = JSON.parse(read(group + '-' + i + '.json')).metrics;
      const ms = (k) => Math.round(m[k]?.['p(95)'] ?? 0);
      const failure = m.http_req_failed?.value;
      const dropped = m.dropped_iterations?.count ?? 0;
      const count = visit ? m.updates_received?.count : m.iterations?.count;
      if (!count || !Number.isFinite(failure) || failure >= 0.02)
        throw Error('Unvollständige Messung ' + group + '-' + i);
      // Older visitor summaries include a checks metric with no samples.
      const emptyChecks = visit && m.checks?.passes === 0 && m.checks?.fails === 0;
      if (
        !invalid &&
        (dropped ||
          failure >= 0.001 ||
          (!emptyChecks && m.checks?.value <= 0.999) ||
          m.ws_errors?.count)
      )
        process.exitCode = 99;
      console.log(
        '|',
        i,
        '|',
        visit ? ms('page_load') : ms('iteration_duration'),
        '|',
        visit ? ms('update_refetch') : dropped,
        '|',
        count,
        '|',
        (100 * failure).toFixed(3) + ' % |',
        Math.round((100 * (user + system)) / elapsed) + ' % |',
        Math.ceil(rss / 1024),
        '|',
        visit ? (m.ws_errors?.count ?? 0) : '–',
        '|'
      );
    }
  }
}
