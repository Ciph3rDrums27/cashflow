// Tests for the app's money math. They load the real script, app.js (no copy
// of the logic), with a tiny stand-in for the browser. Run: node --test tests/money.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function loadApp() {
  let js = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  js = js.replace(/\nload\(\);\s*$/, '\n'); // don't boot the UI
  js += `\nglobalThis.app={SEED,demoSeed,sectionSum,use(d){S=normalize(JSON.parse(JSON.stringify(d)));selIdx=curIdx();return S;},get S(){return S},window,view(v){selIdx=v;},
    curIdx,mi,ymKey,normalize,incomeFor,paycheckFor,paydaysIn,cardCashPay,cardPaymentTotal,balanceFor,payoffPlan,
    calItems,paycheckPeriods,lowPoint,remindersICS,paycheckAt,isPayday,isBankHoliday,dupBills,goalPlan,monthEndNum,paydaysBetween,nextPayday,cardSafePay,safeNote,checkEnds,keepFor,rankCards,setStrategy(v){payoffStrategy=v;},evalItem,amountAt,cashOut,runningBalance,dayNum,todayNum,isoDayNum,todayISO};`;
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

// Made-up numbers. Paydays every 14 days from 2026-09-04 put May 2043's checks on the 8th
// and 22nd: the May 8 check covers May 8-21, the May 22 check covers May 22 - Jun 4. A month
// far ahead keeps "checks still to come" true whenever the tests run.
const MAY = '2043-05';
const availSetup = (a, groceries = {}) => a.use(base({
  recurring: [
    { id: 'rent', name: 'Rent', amount: 1500, day: 1, paidEarly: true },   // Jun 1 rent, from the May 22 check
    { id: 'ph', name: 'Phone', amount: 100, day: 15 },                     // May 15, May 8 check
    { id: 'gr', name: 'Groceries', amount: 400, day: null, variable: true, ...groceries }, // no due day
  ],
  ccBalances: [
    { id: 'A', name: 'Apple', apr: 0, payment: 0, dueDay: 20, payMonths: { [MAY]: 1000 } }, // its own payment
    { id: 'B', name: 'Other', apr: 0, payment: 0, dueDay: 28, payMonths: { [MAY]: 100 } },  // May 28, May 22 check
  ],
}));

test("each check shows one number: what's left after every bill and spending", () => {
  const a = loadApp(); const may = a.mi(2043, 4);
  availSetup(a);
  const card = id => a.S.ccBalances.find(c => c.id === id);
  const ends = () => a.checkEnds(may).checks.map(x => x.bal);
  // no checking balance entered, so it starts from $0 at the May 8 check and carries over
  //   May 8:  2000 - phone 100 - Apple 1000 - half the $400 budget = 700
  //   May 22: 700 + 2000 - rent 1500 - other card 100 - 200        = 900
  assert.equal(JSON.stringify(ends()), '[700,900]');
  // the month adds 700 + 200 = 900 after everything; with no balance entered the low point
  // ($700 by May 21) caps it: safe to pay Apple = its $1,000 + 700
  let sp = a.cardSafePay(card('A'), may);
  assert.equal(sp.left, 900); assert.equal(sp.safe, 1700); assert.equal(sp.state, 'ok');
  // the room offered is the smaller of the two: $700, not the $900 the month frees up
  assert.equal(a.safeNote(sp), 'you can add up to $700 more');
  // planning more than fits: a day goes short, and safe to pay doesn't move
  card('A').payMonths[MAY] = 5000;
  sp = a.cardSafePay(card('A'), may);
  assert.equal(sp.state, 'short'); assert.equal(sp.low, -3300); assert.equal(sp.safe, 1700);
  assert.equal(JSON.stringify(ends()), '[-3300,-3100]');
  card('A').payMonths[MAY] = 1000;
  // more spending lowers every check from the one it falls on
  a.S.recurring.find(i => i.id === 'gr').amount = 600;
  assert.equal(JSON.stringify(ends()), '[600,700]'); // 2000-1100-300; 600+2000-1600-300
  assert.equal(a.cardSafePay(card('A'), may).safe, 1600);
});

test('logged purchases count on the day they happened; only the unspent budget is held back', () => {
  const a = loadApp(); const may = a.mi(2043, 4);
  // $150 bought May 10 (May 8 check), $50 bought May 25 (May 22 check), $30 bought Jun 2
  // (still the May 22 check's window, but June's budget), $20 logged in May without detail
  // (counts on May 1, before the first check: April's last check paid it)
  availSetup(a, {
    spent: { [MAY]: 220, '2043-06': 30 },
    logged: { [MAY]: [{ id: 'r1', date: '2043-05-10', name: 'Shop', amount: 150 }, { id: 'r2', date: '2043-05-25', name: 'Shop', amount: 50 }],
              '2043-06': [{ id: 'r3', date: '2043-06-02', name: 'Shop', amount: 30 }] },
  });
  // May's unspent budget: 400 - 220 = 180, held back as 90 + 90
  const ce = a.checkEnds(may);
  assert.equal(JSON.stringify(ce.checks.map(x => x.spend)), '[240,170]'); // 150+90, 50+30+90
  //   May 8:  2000 - 1100 - 240       = 660
  //   May 22: 660 + 2000 - 1600 - 170 = 890
  assert.equal(JSON.stringify(ce.checks.map(x => x.bal)), '[660,890]');
  assert.equal(ce.fromChecking, false);
});

test('with a checking balance, money carried over counts and earlier months are not taken off twice', () => {
  const a = loadApp(); const may = a.mi(2043, 4);
  availSetup(a, {
    spent: { [MAY]: 220, '2043-06': 30 },
    logged: { [MAY]: [{ id: 'r1', date: '2043-05-10', name: 'Shop', amount: 150 }, { id: 'r2', date: '2043-05-25', name: 'Shop', amount: 50 }],
              '2043-06': [{ id: 'r3', date: '2043-06-02', name: 'Shop', amount: 30 }] },
  });
  a.S.checking = { amount: 500, date: '2043-05-01' };
  const ce = a.checkEnds(may);
  assert.equal(ce.fromChecking, true);
  // April is before the balance's month, so its budget is taken as already spent and in the
  // $500 (not taken off again). The $20 dated May 1 is already in that balance too.
  //   before May 8: 500
  //   May 8:  500 + 2000 - 1100 - 240 = 1160  (same as without a balance, plus 500)
  //   May 22: 1160 + 2000 - 1600 - 170 = 1390
  assert.equal(JSON.stringify(ce.checks.map(x => x.carry)), '[500,1160]');
  assert.equal(JSON.stringify(ce.checks.map(x => x.bal)), '[1160,1390]');
});

test('safe to pay never spends the cushion already in checking', () => {
  // made-up: $1,500 in checking on May 1, Apple planned at $2,000 on May 20
  const a = loadApp(); const may = a.mi(2043, 4);
  availSetup(a);
  a.S.checking = { amount: 1500, date: '2043-05-01' };
  const apple = a.S.ccBalances[0];
  apple.payMonths[MAY] = 2000;
  //   May 8:  1500 + 2000 - (100 + 2000) - 200 = 1200
  //   May 22: 1200 + 2000 - (1500 + 100) - 200 = 1400
  assert.equal(JSON.stringify(a.checkEnds(may).checks.map(x => x.bal)), '[1200,1400]');
  // no day goes below $0, yet May's checks only free up 1900 for Apple (2000 - 100):
  // the other 100 comes out of the cushion. The low point ($1,200) is not offered.
  let sp = a.cardSafePay(apple, may);
  assert.equal(sp.state, 'over'); assert.equal(sp.left, -100); assert.equal(sp.safe, 1900);
  assert.equal(a.safeNote(sp), '$100 too much · lower it to $1,900');
  // plan at the safe amount and the cushion is left as it was
  apple.payMonths[MAY] = 1900;
  sp = a.cardSafePay(apple, may);
  assert.equal(sp.state, 'ok'); assert.equal(sp.left, 0); assert.equal(sp.safe, 1900);
  assert.equal(a.safeNote(sp), "that's the most you can pay");
  // every card is offered the same leftover on top of its own plan
  assert.equal(a.cardSafePay(a.S.ccBalances[1], may).safe, 100);
});

test('"pay on payday" puts the payment on the last payday before the due day, if it fits', () => {
  // made-up: Apple due May 30. Without its payment the checks end at
  //   May 8:  2000 - phone 100 - 200 spending              = 1700
  //   May 22: 1700 + 2000 - rent 1500 - other 100 - 200    = 1900
  const a = loadApp(); const may = a.mi(2043, 4);
  availSetup(a);
  const apple = a.S.ccBalances[0];
  apple.dueDay = 30; apple.autoPay = true;
  const pay = () => a.calItems(may).find(i => i.sect === 'cardpay' && i.id === 'A');
  // $1,800 goes on May 22, the last payday before the 30th: 1900 - 1800 stays above $0
  apple.payMonths[MAY] = 1800;
  assert.equal(pay().day, 22);
  assert.equal(pay().dueTag, 'auto · due May 30');
  // the tag travels into Paycheck coverage too
  assert.equal(a.paycheckPeriods(may)[1].items.find(i => i.id === 'A').dueTag, 'auto · due May 30');
  assert.equal(JSON.stringify(a.checkEnds(may).checks.map(x => x.bal)), '[1700,100]');
  // the May 8 check ends at $1,700, but $1,600 of it is needed on May 22: only $100 is free
  const kp = a.keepFor(a.checkEnds(may));
  assert.equal(kp[0].keep, 1600); assert.equal(kp[0].free, 100);
  assert.equal(kp[0].at, 1); // it's the May 22 paycheck that can't cover its own bills
  assert.equal(kp[1].keep, 0);
  // a smaller payment also waits for the later payday, not the first one it would fit on
  apple.payMonths[MAY] = 1000;
  assert.equal(pay().day, 22);
  // $2,500 doesn't fit (1900 - 2500 < 0): it stays on the due day, where the short warning shows
  apple.payMonths[MAY] = 2500;
  assert.equal(pay().day, 30); assert.equal(pay().dueTag, '');
  // due before the second payday: the last payday before it is May 8
  apple.payMonths[MAY] = 1000; apple.dueDay = 20;
  assert.equal(pay().day, 8);
  // a day typed for this month wins, and switching off goes back to the due day
  apple.dueDay = 30; apple.dueMonths[MAY] = 25;
  assert.equal(pay().day, 25);
  delete apple.dueMonths[MAY]; apple.autoPay = false;
  assert.equal(pay().day, 30);
  // other cards stay on their own due day
  assert.equal(a.calItems(may).find(i => i.id === 'B').day, 28);
});

test('"pay on payday" is only ever on or off in saved data', () => {
  const a = loadApp();
  const S = a.use(base({ ccBalances: [{ id: 'x', name: 'X', autoPay: 'yes' }, { id: 'y', name: 'Y', autoPay: true }] }));
  assert.equal(S.ccBalances[0].autoPay, false);
  assert.equal(S.ccBalances[1].autoPay, true);
});

test('a past month holds nothing back from checks whose window is over', () => {
  // made-up: a $300 budget with no due day and nothing logged, two years back
  const a = loadApp(); const past = a.curIdx() - 24;
  a.use(base({ recurring: [{ id: 'gas', name: 'Gas', amount: 300, day: null }],
    ccBalances: [{ id: 'A', name: 'Apple', apr: 0, payment: 0, dueDay: 20 }] }));
  const spend = a.checkEnds(past).checks.map(x => x.spend);
  assert.ok(spend.length >= 2);
  // every window is over, so the unspent budget lands on the last check, not spread out
  spend.forEach((x, j) => assert.equal(x, j === spend.length - 1 ? 300 : 0));
});

test('the card spare money goes to follows the payoff order', () => {
  // made-up cards: the big one has the higher APR, the small one the smaller balance
  const a = loadApp(); const cur = a.curIdx();
  a.use(base({ ccBalances: [
    { id: 'small', name: 'S', apr: 15, payment: 50, balanceMonths: { [a.ymKey(cur)]: 300 } },
    { id: 'big', name: 'B', apr: 25, payment: 500, balanceMonths: { [a.ymKey(cur)]: 9000 } },
    { id: 'zero', name: 'Z', apr: 30, payment: 0, balanceMonths: { [a.ymKey(cur)]: 0 } }] }));
  a.setStrategy('avalanche');
  assert.equal(a.rankCards(cur)[0].id, 'big'); // a card with nothing owed is never picked
  a.setStrategy('snowball');
  assert.equal(a.rankCards(cur)[0].id, 'small');
});

test('running balance: paychecks in, bills out', () => {
  const a = loadApp(); const t = a.todayNum();
  a.use(base({ recurring: [] , checking: { amount: 1000, date: a.todayISO() } }));
  const d = new Date((t + 3) * 86400000);
  a.S.oneoff.push({ id: 'o', name: 'Thing', amount: 250, date: d.toISOString().slice(0, 10), on: true });
  const rb = a.runningBalance(t + 3);
  // which of the next three days are paydays: asked of the app (its payday rules have their own tests)
  const paydays = [1, 2, 3].filter(k => { const x = new Date((t + k) * 86400000); return a.isPayday(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()); }).length;
  assert.equal(rb.at(t + 3), 1000 - 250 + paydays * a.paycheckFor(a.curIdx()));
});

// Built-in paydays. Future years only, so the tests never depend on today's date.
test('paydays are every other Friday on the built-in cycle', () => {
  const a = loadApp(); a.use(base({}));
  const days = [];
  for (let v = a.mi(2045, 0); v <= a.mi(2045, 11); v++) { const { y, m } = { y: Math.floor(v / 12), m: v % 12 }; a.paydaysIn(v).forEach(d => days.push(Date.UTC(y, m, d) / 86400000)); }
  assert.equal(days.length, 26);
  // 2045 has no payday on a bank holiday, so every one is a Friday, 14 days apart
  assert.ok(days.every(n => new Date(n * 86400000).getUTCDay() === 5));
  assert.ok(days.slice(1).every((n, i) => n - days[i] === 14));
});

test('a payday on a bank holiday is paid the business day before', () => {
  const a = loadApp(); a.use(base({}));
  assert.deepEqual([...a.paydaysIn(a.mi(2042, 6))], [3, 18]);      // Fri Jul 4 paid Thu Jul 3
  assert.deepEqual([...a.paydaysIn(a.mi(2043, 5))], [5, 18]);      // Fri Jun 19 paid Thu Jun 18
  assert.deepEqual([...a.paydaysIn(a.mi(2043, 11))], [4, 18, 31]); // Fri Jan 1 2044 paid Thu Dec 31
  assert.deepEqual([...a.paydaysIn(a.mi(2044, 0))], [15, 29]);
  // the check paid early covers the days up to the next payday
  const p = a.paycheckPeriods(a.mi(2043, 11));
  assert.equal(p[1].end - p[1].start, 13);
  assert.equal(p[2].end - p[2].start, 15);
});

test('bank holidays: fixed dates, Monday holidays, Thanksgiving, and Sunday holidays moved to Monday', () => {
  const a = loadApp(); a.use(base({}));
  const h = iso => a.isBankHoliday(a.isoDayNum(iso));
  for (const d of ['2044-01-01', '2043-06-19', '2042-07-04', '2043-11-26', '2043-05-25', '2044-12-26', '2045-01-16', '2045-09-04'])
    assert.ok(h(d), d + ' is a bank holiday');
  for (const d of ['2044-12-25', '2045-11-10', '2043-11-27', '2043-05-18'])
    assert.ok(!h(d), d + ' is not');                                 // Sun Dec 25 is moved to Mon; Sat Nov 11 is not moved to Fri
});

test('older pay settings in saved data are dropped and change nothing', () => {
  const a = loadApp();
  a.use(base({}));
  const before = [...a.paydaysIn(a.mi(2045, 2))];
  const s = a.use(base({ payAnchor: '2045-03-02', payDates: ['2045-03-05', '2045-03-12'], payEvery: 7 }));
  assert.equal(s.payAnchor, undefined); assert.equal(s.payDates, undefined); assert.equal(s.payEvery, undefined);
  assert.deepEqual([...a.paydaysIn(a.mi(2045, 2))], before);
});

test('a card goal is on track when planned payments finish it in time, and says what finishes it if not', () => {
  const a = loadApp(); const cur = a.curIdx();
  a.use(base({ ccBalances: [{ id: 'c', name: 'Card C', apr: 0, payment: 100, balanceMonths: { [a.ymKey(cur)]: 1000 } }],
    goals: [{ id: 'g1', kind: 'card', cardId: 'c', by: a.ymKey(cur + 11) }, { id: 'g2', kind: 'card', cardId: 'c', by: a.ymKey(cur + 4) }] }));
  const [ok, late] = a.goalPlan().rows;
  assert.equal(ok.state, 'ok'); assert.equal(ok.v, cur + 9);              // 10 payments of $100
  assert.equal(late.state, 'late');
  assert.ok(Math.abs(late.extra - 100) < 0.01, String(late.extra));       // $200 a month for 5 months
  const checks = a.paydaysBetween(a.todayNum(), a.monthEndNum(a.ymKey(cur + 4))).length;
  assert.ok(Math.abs(late.perCheck - late.extra * 5 / checks) < 0.01);
});

test('savings goals take turns in list order; goals with the same month share paychecks', () => {
  const a = loadApp(); const cur = a.curIdx(), t = a.todayNum();
  const A = a.ymKey(cur + 2), B = a.ymKey(cur + 6);
  a.use(base({ goals: [
    { id: 'a', kind: 'save', name: 'First', amount: 1000, saved: 400, by: A },
    { id: 'b', kind: 'save', name: 'Second', amount: 900, by: B },
    { id: 'c', kind: 'save', name: 'Third', amount: 300, by: B },
    { id: 'd', kind: 'save', name: 'Earlier date, listed later', amount: 200, by: A },
    { id: 'e', kind: 'save', name: 'Already there', amount: 100, saved: 150, by: B },
  ] }));
  const [r1, r2, r3, r4, r5] = a.goalPlan().rows;
  const p1 = a.paydaysBetween(t, a.monthEndNum(A)), p2 = a.paydaysBetween(a.monthEndNum(A) + 1, a.monthEndNum(B));
  assert.equal(r1.start, t); assert.equal(r1.checks, p1.length); assert.ok(Math.abs(r1.perCheck - 600 / p1.length) < 0.01);
  assert.equal(r2.start, a.monthEndNum(A) + 1); assert.equal(r2.checks, p2.length); assert.ok(Math.abs(r2.perCheck - 900 / p2.length) < 0.01);
  assert.equal(r3.start, r2.start);                                       // same month as Second: shares its paychecks
  assert.equal(r4.start, t);                                              // nothing earlier-dated ahead of it
  assert.equal(r5.state, 'done');
  // What the goals need from the next paycheck: only the ones running then.
  const np = a.nextPayday(t - 1);
  const running = [r1, r2, r3, r4].filter(r => np >= r.start && np <= a.monthEndNum(r.g.by));
  assert.ok(Math.abs(a.goalPlan().need - running.reduce((s, r) => s + r.perCheck, 0)) < 0.01);
});

test('saving up to pay a card off in one payment targets its projected balance by then', () => {
  const a = loadApp(); const cur = a.curIdx();
  a.use(base({ ccBalances: [{ id: 'd', name: 'Card D', apr: 0, payment: 50, balanceMonths: { [a.ymKey(cur)]: 800 } }],
    goals: [{ id: 'g', kind: 'save', name: 'Card D lump', cardId: 'd', by: a.ymKey(cur + 4) }] }));
  const r = a.goalPlan().rows[0];
  assert.equal(r.target, 600);                                            // 800 less four $50 payments
  a.S.goals[0].amount = 700;
  assert.equal(a.goalPlan().rows[0].target, 700);                         // a typed amount wins
});

test('goals from saved data are checked and cleaned', () => {
  const a = loadApp();
  const s = a.use(base({ goals: [{ id: "x');", kind: 'weird', name: 7, cardId: 'a b', amount: '-5', saved: 'lots', by: '2043-13' }, null, 'junk',
    ...Array.from({ length: 40 }, (_, i) => ({ id: 'g' + i, kind: 'card', by: '2043-05' }))] }));
  const g = s.goals[0];
  assert.match(g.id, /^[A-Za-z0-9_-]+$/); assert.equal(g.kind, 'save'); assert.equal(g.name, '7');
  assert.equal(g.cardId, ''); assert.equal(g.amount, 0); assert.equal(g.saved, 0); assert.equal(g.by, '');
  assert.equal(s.goals.length, 30);
  assert.equal(s.goals[1].by, '2043-05');
  assert.equal(JSON.stringify(a.use(base({})).goals), '[]');
});

// Made-up bill and card names.
test('a bill with the same name as a card is flagged as possibly counted twice', () => {
  const a = loadApp();
  a.use(base({
    ccBalances: [{ id: 'c1', name: 'Discover', apr: 20, payment: 50 }, { id: 'c2', name: 'Apple Card', apr: 25, payment: 100 }],
    recurring: [
      { id: 'r1', name: 'Discover card', amount: 60, day: 16 },
      { id: 'r2', name: 'Apple Music', amount: 11, day: 3 },
      { id: 'r3', name: 'Apple Card payment (autopay)', amount: 100, day: 28 },
      { id: 'r4', name: 'Discover', amount: 60, day: 16, on: false },
    ],
    oneoff: [{ id: 'o1', name: 'DISCOVER CARD', amount: 200, date: '2043-05-01' }],
  }));
  const d = a.dupBills().map(x => x.it.id + '>' + x.c.id);
  assert.equal(JSON.stringify(d), JSON.stringify(['r1>c1', 'r3>c2']));   // not Apple Music, not a paused bill, not a one-time payment in another month
});

test('a bill that ended or has not started yet is not flagged as counted twice', () => {
  const a = loadApp(); const cur = a.curIdx();
  a.use(base({
    ccBalances: [{ id: 'c1', name: 'Discover', apr: 20, payment: 50 }],
    recurring: [
      { id: 'gone', name: 'Discover card', amount: 60, day: 16, end: a.ymKey(cur - 1) },   // deleted "this month and every month after"
      { id: 'later', name: 'Discover card', amount: 60, day: 16, start: a.ymKey(cur + 2) },
    ],
  }));
  assert.equal(a.dupBills().length, 0);
  a.view(cur + 2);
  assert.equal(JSON.stringify(a.dupBills().map(x => x.it.id)), JSON.stringify(['later']));   // counts in that month, so it is flagged there
});

// Guardrail: every view shows the same total for the same month. Home's totals, the 12-month
// projection and the cash-out chart use the monthly totals (cashOut and its parts); the
// Calendar and the checking projection use the day-by-day list (calItems). If a change makes
// them disagree, this fails. Checked over 12 months of the sample data, the demo data and a
// made-up set with the awkward cases (rent paid ahead, Pay in 4 across months, a skipped month,
// a moved day, bills that end or start later, a paused bill, a one-time payment, card payments).
test('every view shows the same total for the same month', () => {
  const a = loadApp(); const cur = a.curIdx(), k = n => a.ymKey(cur + n);
  const t = new Date(); const iso = (n, d) => { const x = new Date(Date.UTC(t.getFullYear(), t.getMonth() + n, d)); return x.toISOString().slice(0, 10); };
  const awkward = base({
    recurring: [
      { id: 'rent', name: 'Rent', amount: 1500, day: 1, paidEarly: true },
      { id: 'ph', name: 'Phone', amount: 70, day: 31, monthAdj: { [k(1)]: { skip: true }, [k(2)]: { day: 3 } } },
      { id: 'en', name: 'Energy', amount: 90, day: 20, variable: true, months: { [k(0)]: 120 } },
      { id: 'gr', name: 'Groceries', amount: 400, day: null, variable: true, spent: { [k(0)]: 150 } },
      { id: 'old', name: 'Old gym', amount: 40, day: 5, end: k(2) },
      { id: 'new', name: 'New gym', amount: 45, day: 5, start: k(3) },
      { id: 'off', name: 'Paused thing', amount: 99, day: 9, on: false },
    ],
    affirm: [{ id: 'af', name: 'Plan A', amount: 55, date: iso(0, 12), left: 4 }],
    payin4: [{ id: 'p4', name: 'Split buy', amount: 30, date: iso(0, 25), count: 4, every: 14 }],
    oneoff: [{ id: 'oo', name: 'Repair', amount: 300, date: iso(2, 14) }],
    ccplans: [{ id: 'cp', name: 'Card plan', amount: 60, date: iso(0, 10), left: 6 }],
    card: [{ id: 'ch', name: 'Streaming', amount: 12, date: iso(0, 9), kind: 'recur' }],
    ccBalances: [{ id: 'c1', name: 'Card One', apr: 22, payment: 150, dueDay: 18, balanceMonths: { [k(0)]: 1200 }, payMonths: { [k(1)]: 400 } },
                 { id: 'c2', name: 'Card Two', apr: 18, payment: 60, dueDay: 31, autoPay: true, balanceMonths: { [k(0)]: 500 } }],
    chargeCardId: 'c1',
  });
  const money = n => Math.round(n * 100) / 100;
  for (const [label, data] of [['sample', a.SEED], ['demo', a.demoSeed()], ['awkward', awkward]]) {
    a.use(data);
    for (let v = cur; v < cur + 12; v++) {
      const items = a.calItems(v), where = `${label} ${a.ymKey(v)}`;
      assert.equal(money(items.reduce((s, i) => s + i.amount, 0)), money(a.cashOut(v)), `${where}: Calendar total vs monthly total`);
      for (const sect of ['recurring', 'affirm', 'payin4', 'oneoff'])
        assert.equal(money(items.filter(i => i.sect === sect).reduce((s, i) => s + i.amount, 0)), money(a.sectionSum(sect, v)), `${where}: ${sect}`);
      assert.equal(money(items.filter(i => i.sect === 'cardpay').reduce((s, i) => s + i.amount, 0)), money(a.cardPaymentTotal(v)), `${where}: card payments`);
      // money in: each paycheck times the paydays is the month's take-home
      assert.equal(money(a.paycheckFor(v) * a.paydaysIn(v).length), money(a.incomeFor(v)), `${where}: paychecks vs take-home`);
    }
  }
});

test('imported data with unsafe ids or odd values is cleaned up', () => {
  const a = loadApp();
  const s = a.use(base({ recurring: [{ id: "x');alert(1);('", name: 5, amount: 1, day: 1 }], card: [{ id: 'k', name: 'K', amount: 1, date: 20260101 }] }));
  assert.match(s.recurring[0].id, /^[A-Za-z0-9_-]+$/);
  assert.equal(s.recurring[0].name, '5');
  assert.equal(typeof s.card[0].date, 'string');
  assert.equal(a.normalize([1, 2]).recurring.length, 0);
});

test('paycheck and card payment changes apply from the month being viewed on', () => {
  const a = loadApp(); const cur = a.curIdx();
  a.use(base({ paycheck: 2000, ccBalances: [{ id: 'c', name: 'C', apr: 0, payment: 100, balanceMonths: { [a.ymKey(cur - 3)]: 5000 } }] })); // made-up
  a.view(cur);
  a.window.ccbInput('c', 'payment', '250');
  const c = a.S.ccBalances[0];
  assert.equal(a.cardCashPay(c, cur - 1), 100);
  assert.equal(a.cardCashPay(c, cur), 250);
  assert.equal(a.balanceFor(c, cur), 5000 - 3 * 100); // earlier months paid the old amount
  a.S.paycheckFrom = { [a.ymKey(cur)]: 2400 };
  assert.equal(a.paycheckAt(cur - 1), 2000);
  assert.equal(a.paycheckAt(cur + 5), 2400);
});

test('the payment reminders file lists dated payments to the end of next month, without paid ones', () => {
  const a = loadApp(); const cur = a.curIdx(); const nk = a.ymKey(cur + 1);
  a.use(base({ recurring: [{ id: 'rn', name: 'Rent', amount: 1200, day: 1 }, { id: 'ph', name: 'Phone', amount: 80, day: 15 }] })); // made-up
  a.S.paid = { [`recurring|rn|${nk}`]: nk + '-01' };
  const out = a.remindersICS();
  assert.ok(out.startsWith('BEGIN:VCALENDAR\r\n') && out.endsWith('END:VCALENDAR\r\n'));
  const ymd = nk.replace('-', '');
  assert.ok(out.includes(`DTSTART;VALUE=DATE:${ymd}15`), 'next month phone bill');
  assert.ok(out.includes('SUMMARY:Phone · $80.00'));
  assert.ok(!out.includes(`UID:recurring-rn-${ymd}01@cashflow`), 'paid bill left out');
  assert.ok(!out.includes(`${a.ymKey(cur + 2).replace('-', '')}`), 'nothing after next month');
  for (const l of out.split('\r\n')) assert.ok(l.length <= 75, 'line too long: ' + l);
});

test('the lowest point is the day in the next 30 that checking gets closest to $0', () => {
  const a = loadApp(); const t = a.todayNum();
  // made-up: a balance of 500 today, a 450 bill in 3 days, then paydays bring it back up
  const rb = { at: n => n < t + 3 ? 500 : n < t + 10 ? 50 : 900 };
  assert.equal(JSON.stringify(a.lowPoint(rb, t)), JSON.stringify({ n: t + 3, v: 50 }));
  assert.equal(a.lowPoint({ at: () => 200 }, t).n, t); // flat: today
});

test('an extra $100 a month pays a card off sooner with less interest', () => {
  const a = loadApp(); const cur = a.curIdx();
  a.use(base({ ccBalances: [{ id: 'c', name: 'C', apr: 24, payment: 300, balanceMonths: { [a.ymKey(cur)]: 2400 } }] })); // made-up
  const c = a.S.ccBalances[0], p = a.payoffPlan(c, cur, 0), q = a.payoffPlan(c, cur, 0, 100);
  assert.equal(p.state, 'ok'); assert.equal(q.state, 'ok');
  assert.ok(q.n < p.n && q.paid < p.paid);
});
