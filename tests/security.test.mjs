// Security guardrail tests. Same approach as money.test.mjs: load the real script (app.js)
// with a small stand-in for the browser. Run: node --test tests/*.test.mjs
//
// What they protect: a backup file (or saved data) is untrusted input. Whatever it contains,
// nothing from it may reach the page as live HTML.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const appJs = readFileSync(new URL('../app.js', import.meta.url), 'utf8');

function loadApp() {
  let js = appJs;
  js = js.replace(/\nload\(\);\s*$/, '\n'); // don't boot the UI
  js += `\nglobalThis.app={esc,normalize,curIdx,ymKey,SECTKEYS,sectionHTML,discSectionHTML,renderCardBalances,renderCoverage,renderGoals,renderSections,renderHome,ccbRecalc,remindersICS,parseChaseCSV,impRender,setIMP(v){IMP=v;},guessDest,runAction,ACTIONS,window,
    use(d){S=normalize(JSON.parse(JSON.stringify(d)));selIdx=curIdx();return S;},
    edit(sect,id){editing={sect,id};},next(){selIdx=curIdx()+1;},showAll(){SECTKEYS.forEach(k=>{doneOpen[k]=true;addOpen[k]=true;});addOpen.disc=true;},get S(){return S}};`;
  const el = () => ({ classList: { toggle() {}, add() {}, remove() {} }, style: {}, dataset: {}, value: '', firstChild: {}, addEventListener() {}, remove() {} });
  const made = []; // elements the app created, e.g. a dialog
  const els = {}; // one stand-in element per id, so a test can read what was drawn into it
  const ctx = {
    console, setTimeout, clearTimeout, Promise, Date, Math, JSON, Number, String, Object, Array, Set, Map, URLSearchParams, RegExp,
    window: { addEventListener() {}, innerWidth: 1200 }, navigator: {}, location: { protocol: 'file:', search: '', pathname: '/' },
    localStorage: { getItem: () => null, setItem() {} },
    document: { getElementById: id => (els[id] ||= el()), querySelectorAll: () => [], addEventListener() {}, createElement: () => { const e = el(); made.push(e); return e; }, activeElement: null, body: { appendChild() {} } },
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(js, ctx);
  // In a browser, functions put on window can be called by name; do the same here.
  for (const k of Object.keys(ctx.window)) if (!(k in ctx)) ctx[k] = ctx.window[k];
  ctx.app.drawn = id => String(els[id] && els[id].innerHTML || '');
  ctx.app.lastMade = () => String(made.length && made[made.length - 1].innerHTML || '');
  return ctx.app;
}

// Text that breaks out of an attribute or a tag if it is written to the page unescaped.
// The three probes below must never appear in output in their raw form.
const EVIL = `" data-probe="1"><xss-probe>' data-probe='1`;

test('esc neutralises every character that can break out of HTML or an attribute', () => {
  const a = loadApp();
  const out = a.esc(`<a href="x" onclick='y'>&`);
  for (const ch of ['<', '>', '"', "'"]) assert.ok(!out.includes(ch), `still contains ${ch}`);
  assert.equal(a.esc('Rent & Co'), 'Rent &amp; Co');
  assert.equal(a.esc(1250.5), '1250.5'); // numbers pass through unchanged
});

test('a hostile backup cannot inject HTML into any list, row or edit form', () => {
  const a = loadApp();
  const k = a.ymKey(a.curIdx());
  const S = a.use({
    affirm: [{ id: 'a1', name: EVIL, amount: EVIL, date: EVIL, left: EVIL }, { id: 'a2', name: 'x', amount: 5, date: k + '-05', left: EVIL }],
    ccplans: [{ id: 'p1', name: EVIL, amount: EVIL, date: k + '-05', left: 5 }],
    payin4: [{ id: 'f1', name: EVIL, amount: EVIL, date: EVIL, count: EVIL, every: EVIL }],
    recurring: [
      { id: 'r1', name: EVIL, amount: EVIL, day: EVIL, variable: true, months: { [k]: EVIL }, spent: { [k]: EVIL }, amountFrom: { [k]: EVIL }, monthAdj: { [k]: { day: EVIL } }, start: EVIL, end: EVIL },
      { id: 'r2', name: 'x', amount: 30, day: 5, variable: true, months: { [k]: EVIL }, monthAdj: { [k]: { day: EVIL } } },
      { id: 'r3', name: 'Discretionary', amount: 30, day: null, variable: true, spent: { [k]: 5 }, logged: { [k]: [{ date: EVIL, name: EVIL, amount: EVIL, cat: EVIL }] } },
    ],
    oneoff: [{ id: 'o1', name: EVIL, amount: EVIL, date: EVIL }, { id: 'o2', name: 'x', amount: EVIL, date: k + '-20' }],
    card: [{ id: 'k1', name: EVIL, amount: EVIL, date: EVIL, left: EVIL, kind: EVIL }, { id: 'k2', name: 'x', amount: EVIL, date: k + '-03', left: '', kind: 'recur' }],
    ccBalances: [],
  });
  a.showAll();
  const check = (label, out) => {
    assert.ok(!out.includes('<xss-probe'), `${label}: injected tag in output`);
    assert.ok(!out.includes('data-probe="'), `${label}: broke out of a double-quoted attribute`);
    assert.ok(!out.includes("data-probe='"), `${label}: broke out of a single-quoted attribute`);
  };
  for (const sect of a.SECTKEYS) {
    check(`${sect} list`, a.sectionHTML(sect));
    for (const it of S[sect]) { a.edit(sect, it.id); check(`${sect} edit form`, a.sectionHTML(sect)); }
  }
});

test('a hostile backup cannot inject HTML through the Discretionary section, in list or edit mode', () => {
  const a = loadApp();
  const k = a.ymKey(a.curIdx());
  const S = a.use({ recurring: [{ id: 'd1', name: 'Discretionary ' + EVIL, amount: EVIL, day: null, variable: true, spent: { [k]: EVIL },
    logged: { [k]: [{ id: EVIL, date: EVIL, name: EVIL, amount: EVIL, cat: EVIL }, { date: k + '-02', name: 'ok', amount: 4 }] } }] });
  const rows = S.recurring[0].logged[k];
  assert.ok(rows.every(r => /^[A-Za-z0-9_-]{1,40}$/.test(r.id)), 'unsafe purchase id kept');
  const check = (label, out) => {
    assert.ok(out.includes('ok'), label + ': section rendered');
    assert.ok(!out.includes('<xss-probe'), label + ': injected tag in output');
    assert.ok(!out.includes('data-probe="') && !out.includes("data-probe='"), label + ': attribute break-out in output');
  };
  check('list', a.discSectionHTML());
  for (const r of rows) { a.edit('disc', r.id); check('edit', a.discSectionHTML()); }
  a.showAll(); check('add form', a.discSectionHTML());
});

test('a hostile backup cannot inject HTML into the Cards tab rows, including a moved due day', () => {
  const a = loadApp();
  const k = a.ymKey(a.curIdx());
  const S = a.use({ ccBalances: [{ id: 'c1', name: EVIL, apr: EVIL, payment: EVIL, dueDay: EVIL,
    dueMonths: { [k]: EVIL, [EVIL]: 5, __proto__: 7 }, payMonths: { [k]: EVIL }, balanceMonths: { [k]: EVIL },
    paymentFrom: { [k]: EVIL, [EVIL]: 5 } }], paycheckFrom: { [k]: EVIL, [EVIL]: 5 } });
  // only a real month with a whole day 1-31 survives
  assert.equal(JSON.stringify(S.ccBalances[0].dueMonths), '{}');
  assert.equal(JSON.stringify(S.ccBalances[0].paymentFrom) + JSON.stringify(S.paycheckFrom), '{}{}');
  a.renderCardBalances();
  const out = a.drawn('ccBalRows');
  assert.ok(out.includes('ccbrow'), 'card row was drawn');
  assert.ok(!out.includes('<xss-probe'), 'injected tag in output');
  assert.ok(!out.includes('data-probe="'), 'broke out of a double-quoted attribute');
  assert.ok(!out.includes("data-probe='"), 'broke out of a single-quoted attribute');
});

test('a hostile card name cannot inject HTML into Paycheck coverage', () => {
  const a = loadApp();
  const k = a.ymKey(a.curIdx());
  a.use({ paycheck: 2000, payAnchor: '2026-09-04', payEvery: 14,
    ccBalances: [{ id: 'c1', name: EVIL, apr: 20, payment: 100, dueDay: 10, balanceMonths: { [k]: 900 } }] });
  a.renderCoverage();
  const out = a.drawn('pcSub') + a.drawn('pcList');
  assert.ok(out.includes('planned for'), 'the card line was drawn');
  assert.ok(!out.includes('<xss-probe'), 'injected tag in output');
  assert.ok(!out.includes('data-probe="'), 'broke out of a double-quoted attribute');
  assert.ok(!out.includes("data-probe='"), 'broke out of a single-quoted attribute');
});

test('the "save for the next paycheck" line is plain text with a hostile card name', () => {
  // made-up: a big payment on the second payday makes the first check save for it
  const a = loadApp();
  const k = a.ymKey(a.curIdx() + 1);
  a.use({ paycheck: 2000, payAnchor: '2026-09-04', payEvery: 14,
    ccBalances: [{ id: 'c1', name: EVIL, apr: 20, payment: 0, dueDay: 28, payMonths: { [k]: 3000 }, balanceMonths: { [k]: 9000 } }] });
  a.next();
  a.renderCoverage();
  const out = a.drawn('pcSub') + a.drawn('pcList');
  assert.ok(out.includes('Leave $'), 'the save line was drawn');
  assert.ok(!out.includes('<xss-probe'), 'injected tag in output');
  assert.ok(!out.includes('data-probe="'), 'broke out of a double-quoted attribute');
  assert.ok(!out.includes("data-probe='"), 'broke out of a single-quoted attribute');
});

test('a hostile backup cannot inject HTML into the Goals panel, in view or edit mode', () => {
  const a = loadApp();
  const cur = a.curIdx(), k = a.ymKey(cur), later = a.ymKey(cur + 6);
  a.use({
    ccBalances: [{ id: 'c1', name: EVIL, apr: 20, payment: 50, dueDay: 5, balanceMonths: { [k]: 3000 } }],
    goals: [
      { id: 'g1', kind: 'card', cardId: 'c1', by: a.ymKey(cur + 2) },
      { id: 'g2', kind: 'save', name: EVIL, amount: EVIL, saved: EVIL, by: EVIL, cardId: EVIL },
      { id: 'g3', kind: 'save', name: EVIL, cardId: 'c1', by: later },
      { id: EVIL, kind: EVIL, name: EVIL, amount: 500, by: later },
    ],
  });
  for (const editing of [false, true]) {
    a.window.goalEdit(editing);
    const out = a.drawn('goals');
    assert.ok(out.length > 100, 'goals panel drawn');
    assert.ok(!out.includes('<xss-probe'), 'injected tag in goals');
    assert.ok(!out.includes('data-probe="') && !out.includes("data-probe='"), 'broke out of an attribute in goals');
  }
});

test('a hostile backup cannot inject HTML into the grouped Bills and Cards lists or the counted-twice note', () => {
  const a = loadApp();
  const k = a.ymKey(a.curIdx());
  a.use({
    affirm: [{ id: 'a1', name: EVIL, amount: EVIL, date: k + '-05', left: EVIL }],
    payin4: [{ id: 'f1', name: EVIL, amount: EVIL, date: EVIL, count: EVIL, every: EVIL }],
    ccplans: [{ id: 'p1', name: EVIL, amount: EVIL, date: k + '-05', left: 5 }],
    card: [{ id: 'k1', name: EVIL, amount: EVIL, date: EVIL, left: EVIL, kind: EVIL }],
    recurring: [{ id: 'r1', name: EVIL + ' card', amount: 30, day: 5 }],
    oneoff: [{ id: 'o1', name: EVIL, amount: EVIL, date: EVIL }],
    ccBalances: [{ id: 'c1', name: EVIL, apr: 20, payment: 50, dueDay: 5, balanceMonths: { [k]: 500 } }],
  });
  for (const open of [false, true]) {
    if (open) a.showAll();
    a.renderSections();
    for (const id of ['sections', 'cardSections']) {
      const out = a.drawn(id);
      assert.ok(out.length > 200, id + ' drawn');
      assert.ok(!out.includes('<xss-probe'), id + ': injected tag');
      assert.ok(!out.includes('data-probe="') && !out.includes("data-probe='"), id + ': broke out of an attribute');
    }
    assert.ok(a.drawn('sections').includes('May be counted twice'), 'the counted-twice note is shown');
  }
});

test('the statement review cannot be used to inject HTML through bill, budget or merchant names', () => {
  const a = loadApp();
  const k = a.ymKey(a.curIdx()), [y, m] = k.split('-');
  a.use({ recurring: [{ id: 'r1', name: EVIL, amount: 80, day: 15 }, { id: 'r2', name: EVIL, amount: 300, day: null, variable: true }],
    checking: { amount: 5, date: '2099-01-01' } });
  const r = a.parseChaseCSV(`Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
DEBIT,${m}/16/${y},"${EVIL.replace(/"/g, '""')}",-80.00,ACH_DEBIT,100.00,,
DEBIT,${m}/15/${y},"${EVIL.replace(/"/g, '""')}",-12.00,DEBIT_CARD,180.00,,`);
  assert.ok(r.txns.some(t => t.group === 'paid'), 'the bill match is in the review');
  a.setIMP(r); a.impRender();
  const out = a.drawn('impModal');
  assert.ok(out.length > 200, 'review drawn');
  assert.ok(!out.includes('<xss-probe'), 'injected tag in statement review');
  assert.ok(!out.includes('data-probe="') && !out.includes("data-probe='"), 'broke out of an attribute in statement review');
});

test('ids from a backup are replaced unless they are plain letters, digits, _ or -', () => {
  const a = loadApp();
  const S = a.use({ recurring: [{ id: `x');alert(1);('`, name: 'Bill', amount: 1 }], ccBalances: [{ id: `"><script>`, name: 'Card' }] });
  assert.match(S.recurring[0].id, /^[A-Za-z0-9_-]{1,40}$/);
  assert.match(S.ccBalances[0].id, /^[A-Za-z0-9_-]{1,40}$/);
});

test('pay settings from a backup are dropped, whatever they contain', () => {
  const a = loadApp();
  const S = a.use({ payDates: [EVIL, '2043-01-08'], payAnchor: EVIL, payEvery: EVIL });
  assert.equal(S.payDates, undefined); assert.equal(S.payAnchor, undefined); assert.equal(S.payEvery, undefined);
});

test('merchant names that match built-in property names are not treated as remembered', () => {
  const a = loadApp();
  a.use({ recurring: [{ id: 'g', name: 'Groceries', amount: 100, day: null, variable: true }] });
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    assert.equal(typeof a.guessDest(name), 'string', name);
  }
});

test('the page ships nothing from another website and declares its fallback security policy', () => {
  const urls = ((html + appJs).match(/https?:\/\/[^\s"'<>)]+/g) || []).filter(u => !u.startsWith('http://www.w3.org/'));
  assert.deepEqual(urls, [], 'no external URLs in index.html or app.js');
  const scripts = html.match(/<script[^>]*>/gi) || [];
  assert.deepEqual(scripts, ['<script src="app.js">'], 'the only script is our own app.js');
  const csp = (html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
  for (const rule of ["connect-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"]) assert.ok(csp.includes(rule), rule);
  assert.ok(!/\beval\(|new Function\(|document\.write\(/.test(html + appJs), 'no eval / new Function / document.write');
});

// The site's policy is meant to forbid script written inside HTML. These keep the code ready
// for that: one inline handler anywhere would stop working (or force the policy open again).
test('no inline script or inline event handlers anywhere', () => {
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), 'no inline <script> block in index.html');
  const inline = /\son[a-z]+\s*=\s*["'\\]/i;
  assert.ok(!inline.test(html), 'no on...= attribute in index.html');
  assert.ok(!inline.test(appJs), 'no on...= attribute in HTML built by app.js');
  assert.ok(!/javascript:/i.test(html + appJs), 'no javascript: links');
});

test('the action runner only calls listed functions with plain values', () => {
  const a = loadApp();
  const calls = [];
  for (const name of a.ACTIONS) a.window[name] = (...args) => calls.push([name, ...args]);
  a.window.secret = () => calls.push(['secret']);
  const el = { value: 'typed', checked: true }, ev = { type: 'click' };
  a.runAction(el, ev, "del('recurring','x1')");
  a.runAction(el, ev, "ccbInput('c1','apr',this.value)");
  a.runAction(el, ev, 'impToggle(3)');
  a.runAction(el, ev, "impSet('buy',true)");
  a.runAction(el, ev, 'closeModal()');
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [['del', 'recurring', 'x1'], ['ccbInput', 'c1', 'apr', 'typed'], ['impToggle', 3], ['impSet', 'buy', true], ['closeModal']]);
  calls.length = 0;
  for (const bad of ['secret()', 'alert(1)', 'del(document.cookie)', "del('a');secret()", 'del(secret())', "del('a',)", 'constructor()', '__proto__()', "del('a'", 'del']) a.runAction(el, ev, bad);
  assert.deepEqual(calls, [], 'nothing outside the list, and no expressions, may run');
});

test('a hostile bill name cannot add its own lines to the payment reminders file', () => {
  const a = loadApp();
  const k = a.ymKey(a.curIdx() + 1);
  a.use({ recurring: [{ id: 'r1', name: 'X\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:fake;a,b\\', amount: 5, day: 10 }] });
  const lines = a.remindersICS().split('\r\n');
  assert.equal(lines.filter(l => l === 'BEGIN:VEVENT').length, lines.filter(l => l.startsWith('UID:')).length, 'one event per payment');
  assert.ok(!lines.some(l => l.startsWith('SUMMARY:fake')), 'name started a line of its own');
  assert.ok(lines.some(l => l.includes('fake\\;a\\,b\\\\')), 'special characters escaped');
});

test('hostile names cannot inject HTML into Home, the card payoff summary or the budgets shown after an import', () => {
  const a = loadApp();
  const k = a.ymKey(a.curIdx()), [y, m] = k.split('-');
  a.use({ recurring: [{ id: 'g', name: EVIL, amount: 300, day: null, variable: true }, { id: 'b', name: EVIL, amount: 40, day: 28 }],
    ccBalances: [{ id: 'c1', name: EVIL, apr: 24, payment: 300, balanceMonths: { [k]: 2400 } }],
    checking: { amount: 500, date: `${k}-01` }, merchantMap: {} });
  a.renderHome(); a.renderCardBalances(); a.ccbRecalc();
  for (const id of ['home', 'ccBalSummary']) {
    const out = a.drawn(id);
    assert.ok(out.length > 100, id + ' drawn');
    assert.ok(!out.includes('<xss-probe') && !out.includes('data-probe="') && !out.includes("data-probe='"), id + ': injected');
  }
  assert.ok(a.drawn('home').includes('Lowest point'), 'lowest point shown');
  assert.ok(a.drawn('ccBalSummary').includes('An extra $100'), 'extra $100 line shown');
  const r = a.parseChaseCSV(`Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
DEBIT,${m}/02/${y},Corner Shop,-12.00,DEBIT_CARD,,,`);
  r.txns.forEach(t => { t.sel = true; t.dest = 'g'; });
  a.setIMP(r);
  try { a.window.impCommit(); } catch (e) { /* redrawing the whole page is not available in tests */ }
  const out = a.lastMade();
  assert.ok(out.includes('Where your budgets stand'), 'budget summary shown after import');
  assert.ok(!out.includes('<xss-probe') && !out.includes('data-probe="') && !out.includes("data-probe='"), 'import summary: injected');
});
