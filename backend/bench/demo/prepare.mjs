import { writeFileSync } from 'node:fs';
const { EVENT: event, SELLER_EMAILS, CASHIERS, VISITOR_ACCOUNTS } = process.env;
async function post(path, body) {
  const res = await fetch('https://127.0.0.1:18443/api/' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
  });
  if (!res.ok) throw new Error(path + ' HTTP ' + res.status);
  return res;
}
async function login(email) {
  const res = await post('auth/password', { flow: 'signIn', email, password: '123456' });
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith('bazarpro_session='));
  if (!cookie) throw new Error('Missing test session');
  return cookie.split(';')[0];
}
const accounts = [];
const size = Number(CASHIERS) + 1 + Number(VISITOR_ACCOUNTS);
for (let start = 1; start <= size; start += 5) {
  const batch = Array.from({ length: Math.min(5, size - start + 1) }, (_, i) =>
    login('bench' + (start + i) + '@bench.local')
  );
  accounts.push(...(await Promise.all(batch)));
}
const sellers = [];
for (const email of SELLER_EMAILS.split(',')) sellers.push(await login(email));
const cashiers = accounts.splice(0, Number(CASHIERS));
const organizer = accounts.shift();
const res = await post('query/eventProducts.getProductsForEvent', { eventId: event });
const { value } = await res.json();
if (value.length !== Number(process.env.ITEMS))
  throw new Error('Unexpected product count ' + value.length);
const products = value
  .filter((p) => p.status === 'available')
  .map((p) => ({ eventProductId: p.eventProductId, productId: p._id }));
console.log(products.length, 'available,', sellers.length, 'seller accounts');
writeFileSync(
  '.data.json',
  JSON.stringify({ event, products, cashiers, organizer, visitors: accounts, sellers }),
  { mode: 0o600, flag: 'wx' }
);
