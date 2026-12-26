// Tests for the bank statement import. Same approach as money.test.mjs: load the real script
// (app.js) with a small stand-in for the browser. All names and amounts are made up.
// Run: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function loadApp() {
  let js = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  js = js.replace(/\nload\(\);\s*$/, '\n'); // don't boot the UI
  js += `\nglobalThis.app={parseChaseCSV,backupProblem,normalize,DATA_VERSION,isoDayNum,impCommit(){window.impCommit();},setIMP(v){IMP=v;},logPurchase,discChange,discEarlier,discRows,runningBalance,upcomingBills,calItems,curIdx,ymKey,todayNum,todayISO,
    use(d){S=normalize(JSON.parse(JSON.stringify(d)));selIdx=curIdx();return S;},get S(){return S}};`;
  const el = () => ({ classList: { toggle() {}, add() {}, remove() {} }, style: {}, dataset: {}, value: '', firstChild: {}, addEventListener() {} });
  const ctx = {
    console, setTimeout, clearTimeout, Promise, Date, Math, JSON, Number, String, Object, Array, Set, Map, URLSearchParams, RegExp,
    window: { addEventListener() {}, innerWidth: 1200 }, navigator: {}, location: { protocol: 'file:', search: '', pathname: '/' },
    localStorage: { getItem: () => null, setItem() {} },
    document: { getElementById: el, querySelectorAll: () => [], addEventListener() {}, createElement: el, activeElement: null, body: { appendChild() {} } },
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(js, ctx);
  return ctx.app;
}

const budgets = () => ({
  paycheck: 2000, payAnchor: '2026-09-04', payEvery: 14, affirm: [], payin4: [], ccplans: [], oneoff: [], card: [], ccBalances: [],
  recurring: [
    { id: 'g', name: 'Groceries', amount: 400, day: null, variable: true },
    { id: 'f', name: 'Gas', amount: 100, day: null, variable: true },
    { id: 'd', name: 'Discretionary (dining, fun)', amount: 300, day: null, variable: true },
  ],
});
const HEAD = 'Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #';

test('a Category column decides which budget a purchase goes to', () => {
  const a = loadApp(); a.use(budgets());
  const r = a.parseChaseCSV(`${HEAD},Category
DEBIT,11/03/2026,Corner Shop,-10.00,DEBIT_CARD,,,Groceries
DEBIT,11/03/2026,Big Box Gas,-20.00,DEBIT_CARD,,,Gas
DEBIT,11/03/2026,Movie Night,-30.00,DEBIT_CARD,,,Entertainment
DEBIT,11/03/2026,Wing Place,-40.00,DEBIT_CARD,,,Dining & drinks
DEBIT,11/03/2026,Bottle Shop,-5.00,DEBIT_CARD,,,Alcohol
DEBIT,11/03/2026,Payment App - Trip,-50.00,ACH_DEBIT,,,Travel
DEBIT,11/03/2026,Lender Payment,-60.00,MISC_DEBIT,,,Debt payment
CREDIT,11/03/2026,Payroll,900.00,ACH_CREDIT,,,Income`);
  const by = Object.fromEntries(r.txns.map(t => [t.name, t]));
  assert.equal(by['Corner Shop'].dest, 'g');
  assert.equal(by['Big Box Gas'].dest, 'f');
  for (const n of ['Movie Night', 'Wing Place', 'Bottle Shop']) assert.equal(by[n].dest, 'd', n);
  assert.equal(by['Payment App - Trip'].group, 'buy');     // the category says it's a purchase
  assert.equal(by['Payment App - Trip'].dest, 'oneoff');
  assert.equal(by['Lender Payment'].group, 'skip');          // debt payments are listed, not ticked
  assert.equal(by['Lender Payment'].sel, false);
  assert.equal(r.credits, 1);                                // money in is ignored
});

test('without a Category column, "Costco Gas" counts as gas, not groceries', () => {
  const a = loadApp(); a.use(budgets());
  const r = a.parseChaseCSV(`${HEAD}
DEBIT,11/03/2026,Costco Gas,-20.00,DEBIT_CARD,,,
DEBIT,11/03/2026,Costco Wholesale,-80.00,DEBIT_CARD,,,`);
  const by = Object.fromEntries(r.txns.map(t => [t.name, t.dest]));
  assert.equal(by['Costco Gas'], 'f');
  assert.equal(by['Costco Wholesale'], 'g');
});

test('each purchase logged to a budget is kept for the breakdown, and adds to the total', () => {
  const a = loadApp(); const S = a.use(budgets());
  const d = S.recurring.find(x => x.id === 'd');
  a.logPurchase(d, '2026-11-03', 'Wing Place', 40, 'Dining & drinks');
  a.logPurchase(d, '2026-11-04', 'Movie Night', 30.5);
  assert.equal(d.spent['2026-11'], 70.5);
  assert.ok(d.logged['2026-11'].every(r => /^[A-Za-z0-9_-]+$/.test(r.id)), 'each purchase has an id');
  assert.deepEqual(JSON.parse(JSON.stringify(d.logged['2026-11'].map(({ id, ...r }) => r))), [
    { date: '2026-11-03', name: 'Wing Place', amount: 40, cat: 'Dining & drinks' },
    { date: '2026-11-04', name: 'Movie Night', amount: 30.5 },
  ]);
});

test('purchases imported from the bank do not count again as bills due before payday', () => {
  const a = loadApp();
  const n = a.todayNum(), tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  a.use({ ...budgets(), paycheck: 0, checking: { amount: 1000, date: a.todayISO() },
    oneoff: [{ id: 'o1', name: 'Imported purchase', amount: 50, date: tomorrow, src: 'chase' },
             { id: 'o2', name: 'Typed one-time bill', amount: 70, date: tomorrow }] });
  const due = a.upcomingBills(n + 1, n + 3).map(i => i.name);
  assert.ok(!due.includes('Imported purchase'), 'imported purchase listed as due');
  assert.ok(due.includes('Typed one-time bill'));
  assert.equal(a.runningBalance(n + 3).at(n + 3), 930); // 1000 minus the typed bill only
});

test('editing the Discretionary list keeps the month total in step, including spending logged earlier', () => {
  const a = loadApp();
  const S = a.use({ ...budgets(), recurring: [{ id: 'd', name: 'Discretionary', amount: 300, day: null, variable: true, spent: { '2026-11': 100 } }] });
  const d = S.recurring[0];
  assert.equal(a.discEarlier(d, '2026-11'), 100);          // a total from before, no detail
  a.logPurchase(d, '2026-11-03', 'Wing Place', 40);
  assert.equal(d.spent['2026-11'], 140);
  const id = a.discRows(d, '2026-11')[0].id;
  a.discChange(d, '2026-11', rows => { rows[0].amount = 25; });  // edit
  assert.equal(d.spent['2026-11'], 125);
  a.discChange(d, '2026-11', rows => rows.splice(0, 1));         // delete
  assert.equal(d.spent['2026-11'], 100);
  assert.equal(a.discRows(d, '2026-11').length, 0);
  assert.ok(id);
});

test('importing the same file again turns an earlier lump into itemized rows, without counting it twice', () => {
  const a = loadApp();
  // Before purchases were kept: two purchases were imported to Discretionary, leaving only a total.
  const S = a.use({ ...budgets(), recurring: [{ id: 'd', name: 'Discretionary', amount: 300, day: null, variable: true, spent: { '2026-11': 75 } }],
    merchantMap: { 'Wing Place': 'd', 'Movie Night': 'd' },
    imported: { '2026-11-03|40.00|Wing Place': '2026-11-05', '2026-11-04|35.00|Movie Night': '2026-11-05' } });
  const r = a.parseChaseCSV(`${HEAD}
DEBIT,11/03/2026,Wing Place,-40.00,DEBIT_CARD,,,
DEBIT,11/04/2026,Movie Night,-35.00,DEBIT_CARD,,,
DEBIT,11/05/2026,New Place,-10.00,DEBIT_CARD,,,`);
  const by = Object.fromEntries(r.txns.map(t => [t.name, t]));
  assert.ok(by['Wing Place'].fill && by['Wing Place'].sel);
  assert.ok(by['Movie Night'].fill && by['Movie Night'].sel);
  assert.ok(!by['New Place'].fill);
  by['New Place'].sel = false;
  a.setIMP(r);
  try { a.impCommit(); } catch (e) { /* drawing the page is not available in tests */ }
  const d = S.recurring[0];
  assert.equal(d.spent['2026-11'], 75, 'total unchanged');
  assert.equal(a.discRows(d, '2026-11').map(x => x.name).sort().join(', '), 'Movie Night, Wing Place');
  assert.equal(a.discEarlier(d, '2026-11'), 0, 'nothing left without detail');
  // A third import finds nothing more to add.
  const again = a.parseChaseCSV(`${HEAD}
DEBIT,11/03/2026,Wing Place,-40.00,DEBIT_CARD,,,`);
  assert.ok(!again.txns[0].fill && !again.txns[0].sel);
});

// ----- Backup version -----
test('every save and backup carries the data version; older or odd versions are upgraded', () => {
  const a = loadApp();
  assert.equal(a.DATA_VERSION, 1);
  assert.equal(a.use(budgets()).version, 1);                         // from before versions
  for (const v of ['<b>', 1.5, -3, null]) assert.equal(a.normalize({ ...budgets(), version: v }).version, 1);
});

test('a backup from a newer version of the app is refused; anything else that is a backup is accepted', () => {
  const a = loadApp();
  assert.equal(a.backupProblem(null), 'notBackup');
  assert.equal(a.backupProblem([1, 2]), 'notBackup');
  assert.equal(a.backupProblem({ hello: 1 }), 'notBackup');
  assert.equal(a.backupProblem({ recurring: [] }), '');
  assert.equal(a.backupProblem({ recurring: [], version: 1 }), '');
  assert.equal(a.backupProblem({ recurring: [], version: 2 }), 'newer');
  assert.equal(a.backupProblem({ recurring: [], version: '9' }), '');  // not a whole number: treated as old
});

// ----- Checking balance from the statement (made-up amounts) -----
test('the statement sets checking to its newest balance, less pending rows, when every balance adds up', () => {
  const a = loadApp(); a.use(budgets());
  const r = a.parseChaseCSV(`${HEAD}
DEBIT,11/06/2026,Corner Shop,-15.00,DEBIT_CARD,,,
DEBIT,11/05/2026,Big Box,-25.00,DEBIT_CARD,975.00,,
CREDIT,11/04/2026,Employer Payroll,500.00,ACH_CREDIT,1000.00,,
DEBIT,11/03/2026,Wing Place,-40.00,DEBIT_CARD,500.00,,`);
  assert.equal(r.bal.ok, true);
  assert.equal(r.bal.posted, 975);
  assert.equal(r.bal.pending, -15);
  assert.equal(r.bal.amount, 960);
  assert.equal(r.bal.date, '2026-11-06');
  assert.equal(r.bal.sel, true);
  a.setIMP(r);
  r.txns.forEach(t => { t.sel = false; });
  try { a.impCommit(); } catch (e) { /* drawing the page is not available in tests */ }
  assert.equal(JSON.stringify(a.S.checking), JSON.stringify({ amount: 960, date: '2026-11-06' }));
});

test('balances that do not add up row to row are never used', () => {
  const a = loadApp(); a.use({ ...budgets(), checking: { amount: 123, date: '2026-11-01' } });
  const r = a.parseChaseCSV(`${HEAD}
DEBIT,11/05/2026,Big Box,-25.00,DEBIT_CARD,900.00,,
DEBIT,11/03/2026,Wing Place,-40.00,DEBIT_CARD,500.00,,`);
  assert.equal(r.bal.ok, false);
  assert.equal(r.bal.sel, false);
  a.setIMP(r); r.bal.sel = true; // even if forced on
  try { a.impCommit(); } catch (e) {}
  assert.equal(a.S.checking.amount, 123);
});

test('a saved balance newer than the file is left alone unless you tick the box', () => {
  const a = loadApp(); a.use({ ...budgets(), checking: { amount: 50, date: '2026-11-20' } });
  const r = a.parseChaseCSV(`${HEAD}
DEBIT,11/05/2026,Big Box,-25.00,DEBIT_CARD,475.00,,
DEBIT,11/03/2026,Wing Place,-40.00,DEBIT_CARD,500.00,,`);
  assert.equal(r.bal.ok, true);
  assert.equal(r.bal.newer, true);
  assert.equal(r.bal.sel, false);
});

// ----- Bills paid (made-up bills; dates in the current month so the plan lists them) -----
const paidSetup = a => {
  const cur = a.curIdx(), k = a.ymKey(cur), [y, m] = k.split('-');
  a.use({ ...budgets(),
    recurring: [...budgets().recurring, { id: 'ph', name: 'Phone', amount: 80, day: 15 }, { id: 'en', name: 'Energy', amount: 90, day: 18, variable: true }],
    ccBalances: [{ id: 'sc', name: 'Shop Card', apr: 20, payment: 100, dueDay: 20, balanceMonths: { [k]: 2000 } }] });
  return { k, d: dd => `${m}/${String(dd).padStart(2, '0')}/${y}`, iso: dd => `${k}-${String(dd).padStart(2, '0')}` };
};

test('autopay rows mark the matching bill paid: same amount, or the name for a different amount', () => {
  const a = loadApp(); const { k, d } = paidSetup(a);
  const r = a.parseChaseCSV(`${HEAD}
DEBIT,${d(19)},Shopcard Payment,-250.00,ACH_DEBIT,,,
DEBIT,${d(19)},Shop Mart,-100.00,DEBIT_CARD,,,
DEBIT,${d(17)},Xcel Energy Autopay,-104.20,ACH_DEBIT,,,
DEBIT,${d(14)},Mobile Co Autopay,-80.00,ACH_DEBIT,,,`);
  const by = Object.fromEntries(r.txns.map(t => [t.name, t]));
  assert.equal(by['Mobile Co Autopay'].group, 'paid');
  assert.equal(by['Mobile Co Autopay'].match.key, `recurring|ph|${k}`);     // same amount
  assert.equal(by['Xcel Energy Autopay'].match.key, `recurring|en|${k}`);   // different amount, matched by name
  assert.equal(by['Shopcard Payment'].match.key, `cardpay|sc|${k}`);        // paid more than planned, matched by name
  assert.equal(by['Shop Mart'].group, 'buy');                               // a purchase never matches by name alone
  assert.equal(by['Shop Mart'].match, undefined);
});

test('an exact amount wins over a nearby estimate of about the same size', () => {
  const a = loadApp(); const { k, d } = paidSetup(a);
  a.S.recurring.push({ id: 'el', name: 'Electric', amount: 85, day: 14, variable: true, on: true, months: {}, monthAdj: {}, amountFrom: {}, spent: {}, logged: {} });
  const r = a.parseChaseCSV(`${HEAD}
DEBIT,${d(14)},Mobile Co Autopay,-80.00,ACH_DEBIT,,,`);
  assert.equal(r.txns[0].match.key, `recurring|ph|${k}`);
});

test('a bill marked paid is not counted again, and leaves the bills still to come', () => {
  const a = loadApp(); const { k, d, iso } = paidSetup(a);
  a.S.checking = { amount: 1000, date: iso(14) };
  const t16 = a.isoDayNum(iso(16));
  assert.equal(a.runningBalance(t16).at(t16), 1000 - 80, 'before: the phone bill on the 15th comes out');
  const r = a.parseChaseCSV(`${HEAD}
DEBIT,${d(14)},Mobile Co Autopay,-80.00,ACH_DEBIT,1000.00,,`);
  a.setIMP(r); r.bal.sel = false;
  try { a.impCommit(); } catch (e) {}
  assert.equal(a.S.paid[`recurring|ph|${k}`], iso(14));
  assert.equal(a.runningBalance(t16).at(t16), 1000, 'after: paid on the 14th, already in the balance');
  assert.ok(!a.upcomingBills(t16 - 2, t16).some(i => i.id === 'ph'), 'not listed as due');
  // importing the same file again finds nothing new to mark
  const again = a.parseChaseCSV(`${HEAD}
DEBIT,${d(14)},Mobile Co Autopay,-80.00,ACH_DEBIT,1000.00,,`);
  assert.ok(!again.txns.some(t => t.group === 'paid'));
});

test('paid marks from saved data are checked: only known sections, safe ids and real dates', () => {
  const a = loadApp();
  const s = a.normalize({ paid: { 'recurring|ph|2043-05': '2043-05-14', 'payin4|p1|2043-05-09': '2043-05-09', 'evil|x|2043-05': '2043-05-01',
    'recurring|a b|2043-05': '2043-05-01', 'cardpay|c|2043-05': '<b>', '__proto__': '2043-05-01' } });
  assert.equal(JSON.stringify(s.paid), JSON.stringify({ 'recurring|ph|2043-05': '2043-05-14', 'payin4|p1|2043-05-09': '2043-05-09' }));
  assert.equal(JSON.stringify(a.normalize({ paid: ['x'] }).paid), '{}');
});
