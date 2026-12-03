// Tests for the app's money math. They load the real script, app.js (no copy
// of the logic), with a tiny stand-in for the browser. Run: node --test tests/money.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function loadApp() {
  let js = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  js = js.replace(/\nload\(\);\s*$/, '\n'); // don't boot the UI
  js += `\nglobalThis.app={use(d){S=normalize(JSON.parse(JSON.stringify(d)));selIdx=curIdx();return S;},get S(){return S},window,view(v){selIdx=v;},
    curIdx,mi,ymKey,normalize,incomeFor,paycheckFor,paydaysIn,cardCashPay,cardPaymentTotal,balanceFor,payoffPlan,
    calItems,paycheckPeriods,cardAvailable,evalItem,amountAt,cashOut,runningBalance,dayNum,todayNum,isoDayNum,todayISO};`;
  const el = () => ({ classList: { toggle() {}, add() {}, remove() {} }, style: {}, dataset: {}, value: '', firstChild: {}, addEventListener() {} });
  const ctx = {
    console, setTimeout, clearTimeout, Promise, Date, Math, JSON, Number, String, Object, Array, Set,
    window: { addEventListener() {}, innerWidth: 1200 }, navigator: {}, location: { protocol: 'file:' },
    localStorage: { getItem: () => null, setItem() {} },
    document: { getElementById: el, querySelectorAll: () => [], addEventListener() {}, createElement: el, activeElement: null, body: { appendChild() {} } },
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(js, ctx);
  return ctx.app;
}

const base = (extra = {}) => ({
  paycheck: 2000, payAnchor: '2026-09-04', payEvery: 14,
  affirm: [], payin4: [], ccplans: [], oneoff: [], card: [], recurring: [], ccBalances: [], chargeCardId: '',
  ...extra,
});

test('a paid-off card stops taking cash', () => {
  const a = loadApp(); const cur = a.curIdx();
  a.use(base({ ccBalances: [{ id: 'c', name: 'C', apr: 20, payment: 300, balanceMonths: { [a.ymKey(cur)]: 500 } }] }));
  const c = a.S.ccBalances[0];
  assert.equal(a.cardCashPay(c, cur), 300);
  assert.ok(a.cardCashPay(c, cur + 1) > 200 && a.cardCashPay(c, cur + 1) < 300); // only what's left
  assert.equal(a.cardCashPay(c, cur + 3), 0);
  assert.equal(a.cardPaymentTotal(cur + 6), 0);
});

test('a payment typed for a specific month is taken as given', () => {
  const a = loadApp(); const cur = a.curIdx();
  a.use(base({ ccBalances: [{ id: 'c', name: 'C', apr: 0, payment: 0, payMonths: { [a.ymKey(cur + 1)]: 999 }, balanceMonths: { [a.ymKey(cur)]: 500 } }] }));
  assert.equal(a.cardCashPay(a.S.ccBalances[0], cur + 1), 999);
});

test('0% APR payoff gives a real month, not NaN', () => {
  const a = loadApp(); const cur = a.curIdx();
  a.use(base({ ccBalances: [{ id: 'z', name: 'Z', apr: 0, payment: 100, balanceMonths: { [a.ymKey(cur)]: 1000 } }] }));
  const po = a.payoffPlan(a.S.ccBalances[0], cur, 0);
  assert.equal(po.state, 'ok');
  assert.equal(po.n, 10);
  assert.equal(po.paid, 0);
});

test('payoff plan follows month-by-month payments', () => {
  const a = loadApp(); const cur = a.curIdx();
  a.use(base({ ccBalances: [{ id: 'c', name: 'C', apr: 24, payment: 0, payMonths: { [a.ymKey(cur)]: 600, [a.ymKey(cur + 1)]: 600 }, balanceMonths: { [a.ymKey(cur)]: 1000 } }] }));
  const po = a.payoffPlan(a.S.ccBalances[0], cur, 0);
  assert.equal(po.state, 'ok');
  assert.equal(po.v, cur + 1);
});

test('a due day past the end of a short month lands on its last day', () => {
  const a = loadApp(); const feb = a.mi(2027, 1);
  a.use(base({ recurring: [{ id: 'r', name: 'R', amount: 100, day: 31 }] }));
  assert.equal(JSON.stringify(a.calItems(feb).map(i => i.day)), '[28]');
});

test('rent paid ahead lands on the last payday of the month before', () => {
  const a = loadApp();
  a.use(base({ recurring: [{ id: 'rent', name: 'Rent', amount: 3000, day: 1 }] }));
  assert.equal(a.S.recurring[0].paidEarly, true); // "Rent" defaults to paid ahead
  const nov = a.calItems(a.mi(2026, 10)).find(i => i.id === 'rent');
  assert.equal(nov.day, 27); assert.match(nov.name, /Dec 1/);
  // Oct 1 2027 is itself a payday; Oct rent still comes from Sep 17
  const sep = a.calItems(a.mi(2027, 8)).find(i => i.id === 'rent');
  assert.equal(sep.day, 17); assert.match(sep.name, /Oct 1/);
});

test('entered take-home carries forward per paycheck', () => {
  const a = loadApp();
  a.use(base({ paycheck: 3000, incomeMonths: { '2027-04': 12000 } }));
  assert.equal(a.paydaysIn(a.mi(2027, 4)).length, 2);
  assert.equal(a.incomeFor(a.mi(2027, 4)), 8000); // May: 2 paydays x (12000 / 3 in April)
  assert.equal(a.paycheckFor(a.mi(2027, 3)), 4000);
});

test('paycheck coverage uses entered take-home', () => {
  const a = loadApp();
  a.use(base({ paycheck: 3000, incomeMonths: { '2026-11': 9000 } }));
  const p = a.paycheckPeriods(a.mi(2026, 10));
  assert.equal(p.length, 2);
  assert.equal(p[0].left, 4500); // 9000 entered for 2 paydays, not the 3000 paycheck
});

test('skipping a month removes only that month', () => {
  const a = loadApp();
  a.use(base({ recurring: [{ id: 'l', name: 'Loan', amount: 200, day: 5, monthAdj: { '2026-11': { skip: true } } }] }));
  const it = a.S.recurring[0];
  assert.equal(a.evalItem(it, 'recurring', a.mi(2026, 10)).amt, 0);
  assert.equal(a.evalItem(it, 'recurring', a.mi(2026, 11)).amt, 200);
});

test('turning an installment or card charge off for one month leaves other months alone', () => {
  const a = loadApp();
  const adj = { monthAdj: { '2026-12': { skip: true } } };
  a.use(base({
    affirm: [{ id: 'i', name: 'Loan', amount: 50, date: '2026-10-05', left: 6, ...adj }],
    card: [{ id: 'c', name: 'Sub', amount: 10, date: '2026-10-05', left: '', kind: 'recur', ...adj, end: '2027-02' }],
  }));
  for (const [sect, amt] of [['affirm', 50], ['card', 10]]) {
    const it = a.S[sect][0];
    assert.equal(a.evalItem(it, sect, a.mi(2026, 10)).amt, amt);
    assert.equal(a.evalItem(it, sect, a.mi(2026, 11)).amt, 0);
    assert.equal(a.evalItem(it, sect, a.mi(2027, 0)).amt, amt);
  }
  assert.equal(a.evalItem(a.S.card[0], 'card', a.mi(2027, 2)).amt, 0); // removed from March on
});

test('an amount change from a month on leaves earlier months alone, and an end month stops it', () => {
  const a = loadApp();
  a.use(base({ recurring: [{ id: 'x', name: 'Lease', amount: 700, day: 22, amountFrom: { '2027-01': 750 }, end: '2027-06' }] }));
  const it = a.S.recurring[0];
  assert.equal(a.evalItem(it, 'recurring', a.mi(2026, 11)).amt, 700);
  assert.equal(a.evalItem(it, 'recurring', a.mi(2027, 0)).amt, 750);
  assert.equal(a.evalItem(it, 'recurring', a.mi(2027, 6)).amt, 0);
});

test('logged everyday spending: estimate is the floor this month, actual once it is over', () => {
  const a = loadApp(); const cur = a.curIdx();
  a.use(base({ recurring: [{ id: 'g', name: 'Groceries', amount: 400, day: null, variable: true, spent: { [a.ymKey(cur)]: 85, [a.ymKey(cur - 1)]: 310 } }] }));
  const it = a.S.recurring[0];
  assert.equal(a.evalItem(it, 'recurring', cur).amt, 400);
  assert.equal(a.evalItem(it, 'recurring', cur - 1).amt, 310);
});

test('calendar shows card payments, not card charges', () => {
  const a = loadApp(); const cur = a.curIdx();
  a.use(base({
    card: [{ id: 'k', name: 'Streaming', amount: 16, date: '2026-01-08', left: '', kind: 'recur' }],
    ccBalances: [{ id: 'c', name: 'Visa', apr: 20, payment: 100, dueDay: 12, balanceMonths: { [a.ymKey(cur)]: 1000 } }],
  }));
  const names = a.calItems(cur).map(i => i.name);
  assert.equal(JSON.stringify(names), '["Visa payment"]');
});

test('a card due day moved for one month moves only that month', () => {
  // made-up card: normally due on the 30th, moved to the 20th for one forecast month
  const a = loadApp(); const cur = a.curIdx(); const moved = cur + 2;
  a.use(base({ ccBalances: [{ id: 'c', name: 'Visa', apr: 0, payment: 100, dueDay: 30,
    dueMonths: { [a.ymKey(moved)]: 20 }, balanceMonths: { [a.ymKey(cur)]: 5000 } }] }));
  const day = vi => a.calItems(vi).find(i => i.sect === 'cardpay').day;
  // the normal day, or the month's last day if the month is shorter than 30 days
  const normal = vi => { const [y, m] = a.ymKey(vi).split('-').map(Number); return Math.min(30, new Date(Date.UTC(y, m, 0)).getUTCDate()); };
  assert.equal(day(moved), 20);
  for (const vi of [cur, cur + 1, cur + 3, cur + 4]) assert.equal(day(vi), normal(vi), `month ${a.ymKey(vi)} keeps the normal due day`);
});

test('typing a due day while viewing a month changes only that month', () => {
  // made-up cards; the user types one key at a time, as the input event fires
  const a = loadApp(); const cur = a.curIdx(), jan = cur + 1;
  a.use(base({ ccBalances: [
    { id: 'c', name: 'Visa', apr: 0, payment: 100, dueDay: 30, balanceMonths: { [a.ymKey(cur)]: 5000 } },
    { id: 'n', name: 'New', apr: 0, payment: 100, balanceMonths: { [a.ymKey(cur)]: 5000 } }] }));
  const day = (vi, id) => a.calItems(vi).find(i => i.id === id).day;
  const typeIn = (id, text) => { a.window.ccbDueInput(id, ''); for (let i = 1; i <= text.length; i++) a.window.ccbDueInput(id, text.slice(0, i)); };
  a.view(jan);
  typeIn('c', '20');
  assert.equal(day(jan, 'c'), 20);
  assert.equal(a.S.ccBalances[0].dueDay, 30, 'normal day unchanged');
  for (const vi of [cur, cur + 2, cur + 3]) assert.ok(day(vi, 'c') >= 28, `${a.ymKey(vi)} keeps the normal day`);
  // a card with no due day yet takes the first day typed for every month, all digits of it
  typeIn('n', '12');
  assert.equal(a.S.ccBalances[1].dueDay, 12);
  assert.equal(JSON.stringify(a.S.ccBalances[1].dueMonths), '{}');
  // typing the normal day again, or clearing the box, goes back to normal
  typeIn('c', '30');
  assert.equal(JSON.stringify(a.S.ccBalances[0].dueMonths), '{}');
  typeIn('c', '20'); a.window.ccbDueInput('c', '');
  assert.equal(day(jan, 'c'), 30);
  // "use every month" makes the moved day the normal one
  typeIn('c', '18'); a.window.ccbDueAll('c');
  assert.equal(a.S.ccBalances[0].dueDay, 18);
  assert.equal(day(cur + 3, 'c'), 18);
});

test("what a month's paychecks leave to pay a card", () => {
  // Made-up numbers. Paydays every 14 days from 2026-09-04 put January 2027's checks on the
  // 8th and 22nd: the Jan 8 check covers Jan 8-21, the Jan 22 check covers Jan 22 - Feb 4.
  const a = loadApp(); const jan = a.mi(2027, 0);
  a.use(base({
    recurring: [
      { id: 'rent', name: 'Rent', amount: 1500, day: 1, paidEarly: true },   // Feb 1 rent, from the Jan 22 check
      { id: 'ph', name: 'Phone', amount: 100, day: 15 },                     // Jan 15, Jan 8 check
      { id: 'gr', name: 'Groceries', amount: 400, day: null, variable: true } // no date: $200 per check
    ],
    ccBalances: [
      { id: 'A', name: 'Apple', apr: 0, payment: 0, dueDay: 20, payMonths: { '2027-01': 1000 } }, // its own payment
      { id: 'B', name: 'Other', apr: 0, payment: 0, dueDay: 28, payMonths: { '2027-01': 100 } },  // Jan 28, Jan 22 check
    ],
  }));
  const card = id => a.S.ccBalances.find(c => c.id === id);
  const av = a.cardAvailable(card('A'), jan);
  assert.equal(JSON.stringify(av.checks.map(x => x.day)), "[8,22]");
  assert.equal(av.checks[0].amt, 2000 - 100 - 200);        // 1700
  assert.equal(av.checks[1].amt, 2000 - 1500 - 100 - 200); // 200
  assert.equal(av.total, 1900);
  // the card's own planned payment doesn't change what's available for it
  card('A').payMonths['2027-01'] = 5000;
  assert.equal(a.cardAvailable(card('A'), jan).total, 1900);
  // the other card's payment, and spending with no date, both come out of it
  card('B').payMonths['2027-01'] = 150;
  assert.equal(a.cardAvailable(card('A'), jan).total, 1850);
  a.S.recurring.find(i => i.id === 'gr').amount = 600;
  assert.equal(a.cardAvailable(card('A'), jan).total, 1650);
});

test('running balance: paychecks in, bills out', () => {
  const a = loadApp(); const t = a.todayNum();
  a.use(base({ recurring: [] , checking: { amount: 1000, date: a.todayISO() } }));
  const d = new Date((t + 3) * 86400000);
  a.S.oneoff.push({ id: 'o', name: 'Thing', amount: 250, date: d.toISOString().slice(0, 10), on: true });
  const rb = a.runningBalance(t + 3);
  const paydays = [1, 2, 3].filter(k => { const x = new Date((t + k) * 86400000); return (((Math.round(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()) / 86400000) - Math.round(Date.UTC(2026, 8, 4) / 86400000)) % 14) + 14) % 14 === 0; }).length;
  assert.equal(rb.at(t + 3), 1000 - 250 + paydays * a.paycheckFor(a.curIdx()));
});

test('imported data with unsafe ids or odd values is cleaned up', () => {
  const a = loadApp();
  const s = a.use(base({ recurring: [{ id: "x');alert(1);('", name: 5, amount: 1, day: 1 }], card: [{ id: 'k', name: 'K', amount: 1, date: 20260101 }] }));
  assert.match(s.recurring[0].id, /^[A-Za-z0-9_-]+$/);
  assert.equal(s.recurring[0].name, '5');
  assert.equal(typeof s.card[0].date, 'string');
  assert.equal(a.normalize([1, 2]).recurring.length, 0);
});
