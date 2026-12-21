import { timing } from './timing.js';
// Bazaar day: cash desks sell items while visitors keep the event page open with live
// updates, the way the app's API client does it (queries over HTTP, the WebSocket only
// names changed topics, then the affected queries are refetched).
//   CASHIERS (20), VISITORS (200), DURATION (60s), STAY (30, seconds per visit),
//   CASH_THINK (1, seconds between scans), SIGNED_IN (0, share of visits with an account
//   from prepare.mjs; their latencies are reported separately as *_signed_in)
import http from 'k6/http';
import ws from 'k6/ws';
import { sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import exec from 'k6/execution';
import { BASE, DATA, query, mutation, EVENT_PAGE } from './lib.js';

const CASHIERS = Math.min(Number(__ENV.CASHIERS || 20), DATA.cashiers.length);
const VISITORS = Number(__ENV.VISITORS || 200);
const DURATION = __ENV.DURATION || '60s';
const STAY = Number(__ENV.STAY || 30);
const CASH_THINK = Number(__ENV.CASH_THINK || 1);
const SIGNED_IN = Number(__ENV.SIGNED_IN || 0);
if (SIGNED_IN > 0 && !DATA.visitors?.length) {
  throw new Error('SIGNED_IN braucht Besucher-Accounts: prepare.mjs erneut ausführen.');
}

const pageLoad = new Trend('page_load', true);
const pageLoadSignedIn = new Trend('page_load_signed_in', true);
const sale = new Trend('sale', true);
const refetch = new Trend('update_refetch', true);
const refetchSignedIn = new Trend('update_refetch_signed_in', true);
const catalogUpdates = new Counter('catalog_updates');
const catalogLoads = new Counter('catalog_loads');
const updates = new Counter('updates_received');
const wsErrors = new Counter('ws_errors');

const demo = __ENV.DEMO_RUN === '1';
const visitorsOnly = __ENV.GRID_ROLE === 'visitor';
const checkoutOnly = __ENV.GRID_ROLE === 'checkout';
const soldItems = new Counter('sold_items');
const scan = new Trend('scan', true);
const seconds = demo ? parseInt(DURATION, 10) + 20 : 0;
export const options = {
  ...(demo && {
    thresholds: {
      http_req_failed: [
        { threshold: 'rate<0.02', abortOnFail: true, delayAbortEval: '15s' },
        'rate<0.001',
      ],
      ...(!visitorsOnly && {
        checks: ['rate>0.999'],
        sold_items: ['count>0'],
        sale: ['p(95)<500'],
        scan: ['p(95)<300'],
      }),
      ...(!checkoutOnly && { ws_errors: ['count==0'], updates_received: ['count>0'] }),
    },
  }),
  scenarios: {
    ...(demo &&
      !visitorsOnly && {
        sellers: {
          executor: 'constant-vus',
          exec: 'seller',
          vus: Number(__ENV.SELLERS),
          duration: seconds + 's',
        },
        organizer: { executor: 'constant-vus', exec: 'organizer', vus: 1, duration: seconds + 's' },
      }),
    ...(CASHIERS > 0 && {
      cashiers: {
        executor: 'constant-vus',
        exec: 'cashier',
        vus: CASHIERS,
        // A final cart may still be waiting for two scans and one sale
        // (up to 60s each). Let it record the response before the audit.
        ...(demo && { gracefulStop: '210s' }),
        duration: demo ? seconds + 's' : DURATION,
      },
    }),
    ...(VISITORS > 0 && {
      visitors: {
        executor: 'ramping-vus',
        exec: 'visitor',
        startVUs: 0,
        stages: [
          { duration: '20s', target: VISITORS },
          { duration: DURATION, target: VISITORS },
          { duration: '5s', target: 0 },
        ],
        gracefulRampDown: `${STAY + 10}s`,
      },
    }),
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function seller() {
  const params = { headers: { Cookie: DATA.sellers[exec.vu.idInTest % DATA.sellers.length] } };
  query('purchases.getMySales', {}, params);
  query('eventProducts.getMyEventProductStatuses', { eventId: DATA.event }, params);
  sleep(5 + Math.random() * 10);
}

export function organizer() {
  query(
    'eventProducts.getProductsForEventManagement',
    { eventId: DATA.event },
    { headers: { Cookie: DATA.organizer } }
  );
  sleep(8 + Math.random() * 5);
}

function cart() {
  const index = exec.scenario.iterationInTest;
  const params = { headers: { Cookie: DATA.cashiers[exec.vu.idInTest % CASHIERS] } };
  const items = [];
  for (let i = index * 2; i < Math.min(index * 2 + 2, DATA.products.length); i++) {
    const product = DATA.products[i];
    const start = Date.now();
    const found = query(
      'purchases.getCheckoutItem',
      { eventId: DATA.event, productId: product.productId },
      params
    );
    scan.add(Date.now() - start);
    if (found?.value?.status === 'available')
      items.push({ eventProductId: product.eventProductId });
    sleep(0.5 + Math.random());
  }
  if (items.length) {
    const start = Date.now();
    const result = mutation('purchases.sellProducts', { items }, params);
    sale.add(Date.now() - start);
    if (result?.value?.purchaseIds) soldItems.add(result.value.purchaseIds.length);
  }
  sleep(Math.max(4, (seconds * CASHIERS * 2) / DATA.products.length) + Math.random() * 3);
}

export function cashier() {
  if (demo) return cart();
  // Scan, sell, and undo the sale so the item can be sold again. Each desk sells its own
  // items, like at a real bazaar.
  const desk = (exec.vu.idInTest - 1) % CASHIERS;
  const perDesk = Math.max(1, Math.floor(DATA.products.length / CASHIERS));
  const item =
    DATA.products[
      (desk + CASHIERS * (exec.vu.iterationInScenario % perDesk)) % DATA.products.length
    ];
  const params = { headers: { Cookie: DATA.cashiers[desk] } };
  const start = Date.now();
  const found = query(
    'purchases.getCheckoutItem',
    { eventId: DATA.event, productId: item.productId },
    params
  );
  if (found && found.value && found.value.status === 'available') {
    // k6 numbers VUs across scenarios, so two desks may share an item now and then
    const sold = mutation(
      'purchases.sellProduct',
      { eventProductId: item.eventProductId },
      { ...params, expected: ['product.notForSale'] }
    );
    sale.add(Date.now() - start);
    sleep(CASH_THINK);
    if (sold && sold.value) {
      mutation('purchases.undoSale', { eventProductId: item.eventProductId }, params);
    }
  }
  sleep(CASH_THINK);
}

export function visitor() {
  // Several tabs may share an account, like a buyer with the app on two devices
  const cookie =
    Math.random() < SIGNED_IN
      ? DATA.visitors[Math.floor(Math.random() * DATA.visitors.length)]
      : undefined;
  const auth = cookie ? { Cookie: cookie } : {};
  const start = Date.now();
  const entries = EVENT_PAGE.map(([name, args]) => ({
    name,
    args,
    topics: [],
    due: 0,
    lastLoad: Date.now(),
  }));
  const load = (entry) => {
    const res = http.post(`${BASE}/query/${entry.name}`, JSON.stringify(entry.args), {
      headers: {
        'content-type': 'application/json',
        'accept-encoding': 'gzip',
        ...auth,
        ...(entry.catalogVersion && { 'X-Catalog-Version': entry.catalogVersion }),
      },
      tags: { fn: entry.name, signedIn: String(!!cookie) },
    });
    try {
      entry.topics = res.json('topics') || [];
      if (entry.name === 'eventProducts.getProductsForEvent') {
        timing(entry.name, res);
        entry.catalogVersion = res.json('catalogVersion');
        if (res.json('soldIndices') !== undefined) catalogUpdates.add(1);
        else catalogLoads.add(1);
      }
    } catch (_) {
      wsErrors.add(1);
    }
  };
  for (const entry of entries) load(entry);
  (cookie ? pageLoadSignedIn : pageLoad).add(Date.now() - start);

  const res = ws.connect(BASE.replace(/^http/, 'ws') + '/ws', { headers: auth }, (socket) => {
    socket.on('open', () => {
      const topics = [...new Set(entries.flatMap((e) => e.topics))];
      socket.send(JSON.stringify({ type: 'subscribe', topics }));
    });
    // Like the client: a changed query loads after up to 300 ms, at most once a second
    socket.on('message', (data) => {
      const message = JSON.parse(data);
      const changed = message.type === 'resync' ? null : new Set(message.topics);
      const now = Date.now();
      for (const entry of entries) {
        if (entry.due || (changed && !entry.topics.some((t) => changed.has(t)))) continue;
        entry.due = Math.max(now + Math.random() * 300, entry.lastLoad + 1000);
      }
    });
    socket.setInterval(() => {
      const now = Date.now();
      const todo = entries.filter((entry) => entry.due && entry.due <= now);
      if (todo.length === 0) return;
      for (const entry of todo) {
        entry.due = 0;
        entry.lastLoad = now;
        load(entry);
      }
      updates.add(1);
      (cookie ? refetchSignedIn : refetch).add(Date.now() - now);
    }, 20);
    socket.on('error', () => wsErrors.add(1));
    socket.setTimeout(() => socket.close(), STAY * 1000);
  });
  if (!res || res.status !== 101) wsErrors.add(1);
}
