import { Counter, Trend } from 'k6/metrics';

// Only the isolated backend exports Server-Timing. Keep numeric aggregates,
// never request bodies, account identifiers or session cookies.
function phases(prefix, names) {
  return Object.fromEntries(names.map((name) => [name, new Trend(prefix + '_' + name, true)]));
}
const checkout = ['total', 'pool', 'permit', 'sql', 'backoff', 'outside'];
const scan = phases('scan', checkout);
const sale = phases('sale', checkout);
const catalog = phases('catalog', ['sql', 'fingerprint', 'json', 'gzip']);
const builds = new Counter('catalog_builds');
const compressions = new Counter('catalog_compressions');
const retries = new Counter('sale_retries');

export function timing(name, response) {
  const header = response.headers['Server-Timing'];
  if (!header) return;
  const values = Object.fromEntries(
    header.split(',').map((part) => {
      const [key, value] = part.trim().split(/;(?:dur|desc)=/);
      return [key, Number(value)];
    })
  );
  if (name === 'eventProducts.getProductsForEvent') {
    if (values.fingerprint) {
      builds.add(1);
      catalog.fingerprint.add(values.fingerprint);
      catalog.sql.add(values.sql);
    }
    if (values.gzip) {
      compressions.add(1);
      catalog.gzip.add(values.gzip);
    }
    if (values.json) catalog.json.add(values.json);
    return;
  }
  const metrics = name === 'purchases.sellProducts' ? sale : scan;
  if (metrics === sale) retries.add(values.retries);
  values.outside = Math.max(0, response.timings.duration - values.total);
  for (const phase of checkout) metrics[phase].add(values[phase]);
}
