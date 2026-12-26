// =====================================================================
// HOW THIS APP WORKS (read this first)
//
// Everything you enter is kept in one object called S and saved in this
// browser. Nothing is sent to a server.
//
// The page is redrawn from S every time something changes:
//   you type or click -> S is updated -> save() -> render()
//
// Three ideas run through the whole file:
//  1. Months are numbered. "vi" is a month index = year*12 + month, with
//     January = 0 (so December 2026 = 2026*12 + 11). Adding 1 moves to
//     the next month. curIdx() is this month; selIdx is the month picked
//     with the arrows at the top of the page.
//  2. Days are numbered too. A "day number" counts days since 1970, so
//     two dates can be compared or subtracted as plain numbers.
//  3. Cash and card are kept apart. Bills, loans, Pay in 4, one-time
//     payments and card PAYMENTS leave checking ("cash out"). Card
//     CHARGES and card plans add to a card balance instead.
//
// What S holds:
//   paycheck      - pay amount per paycheck (paydays are built in: see "Pay schedule")
//   incomeMonths  - take-home you typed for specific months
//   recurring     - monthly bills and everyday budgets (Groceries, Gas)
//   affirm        - installment loans
//   payin4        - Pay in 4 plans
//   oneoff        - one-time payments from checking
//   ccplans, card - card installment plans and card charges
//   ccBalances    - each credit card: balances, APR, payments, due day
//   chargeCardId  - the card new spending lands on
//   payoffStrategy - which card to pay first (avalanche or snowball)
//   checking      - checking balance and the date you entered it
//   merchantMap, imported - what the statement import remembers
//   version       - which version of this layout the data follows (DATA_VERSION)
//   paid          - bills a bank statement showed as paid: {"sect|id|YYYY-MM": "YYYY-MM-DD"}
//                   (see occKey)
//   goals         - your goals, in your order: [{id, kind:'card'|'save', name, cardId,
//                   amount, saved, by:'YYYY-MM'}] (see the GOALS block)
//   lastExport    - date of your last backup
//
// Order of the file: settings and sample data, dates and pay, loading and
// saving, card maths, bill maths, then one block per screen (Home,
// Calendar, summary and charts, Cards, Bills), then backup and import.
// =====================================================================

// ========== SETTINGS AND LABELS ==========
// The six lists of things that cost money. "mode" says how each one behaves over time:
//   installment - a monthly amount with a number of payments left
//   payin4      - a few payments, a week or two apart
//   recurring   - every month, on a set day or with no fixed day
//   oncecash    - once, in the month of its date
//   mixed       - card charges: either monthly or one-time
const SECT={
  affirm:{title:'Installment loans',color:'var(--affirm)',raw:'var(--affirm)',mode:'installment'},
  payin4:{title:'Pay in 4',color:'var(--pay4)',raw:'var(--pay4)',mode:'payin4'},
  ccplans:{title:'Credit card plans',color:'var(--ccplan)',raw:'var(--ccplan)',mode:'installment'},
  recurring:{title:'Recurring expenses',color:'var(--recur)',raw:'var(--recur)',mode:'recurring'},
  oneoff:{title:'One-time payments',color:'var(--oneoff)',raw:'var(--oneoff)',mode:'oncecash'},
  card:{title:'Credit-card charges',color:'var(--card)',raw:'var(--card)',mode:'mixed'},
};
// The order the lists appear in on the Bills tab.
const SECTKEYS=['affirm','payin4','ccplans','recurring','oneoff','card'];
// Month names, short and long.
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MONL=['January','February','March','April','May','June','July','August','September','October','November','December'];
// Money as text. fmt gives $1,234.56; fmt0 rounds to whole dollars ($1,235).
const fmt=n=>'$'+(Number(n)||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const fmt0=n=>(n<0?'-':'')+'$'+Math.round(Math.abs(Number(n)||0)).toLocaleString('en-US');
// The names your data is saved under in the browser. OLDKEY is an older format that is still
// read once, to upgrade it.
const KEY='cashflow:v3', OLDKEY='cashflow:v2';
// Short label and dot color for each kind of item shown on Home and the Calendar.
const META={affirm:{lab:'Installment',col:'var(--affirm)'},payin4:{lab:'Pay in 4',col:'var(--pay4)'},ccplans:{lab:'CC plan',col:'var(--ccplan)'},recurring:{lab:'Recurring',col:'var(--recur)'},oneoff:{lab:'One-time',col:'var(--oneoff)'},card:{lab:'Card',col:'var(--card)'},cardpay:{lab:'Card payment',col:'var(--ccplan)'}};
// Turns 1 into "1st", 2 into "2nd", 23 into "23rd".
function ord(n){const s=['th','st','nd','rd'],v=n%100;return n+(s[(v-20)%10]||s[v]||s[0]);}
// The tab currently showing, and the list of tabs.
let view='home';
const VIEWS=['home','calendar','bills','cards','goals','settings'];

// Sample data shown the first time the app is opened, before you enter your own.
const SEED={
  paycheck:2769.23,
  affirm:[
    {name:'Example installment A', amount:45.00, date:'2026-06-05', left:6},
    {name:'Example installment B', amount:30.00, date:'2026-06-15', left:3},
  ],
  payin4:[
    {name:'Example Pay in 4', amount:36.25, date:'2026-06-10', count:4, every:7},
  ],
  ccplans:[
    {name:'Example card plan', amount:80.00, date:'2026-06-20', left:9},
  ],
  recurring:[
    {name:'Rent',          amount:1800, day:1,   variable:false, months:{}},
    {name:'Car payment',   amount:350,  day:10,  variable:false, months:{}},
    {name:'Internet',      amount:70,   day:15,  variable:false, months:{}},
    {name:'Subscriptions', amount:45,   day:18,  variable:false, months:{}},
    {name:'Electric',      amount:90,   day:20,  variable:true,  months:{}},
    {name:'Phone',         amount:60,   day:17,  variable:true,  months:{}},
    {name:'Groceries',     amount:500,  day:null, variable:true, months:{}},
    {name:'Gas',           amount:150,  day:null, variable:true, months:{}},
    {name:'Discretionary (dining, fun)', amount:400, day:null, variable:true, months:{}},
    {name:'Example future loan', amount:200, day:1, variable:false, months:{}, start:'2026-10'},
  ],
  oneoff:[
    {name:'Example one-time payment', amount:250.00, date:'2026-06-06'},
  ],
  card:[
    {name:'Streaming',     amount:16,  date:'2026-06-08', left:'', kind:'recur'},
    {name:'Cloud storage', amount:10,  date:'2026-06-08', left:'', kind:'recur'},
    {name:'One-time purchase example', amount:120, date:'2026-06-12', left:1, kind:'once'},
  ],
  ccBalances:[
    {name:'Card 1', balance:1500, apr:21.99, payment:300},
    {name:'Card 2', balance:0,    apr:0,     payment:0},
  ],
};
// ========== DEMO MODE ==========
// Open the app with ?demo=1 to show a made-up household instead of your own data, for
// screenshots, screen recordings and live demos. In demo mode the app keeps everything in
// memory only: it never reads or writes your saved data, and closing the tab discards it.
const DEMO=(()=>{try{return new URLSearchParams(location.search).get('demo')==='1';}catch(e){return false;}})();
// The demo household. Dates are built from today so the demo always looks current: every
// number here is invented, rounded, and has nothing to do with anyone's real finances.
function demoSeed(){
  const now=new Date(), Y=now.getFullYear(), M=now.getMonth();
  const iso=(y,m,d)=>new Date(Date.UTC(y,m,Math.min(d,new Date(Date.UTC(y,m+1,0)).getUTCDate()))).toISOString().slice(0,10);
  const at=(mo,d)=>iso(Y,M+mo,d);                 // a date mo months from now, on day d
  const ym=mo=>{const t=new Date(Date.UTC(Y,M+mo,1));return t.getUTCFullYear()+'-'+String(t.getUTCMonth()+1).padStart(2,'0');};
  return {
    paycheck:2450, payoffStrategy:'avalanche',
    affirm:[
      {name:'Laptop (12-mo plan)',   amount:110, date:at(0,8),  left:7},
      {name:'Camping gear',          amount:65,  date:at(0,22), left:3},
    ],
    payin4:[
      {name:'Concert tickets',       amount:42.50, date:at(0,Math.max(1,now.getDate()-7)), count:4, every:14},
    ],
    ccplans:[
      {name:'Tires (card plan)',     amount:95, date:at(0,19), left:5},
    ],
    recurring:[
      {name:'Rent',                  amount:1650, day:1,  variable:false, months:{}, paidEarly:true},
      {name:'Car payment',           amount:385,  day:12, variable:false, months:{}},
      {name:'Car insurance',         amount:140,  day:14, variable:false, months:{}},
      {name:'Internet',              amount:65,   day:16, variable:false, months:{}},
      {name:'Electric',              amount:85,   day:21, variable:true,  months:{}},
      {name:'Phone',                 amount:55,   day:24, variable:true,  months:{}},
      {name:'Gym',                   amount:40,   day:5,  variable:false, months:{}},
      {name:'Groceries',             amount:450,  day:null, variable:true, months:{}, spent:{[ym(0)]:Math.round(450*Math.min(1,now.getDate()/30)*0.9)}},
      {name:'Gas',                   amount:160,  day:null, variable:true, months:{}, spent:{[ym(0)]:Math.round(160*Math.min(1,now.getDate()/30)*1.1)}},
      {name:'Dining & fun',          amount:300,  day:null, variable:true, months:{}, spent:{[ym(0)]:Math.round(300*Math.min(1,now.getDate()/30))}},
      {name:'Student loan',          amount:180,  day:1,  variable:false, months:{}, start:ym(2)},
    ],
    oneoff:[
      {name:'Annual vehicle registration', amount:210, date:at(1,10)},
    ],
    card:[
      {name:'Music streaming',       amount:12, date:at(0,9),  left:'', kind:'recur'},
      {name:'Cloud storage',         amount:3,  date:at(0,11), left:'', kind:'recur'},
      {name:'Trail running shoes',   amount:140, date:at(0,13), left:1, kind:'once'},
    ],
    ccBalances:[
      {id:'demoA', name:'Rewards Visa', apr:24.99, payment:350, dueDay:18, balanceMonths:{[ym(0)]:2400}},
      {id:'demoB', name:'Store card',   apr:29.99, payment:120, dueDay:6,  balanceMonths:{[ym(0)]:600}},
    ],
    chargeCardId:'demoA',
    goals:[
      {id:'demoG1', kind:'card', cardId:'demoA', by:ym(5)},
      {id:'demoG2', kind:'save', name:'Moving fund', amount:3000, saved:800, by:ym(3)},
      {id:'demoG3', kind:'save', name:'Emergency fund', amount:5000, saved:0, by:ym(12)},
    ],
    checking:{amount:3200, date:at(0,now.getDate())},
    lastExport:at(0,now.getDate()),
  };
}
// Bills added automatically when upgrading very old saved data (see migrateV2).
const VAR_DEFAULTS=['Energy','Phone','Groceries','Gas'];

// The app's working memory:
//   S           - all of your data (see the top of the file)
//   selIdx      - the month picked with the arrows
//   editing     - which row is being edited on the Bills tab, if any
//   editTypeTmp - the Fixed/Varies choice while that row is being edited
//   addOpen     - which "add" forms are open
//   doneOpen    - which lists are showing their finished items
let S=null, selIdx=null, editing={sect:null,id:null}, editTypeTmp=null, addOpen={}, doneOpen={};

// ========== MONTHS AND DATES ==========
// Month index: year*12 + month, with January = 0. See the top of the file.
const mi=(y,m)=>y*12+m;
// This month's index.
function curIdx(){const n=new Date();return mi(n.getFullYear(),n.getMonth());}
// Month index back to a year and month.
function idxToYM(i){return {y:Math.floor(i/12), m:i%12};}
// Month index to text like "2026-11". This is the label used for anything stored per month.
function ymKey(i){const {y,m}=idxToYM(i);return y+'-'+String(m+1).padStart(2,'0');}
// A date like "2026-11-13" (or a month like "2026-11") to its month index.
function parseStart(d){if(!d)return null;const p=d.split('-').map(Number);return mi(p[0],p[1]-1);}
// A random short id for a new item.
function uid(){return 'x'+Math.random().toString(36).slice(2,9);}

// Pay schedule. Built in, not a setting: paid every other Friday, on the cycle that includes
// PAY_CYCLE_START. A payday that lands on a bank holiday (or a weekend) is paid the business
// day before, e.g. Fri Dec 25, 2026 is paid Thu Dec 24. If the pay schedule changes (a new
// job), change PAY_CYCLE_START / PAY_EVERY here. A month has 2 or 3 paydays rather than fixed
// days of the month. Day math runs in whole UTC days to stay immune to DST shifts.
const PAY_CYCLE_START='2026-09-04', PAY_EVERY=14, DAYMS=86400000;
// Day number for a date (days since 1970).
function dayNum(y,m,d){return Math.round(Date.UTC(y,m,d)/DAYMS);}
// Days between paydays.
function payEvery(){return PAY_EVERY;}
// True on days the banks (Federal Reserve) are closed: New Year's Day, Martin Luther King Jr.
// Day, Presidents Day, Memorial Day, Juneteenth, Independence Day, Labor Day, Columbus Day,
// Veterans Day, Thanksgiving and Christmas. A fixed-date holiday on a Sunday is observed on
// the Monday after; one on a Saturday is not moved (the banks are open that Friday).
function isBankHoliday(n){
  const t=dayNumToDate(n),wd=new Date(n*DAYMS).getUTCDay(),{y,m,d}=t;
  const fixed=[[0,1],[5,19],[6,4],[10,11],[11,25]];
  if(wd>=1&&wd<=5&&fixed.some(([fm,fd])=>fm===m&&fd===d))return true;
  if(wd===1){const p=dayNumToDate(n-1);if(fixed.some(([fm,fd])=>fm===p.m&&fd===p.d))return true;}
  // the nth weekday of a month; nth<0 counts from the end
  const nth=(mm,w,k)=>{if(k>0){const f=new Date(Date.UTC(y,mm,1)).getUTCDay();return 1+((w-f+7)%7)+(k-1)*7;}const last=new Date(Date.UTC(y,mm+1,0)),l=last.getUTCDay();return last.getUTCDate()-((l-w+7)%7);};
  return [[0,1,3],[1,1,3],[4,1,-1],[8,1,1],[9,1,2],[10,4,4]].some(([mm,w,k])=>mm===m&&d===nth(mm,w,k));
}
// The day a regular payday is really paid: the business day on or before it.
function paidOn(n){let p=n;for(let i=0;i<10;i++){const wd=new Date(p*DAYMS).getUTCDay();if(wd!==0&&wd!==6&&!isBankHoliday(p))break;p--;}return p;}
// True if that date is a payday: a regular payday on the cycle, or the day one is paid early.
function isPayday(y,m,d){
  const n=dayNum(y,m,d),start=isoDayNum(PAY_CYCLE_START);
  for(let k=0;k<7;k++){const r=n+k;if((((r-start)%PAY_EVERY)+PAY_EVERY)%PAY_EVERY===0&&paidOn(r)===n)return true;}
  return false;
}
// How many days that month has.
function daysInMonth(vi){const {y,m}=idxToYM(vi);return new Date(Date.UTC(y,m+1,0)).getUTCDate();}
// The days of that month that are paydays, e.g. [13, 27].
function paydaysIn(vi){
  const {y,m}=idxToYM(vi),out=[],last=daysInMonth(vi);
  for(let d=1;d<=last;d++)if(isPayday(y,m,d))out.push(d);
  return out;
}
// Monthly take-home: a month you've entered is used as-is. Other months use the per-check
// amount from your latest earlier entry (so real pay carries forward), falling back to the
// paycheck amount, times the paydays that land in that month.
function incomeFor(vi){
  const ov=S.incomeMonths&&S.incomeMonths[ymKey(vi)];
  if(ov!=null)return Number(ov);
  return carriedPerCheck(vi)*paydaysIn(vi).length;
}
// The per-paycheck amount to assume for a month you haven't entered: the latest earlier month
// you did enter, divided by its number of paydays. If there is none, the paycheck amount from
// Settings.
function carriedPerCheck(vi){
  const keys=Object.keys(S.incomeMonths||{}).filter(k=>/^\d{4}-\d{2}$/.test(k)&&monthStartIdx(k)<vi).sort();
  for(let i=keys.length-1;i>=0;i--){const k=keys[i],n=paydaysIn(monthStartIdx(k)).length;if(n)return Number(S.incomeMonths[k])/n;}
  return paycheckAt(vi);
}
// What one paycheck brings in that month.
function paycheckFor(vi){const n=paydaysIn(vi).length;return n?incomeFor(vi)/n:carriedPerCheck(vi);}
// Local calendar dates (not UTC, which flips to tomorrow in the evening).
function todayISO(){const t=new Date();return t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0');}
// "2026-11-13" to a day number.
function isoDayNum(iso){const p=String(iso).split('-').map(Number);return dayNum(p[0],(p[1]||1)-1,p[2]||1);}
// Day number back to year, month and day.
function dayNumToDate(n){const t=new Date(n*DAYMS);return {y:t.getUTCFullYear(),m:t.getUTCMonth(),d:t.getUTCDate()};}
// Today's day number.
function todayNum(){return isoDayNum(todayISO());}
// Day number to text like "Nov 13".
function fmtDay(n){const t=dayNumToDate(n);return MON[t.m]+' '+t.d;}

// ========== READING DATES YOU TYPE ==========
// Lower-case month names, for matching typed text like "jul 23".
const MONA=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
// Builds "yyyy-mm-dd" from a month and day. If no year was typed it uses the year of the month
// being viewed, or else whichever year puts the date within about six months of today.
function buildISO(mo,day,yr,refVi){
  if(mo<1||mo>12||day<1||day>31)return null;
  const d=new Date(2000,mo-1,day);
  if(d.getMonth()!==mo-1)return null; // rejects e.g. Feb 30
  let year;
  if(yr!=null){year=Number(yr);if(year<100)year+=2000;}
  else if(refVi!=null){year=idxToYM(refVi).y;}
  else{
    const now=new Date();year=now.getFullYear();
    const cand=new Date(year,mo-1,day);
    const diffDays=(cand-now)/86400000;
    if(diffDays<-183)year+=1;
    else if(diffDays>183)year-=1;
  }
  return year+'-'+String(mo).padStart(2,'0')+'-'+String(day).padStart(2,'0');
}
// Accepts 7/23, 7-23, 7/23/26, 7/23/2026, jul 23, 23 jul, jul 23 2026, or ISO yyyy-mm-dd.
function parseFlexDate(raw,refVi){
  if(!raw)return null;
  raw=String(raw).trim();
  if(!raw)return null;
  let m;
  if(m=raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))return buildISO(Number(m[2]),Number(m[3]),Number(m[1]));
  if(m=raw.match(/^([a-zA-Z]{3,9})\.?\s+(\d{1,2})(?:(?:st|nd|rd|th))?(?:[,\s]+(\d{2,4}))?$/)){
    const mi_=MONA.indexOf(m[1].slice(0,3).toLowerCase());
    if(mi_<0)return null;
    return buildISO(mi_+1,Number(m[2]),m[3],refVi);
  }
  if(m=raw.match(/^(\d{1,2})(?:(?:st|nd|rd|th))?\s+([a-zA-Z]{3,9})\.?(?:[,\s]+(\d{2,4}))?$/)){
    const mi_=MONA.indexOf(m[2].slice(0,3).toLowerCase());
    if(mi_<0)return null;
    return buildISO(mi_+1,Number(m[1]),m[3],refVi);
  }
  if(m=raw.match(/^(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?$/))return buildISO(Number(m[1]),Number(m[2]),m[3],refVi);
  return null;
}
// "2026-07-23" to "7/23/26", for showing in a date box.
function dispDate(iso){
  if(!iso)return '';
  const p=iso.split('-').map(Number);
  return p[1]+'/'+p[2]+'/'+String(p[0]).slice(2);
}
// Reads a date box on the page and returns "yyyy-mm-dd" (or the last valid date the box held).
function dateVal(id,refVi){
  const el=document.getElementById(id);if(!el)return '';
  const v=el.value.trim();if(!v)return '';
  return parseFlexDate(v,refVi)||el.dataset.iso||'';
}

// ========== LOADING AND CLEANING YOUR DATA ==========
// The version of the saved data's layout, written into every save and backup. Data without
// one is from before versions (0); normalize() upgrades older data as it always has. When a
// change needs a one-time conversion, raise this number and add the step to normalize():
//   if(v<2){ ...convert... }
// Data from a newer version than this page is never written over (see load and the import).
const DATA_VERSION=1;
// The version a saved copy or backup says it follows: a whole number, else 0.
function dataVersion(o){const v=o&&o.version;return Number.isInteger(v)&&v>0?v:0;}
// Makes saved or imported data safe to use: fills in anything missing, turns text into numbers
// where numbers are expected, replaces unsafe ids, and upgrades older formats. Everything
// loaded or imported passes through here first.
function normalize(s){
  if(!s||typeof s!=='object'||Array.isArray(s))s={};
  s.income=Number(s.income)||0;
  // Older saves stored a flat monthly take-home. Convert it once to a biweekly
  // paycheck (26 checks a year); s.income is kept but no longer read.
  if(s.paycheck==null)s.paycheck=s.income?Math.round(s.income*12/26*100)/100:0;
  s.paycheck=Number(s.paycheck)||0;
  // Paydays are built in now; older saves' pay settings are no longer used.
  delete s.payAnchor;delete s.payDates;delete s.payEvery;
  if(!s.incomeMonths||typeof s.incomeMonths!=='object')s.incomeMonths={};
  // Paycheck and card payment changes by month: only month keys with a dollar amount survive.
  const fromMap=src=>{const out={};if(src&&typeof src==='object')Object.keys(src).forEach(k=>{const v=Number(src[k]);if(/^\d{4}-\d{2}$/.test(k)&&isFinite(v)&&v>=0)out[k]=v;});return out;};
  s.paycheckFrom=fromMap(s.paycheckFrom);
  const safeId=v=>/^[A-Za-z0-9_-]{1,40}$/.test(String(v==null?'':v));
  SECTKEYS.forEach(k=>{if(!Array.isArray(s[k]))s[k]=[];s[k]=s[k].filter(it=>it&&typeof it==='object');s[k].forEach(it=>{
    if(!safeId(it.id))it.id=uid();if(it.on===undefined)it.on=true;
    it.name=String(it.name==null?'':it.name);
    if(it.date!=null&&typeof it.date!=='string')it.date=String(it.date);
    if(it.start!=null&&typeof it.start!=='string')it.start=String(it.start);
  });});
  s.recurring.forEach(it=>{if(it.variable===undefined)it.variable=false;if(!it.months||typeof it.months!=='object')it.months={};if(!it.monthAdj||typeof it.monthAdj!=='object')it.monthAdj={};if(it.paidEarly===undefined)it.paidEarly=/^rent$/i.test(String(it.name||'').trim());});
  (s.payin4||[]).forEach(it=>{it.count=Number(it.count)||4;it.every=Number(it.every)||7;});
  if(!Array.isArray(s.ccBalances))s.ccBalances=[];
  s.ccBalances=s.ccBalances.filter(c=>c&&typeof c==='object');
  s.ccBalances.forEach(c=>{if(!safeId(c.id)){if(s.chargeCardId!=null&&String(s.chargeCardId)===String(c.id))s.chargeCardId=null;c.id=uid();}c.name=String(c.name==null?'':c.name);});
  s.ccBalances.forEach(c=>{if(!c.id)c.id=uid();c.balance=Number(c.balance)||0;c.apr=Number(c.apr)||0;c.payment=Number(c.payment)||0;if(!c.name)c.name='Card';{const dd=Number(c.dueDay);c.dueDay=(dd>=1&&dd<=31)?dd:null;}
    // A due day moved for one month only, e.g. {'2027-01':20}. Rebuilt from allowed keys
    // and whole days 1-31, so nothing else from a backup survives.
    {const src=c.dueMonths&&typeof c.dueMonths==='object'?c.dueMonths:{},dm={};
     Object.keys(src).forEach(k=>{const d=Number(src[k]);if(/^\d{4}-\d{2}$/.test(k)&&Number.isInteger(d)&&d>=1&&d<=31)dm[k]=d;});
     c.dueMonths=dm;}
    // Let the Calendar pick the payday the payment fits on (see autoPayDay). true or nothing.
    c.autoPay=c.autoPay===true;
    if(!c.payMonths||typeof c.payMonths!=='object')c.payMonths={};
    c.paymentFrom=fromMap(c.paymentFrom);
    // Balances are now anchored to the month they were read in. An older save held a
    // single flat balance, which implicitly meant "as of today" - anchor it there.
    // Only seeds when the map is absent, so deliberately clearing every anchor sticks.
    if(!c.balanceMonths||typeof c.balanceMonths!=='object'){c.balanceMonths={};if(c.balance>0)c.balanceMonths[ymKey(curIdx())]=c.balance;}
  });
  // Which card new spending lands on. Charges aren't tagged per item, so one card
  // carries them all; '' means nobody does and balances roll on payments alone.
  // Absent means never chosen, so default to the first card - one card normally takes
  // all the spending. '' means deliberately "No card", which must survive a reload.
  if(s.chargeCardId==null)s.chargeCardId=s.ccBalances.length?s.ccBalances[0].id:'';
  else{
    s.chargeCardId=String(s.chargeCardId);
    if(s.chargeCardId&&!s.ccBalances.some(c=>c.id===s.chargeCardId))s.chargeCardId='';
  }
  s.recurring.forEach(it=>{
    if(!it.amountFrom||typeof it.amountFrom!=='object')it.amountFrom={};
    if(!it.spent||typeof it.spent!=='object')it.spent={};
    // logged: the purchases behind each month's spent total, listed in the Discretionary
    // section on the Bills tab. {'2026-11':[{id,date,name,amount,cat}]}. Spending logged
    // before purchases were kept has a total but no detail.
    if(!it.logged||typeof it.logged!=='object'||Array.isArray(it.logged))it.logged={};
    Object.keys(it.logged).forEach(k=>{
      if(!/^\d{4}-\d{2}$/.test(k)||!Array.isArray(it.logged[k])){delete it.logged[k];return;}
      it.logged[k]=it.logged[k].filter(r=>r&&typeof r==='object');
      it.logged[k].forEach(r=>{if(!safeId(r.id))r.id=uid();r.amount=Number(r.amount)||0;r.name=String(r.name==null?'':r.name);r.date=/^\d{4}-\d{2}-\d{2}$/.test(String(r.date))?String(r.date):k+'-01';if(r.cat!=null)r.cat=String(r.cat);});
    });
    if(it.end!=null&&!/^\d{4}-\d{2}$/.test(String(it.end)))delete it.end;
  });
  if(!s.checking||typeof s.checking!=='object')s.checking={};
  {const a=s.checking.amount;s.checking.amount=(a===''||a==null||!isFinite(Number(a)))?null:Number(a);}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(s.checking.date||'')))s.checking.date='';
  if(s.payoffStrategy!=='snowball')s.payoffStrategy='avalanche';
  if(!s.merchantMap||typeof s.merchantMap!=='object')s.merchantMap={};
  // Goals: kept in your order, at most 30. A card goal names a card by its id; a savings goal
  // can name one too (saving up to pay it off in one payment).
  s.goals=(Array.isArray(s.goals)?s.goals:[]).filter(g=>g&&typeof g==='object').slice(0,30).map(g=>({
    id:safeId(g.id)?String(g.id):uid(),
    kind:g.kind==='card'?'card':'save',
    name:String(g.name==null?'':g.name).slice(0,80),
    cardId:safeId(g.cardId)?String(g.cardId):'',
    amount:Math.max(0,Number(g.amount)||0),
    saved:Math.max(0,Number(g.saved)||0),
    by:/^\d{4}-(0[1-9]|1[0-2])$/.test(String(g.by||''))?String(g.by):'',
  }));
  if(!s.imported||typeof s.imported!=='object')s.imported={};
  // Bills marked paid by a statement import: only well-formed keys and real dates are kept.
  {const src=s.paid&&typeof s.paid==='object'&&!Array.isArray(s.paid)?s.paid:{},out={};
   Object.keys(src).slice(0,5000).forEach(k=>{const v=String(src[k]);if(/^(affirm|payin4|recurring|oneoff|cardpay)\|[A-Za-z0-9_-]{1,40}\|\d{4}-\d{2}(-\d{2})?$/.test(k)&&/^\d{4}-\d{2}-\d{2}$/.test(v))out[k]=v;});
   s.paid=out;}
  if(s.lastExport!=null&&!/^\d{4}-\d{2}-\d{2}$/.test(String(s.lastExport)))delete s.lastExport;
  s.version=DATA_VERSION;
  return s;
}
// Upgrades data saved by an older version of the app.
function migrateV2(s){ // v2 had no ccplans and possibly no variable fields
  s.ccplans=s.ccplans||[];
  const have=new Set((s.recurring||[]).map(x=>(x.name||'').toLowerCase()));
  VAR_DEFAULTS.forEach(nm=>{if(!have.has(nm.toLowerCase()))(s.recurring=s.recurring||[]).push({id:uid(),name:nm,amount:0,day:null,variable:true,months:{}});});
  return s;
}

// Storage works both inside claude.ai (window.storage) and as a local desktop file (localStorage).
// The browser's storage, or null if the browser won't allow it (some private windows).
const LS=(()=>{try{if(typeof window!=='undefined'&&window.localStorage){window.localStorage.getItem('__probe');return window.localStorage;}}catch(e){}return null;})();
// Reads and writes saved data by name.
// In demo mode reads and writes go to this in-memory map instead, so your saved data is
// never read, overwritten or mixed with the sample household.
const MEM=new Map();
const store={
  async get(k){
    if(DEMO)return MEM.has(k)?{key:k,value:MEM.get(k)}:null;
    try{if(typeof window!=='undefined'&&window.storage&&window.storage.get)return await window.storage.get(k);}catch(e){}
    if(LS){const v=LS.getItem(k);return v==null?null:{key:k,value:v};}
    return null;
  },
  async set(k,v){
    if(DEMO){MEM.set(k,v);return {key:k,value:v};}
    try{if(typeof window!=='undefined'&&window.storage&&window.storage.set)return await window.storage.set(k,v);}catch(e){}
    if(LS){LS.setItem(k,v);return {key:k,value:v};}
    return null;
  }
};

// A message to show after loading, if the saved data couldn't be read.
let LOAD_NOTE='';
// True when the saved data came from a newer version of the app than this page (an old copy
// kept for offline use, say). Nothing is saved then, so the newer data is never written over.
let READ_ONLY=false;
// Runs once when the page opens: reads your saved data (or the older format, or the sample
// data), cleans it, saves it back, and draws the tab you were last on.
async function load(){
  let raw=null;S=null;
  if(DEMO)S=demoSeed();
  else try{const r=await store.get(KEY); if(r&&r.value){raw=r.value;S=JSON.parse(raw);}}catch(e){S=null;}
  if(raw&&(!S||typeof S!=='object')){
    // Saved data exists but can't be read. Keep an untouched copy before anything is written.
    S=null;
    const ck=KEY+':unreadable:'+Date.now();
    try{await store.set(ck,raw);}catch(e){}
    LOAD_NOTE=`Your saved data couldn't be read, so the app started with sample data. The unreadable copy was kept in this browser (storage key <code>${esc(ck)}</code>). Import your latest backup from Settings.`;
  }
  if(S&&typeof S==='object'&&dataVersion(S)>DATA_VERSION){
    READ_ONLY=true;
    LOAD_NOTE='Your data was saved by a newer version of this app, and this page is an older copy. To keep your data safe, nothing you change here will be saved. Reload the page to get the newest version.';
  }
  if(!S){
    let old=null;
    try{const r2=await store.get(OLDKEY); if(r2&&r2.value) old=JSON.parse(r2.value);}catch(e){}
    if(old){ S=migrateV2(old); }
    else { S=JSON.parse(JSON.stringify(SEED)); }
  }
  S=normalize(S);
  payoffStrategy=S.payoffStrategy;
  await save(true);
  if(!DEMO)try{if(navigator.storage&&navigator.storage.persist)navigator.storage.persist();}catch(e){}
  selIdx=curIdx();
  if(!DEMO)try{const v=localStorage.getItem('cashflow:view');if(VIEWS.includes(v))view=v;}catch(e){}
  setView(view);
  if(DEMO){document.title='Cashflow (demo)';showBanner('Demo mode: sample data only. Nothing you do here is saved. <a href="'+esc(location.pathname)+'" style="color:inherit;text-decoration:underline">Exit demo</a>','');}
  if(LOAD_NOTE){showBanner(LOAD_NOTE,'warn');LOAD_NOTE='';}
}
// ========== CREDIT CARD MATHS ==========
// The payment planned for a card in a month: the amount typed for that month, otherwise the
// card's normal payment.
function cardPayFor(c,vi){
  const key=ymKey(vi);
  const ov=c.payMonths&&c.payMonths[key];
  return ov!=null?Number(ov):paymentAt(c,vi);
}
// Cash that actually goes to this card in month vi. A payment typed for that month is
// taken as given; the normal monthly payment stops once there's nothing left to pay.
function cardCashPay(c,vi){
  const ov=c.payMonths&&c.payMonths[ymKey(vi)];
  if(ov!=null)return Number(ov);
  return Math.min(paymentAt(c,vi),balanceFor(c,vi));
}
// Card balance by month. A balance you type is an *actual* reading tied to the month you
// typed it in. Any later month is projected from the most recent actual, one month at a
// time: take off that month's payment, add interest on what's left, then add new card
// charges if this is the card your spending lands on.
//
// "2026-11" to a month index.
function balKeyIdx(k){const p=k.split('-').map(Number);return mi(p[0],(p[1]||1)-1);}
// The months this card has a typed balance for, oldest first.
function balAnchors(c){return Object.keys(c.balanceMonths||{}).filter(k=>/^\d{4}-\d{2}$/.test(k)).sort();}
// True if you typed this card's balance for that month (otherwise it is projected).
function balanceIsActual(c,vi){return !!(c.balanceMonths&&c.balanceMonths[ymKey(vi)]!=null);}
// Tracked spend that bills to a card in month vi: CC plans + card charges. This is the
// app's own "accrues to card balance" grouping (the donut's On-credit-card total).
function monthlyChargesFor(vi){return sectionSum('ccplans',vi)+sectionSum('card',vi);}
// New charges added to this card's balance in a month. Only the card chosen under "new charges
// land on" gets them, and only in months after this one.
function cardChargesFor(c,vi){
  // Spending through the current month has already hit the balance you're reading off
  // your statement, so only months still ahead add new charges on top.
  if(!S.chargeCardId||c.id!==S.chargeCardId||vi<=curIdx())return 0;
  return monthlyChargesFor(vi);
}
// Walks the roll-forward and keeps the running parts, so the projection can show its
// own arithmetic. balanceFor is just the resulting balance.
function balanceBreakdown(c,vi){
  const keys=balAnchors(c);
  let from,raw;
  if(!keys.length){from=curIdx();raw=Number(c.balance)||0;}
  else{
    const prior=keys.filter(k=>balKeyIdx(k)<=vi);
    // before the earliest reading there is nothing to project from, so hold it flat
    const use=prior.length?prior[prior.length-1]:keys[0];
    from=balKeyIdx(use);raw=Number(c.balanceMonths[use])||0;
  }
  const start=Math.max(0,raw);
  const out={from,fromBal:start,interest:0,charges:0,payments:0,months:0,bal:start};
  if(vi<=from)return out;
  const rate=(Number(c.apr)||0)/100/12;
  let bal=start;
  for(let v=from;v<vi;v++){
    // A month's payment comes off that month's balance, then interest accrues on what's
    // left and any new spending lands on top. That carry-over is the next month's balance.
    const pay=cardPayFor(c,v), after=Math.max(0,bal-pay), int=after*rate, chg=cardChargesFor(c,v);
    out.interest+=int; out.charges+=chg; out.payments+=Math.min(pay,bal); out.months++;
    bal=after+int+chg;
  }
  out.bal=bal;
  return out;
}
// A card's balance at the start of a month, before that month's payment.
function balanceFor(c,vi){return balanceBreakdown(c,vi).bal;}
// What you still owe once this month's payment goes through - and what next month builds on.
function balanceAfterPay(c,vi){return Math.max(0,balanceFor(c,vi)-cardPayFor(c,vi));}
// Total cash going to all cards in a month.
function cardPaymentTotal(vi){return (S.ccBalances||[]).reduce((s,c)=>s+cardCashPay(c,vi),0);}
// ========== SAVING AND MESSAGES ==========
// Saves S to the browser and shows a warning banner if it can't. "silent" skips the brief
// "saved" flash.
async function save(silent){
  if(READ_ONLY){showBanner('Not saved: your data was saved by a newer version of this app. Reload the page to get the newest version, then make the change again.','warn');return;}
  try{
    const r=await store.set(KEY,JSON.stringify(S));
    if(r==null){showBanner("This browser isn't keeping your data (private browsing or site data turned off). Export a backup from Settings before you close the page.",'warn');return;}
    if(!silent)flash();
  }catch(e){console.error(e);showBanner('Your last change could not be saved ('+esc(e.message||String(e))+'). Export a backup from Settings so nothing is lost.','warn');}
}
// Shows a message bar at the top of the page.
function showBanner(html,kind){const b=document.getElementById('banner');if(!b)return;b.innerHTML='<span>'+html+'</span><button class="icon-btn" data-click="hideBanner()" aria-label="Dismiss">✕</button>';b.className='banner'+(kind?' '+kind:'');b.hidden=false;}
// Hides it.
window.hideBanner=()=>{const b=document.getElementById('banner');if(b)b.hidden=true;};
// Opens a pop-up dialog with the given content. Clicking outside it closes it.
function showModal(html){closeModal();const bg=document.createElement('div');bg.className='modal-bg';bg.id='appModal';bg.innerHTML='<div class="modal">'+html+'</div>';bg.addEventListener('click',e=>{if(e.target===bg)closeModal();});document.body.appendChild(bg);}
// Closes the pop-up.
function closeModal(){const m=document.getElementById('appModal');if(m)m.remove();}
window.closeModal=closeModal;
// Briefly shows the "saved" flag.
function flash(){const f=document.getElementById('savedFlag');f.classList.add('show');setTimeout(()=>f.classList.remove('show'),1100);}

// ========== WHAT EACH BILL COSTS IN A MONTH ==========
// "2026-11" (or a full date) to a month index; null if empty.
function monthStartIdx(s){if(!s)return null;const p=String(s).split('-').map(Number);return mi(p[0],(p[1]||1)-1);}
// The dates of every payment in a Pay in 4 plan, counted from its first payment date.
function payin4Dates(it){
  if(!it.date)return [];
  const p=it.date.split('-').map(Number);
  const start=new Date(p[0],p[1]-1,p[2]);
  const cnt=Math.max(1,Number(it.count)||4), every=Number(it.every)||7;
  const out=[];
  for(let k=0;k<cnt;k++){const d=new Date(start);d.setDate(start.getDate()+k*every);out.push(d);}
  return out;
}
// Bills paid ahead (rent) are covered by the previous month's last paycheck, so month
// vi carries the bill that falls due in month vi+1.
function billVi(it,vi){return it.paidEarly?vi+1:vi;}
// An amount that changed from a month on ({'2027-03':2600}): the latest change at or before
// month vi applies, so a change made today doesn't rewrite the months before it.
function valueAt(base,from,vi){let a=Number(base)||0;const ch=from||{};Object.keys(ch).filter(k=>/^\d{4}-\d{2}$/.test(k)&&monthStartIdx(k)<=vi).sort().forEach(k=>{a=Number(ch[k])||0;});return a;}
function amountAt(it,vi){return valueAt(it.amount,it.amountFrom,vi);}
function paycheckAt(vi){return valueAt(S.paycheck,S.paycheckFrom,vi);}
function paymentAt(c,vi){return valueAt(c.payment,c.paymentFrom,vi);}
// The core calculation. For one item and one month it answers: how much does this cost
// that month, and what state is it in?
//   amt    - dollars counted that month
//   status - 'on' (counted), 'pending' (not started yet), 'done' (finished),
//            'skipped' (skipped that month), 'off' (paused)
//   est    - true when the amount is an estimate, not a figure you entered
// The rules differ by kind of item:
//   Pay in 4       - the amount times the number of its payments that fall in the month
//   recurring bill - $0 before its start month, after its last month, or if skipped.
//                    A bill that varies uses the amount typed for that month if there is
//                    one; otherwise the estimate (see the note on logged spending below)
//   one-time       - the full amount in the month of its date, $0 otherwise
//   installments and card charges - the monthly amount from the start month, for as many
//                    payments as are left; with no count, every month from the start
function evalItem(it,sect,vi){
  // Past its last month (set in the edit form, or by "this month and every month after"
  // when removing). Checked first so a paused item that has ended also counts as finished.
  const en=monthStartIdx(it.end);
  if(en!=null&&(sect==='recurring'?billVi(it,vi):vi)>en)return {amt:0,active:false,status:'done'};
  if(it.on===false)return {amt:0,active:false,status:'off'};
  // Turned off for this month only. (Recurring bills check this further down, because a
  // bill paid ahead belongs to the next month.)
  if(sect!=='recurring'&&isSkipped(it,sect,vi))return {amt:0,active:false,status:'skipped'};
  const mode=SECT[sect].mode;
  if(mode==='payin4'){
    const dates=payin4Dates(it);
    if(!dates.length)return {amt:0,active:false,status:'pending',inMonth:0};
    const {y,m}=idxToYM(vi);
    const inMonth=dates.filter(d=>d.getFullYear()===y&&d.getMonth()===m).length;
    const idxs=dates.map(d=>mi(d.getFullYear(),d.getMonth()));
    const minI=Math.min(...idxs);
    const amt=inMonth*(Number(it.amount)||0);
    const status=inMonth>0?'on':(vi<minI?'pending':'done');
    return {amt,active:inMonth>0,status,inMonth};
  }
  if(mode==='recurring'){
    const st=monthStartIdx(it.start);
    const bv=billVi(it,vi);
    if(st!=null&&bv<st)return {amt:0,active:false,status:'pending'};
    if(it.monthAdj&&it.monthAdj[ymKey(bv)]&&it.monthAdj[ymKey(bv)].skip)return {amt:0,active:false,status:'skipped'};
    const base=amountAt(it,bv);
    if(it.variable){
      const key=ymKey(bv), has=it.months&&it.months[key]!=null;
      if(has)return {amt:Number(it.months[key]),active:true,status:'on',est:false};
      // Logged spending: the estimate is still counted until the month is over (you'll
      // likely spend at least that), then what you actually logged is the figure.
      const spent=Number(it.spent&&it.spent[key])||0;
      if(spent>0){const past=bv<curIdx();return {amt:past?spent:Math.max(base,spent),active:true,status:'on',est:!past&&spent<base,spent};}
      return {amt:base,active:true,status:'on',est:true,spent:0};
    }
    return {amt:base,active:true,status:'on'};
  }
  if(mode==='oncecash'){
    const st=parseStart(it.date);
    if(st==null)return {amt:0,active:false,status:'pending'};
    if(vi<st)return {amt:0,active:false,status:'pending'};
    if(vi===st)return {amt:Number(it.amount)||0,active:true,status:'on'};
    return {amt:0,active:false,status:'done'};
  }
  const amt=Number(it.amount)||0;
  const hasLeft=it.left!==''&&it.left!=null&&!isNaN(Number(it.left));
  const start=parseStart(it.date);
  if(!hasLeft){
    if(start!=null&&vi<start)return {amt:0,active:false,status:'pending'};
    return {amt,active:true,status:'on'};
  }
  const left=Number(it.left);
  if(start==null)return {amt,active:true,status:'on'};
  if(vi<start)return {amt:0,active:false,status:'pending'};
  if(vi<=start+left-1)return {amt,active:true,status:'on',leftAt:left-(vi-start)};
  return {amt:0,active:false,status:'done'};
}
// Turning an item off for one month is saved on the item as monthAdj['2026-11']={skip:true}.
// skipKey is the month that entry is filed under; isSkipped says whether it is set.
function skipKey(it,sect,vi){return ymKey(sect==='recurring'?billVi(it,vi):vi);}
function isSkipped(it,sect,vi){const a=it.monthAdj&&it.monthAdj[skipKey(it,sect,vi)];return !!(a&&a.skip);}
// True for an item that only happens once, so "this month only" has no meaning for it.
function isOneTime(it,sect){return sect==='oneoff'||(sect==='card'&&(it.kind==='once'||(it.kind==null&&Number(it.left)===1)));}
// Total for one list in a month.
function sectionSum(sect,vi){return S[sect].reduce((s,it)=>s+evalItem(it,sect,vi).amt,0);}

// Cash that leaves checking in a month.
function cashOut(vi){return sectionSum('recurring',vi)+sectionSum('affirm',vi)+sectionSum('payin4',vi)+sectionSum('oneoff',vi)+cardPaymentTotal(vi);}
// ========== DRAWING THE PAGE ==========
// Redraws the header and whichever tab is showing. Called after every change.
function render(){
  renderHeader();
  renderIncomeBox();
  if(view==='home'){renderHome();renderCards();renderProjection();renderDonut();}
  else if(view==='bills')renderSections();
  else if(view==='cards'){renderCardBalances();renderSections();}
  else if(view==='calendar')renderCalendar();
  else if(view==='goals')renderGoals();
  else renderSettings();
}
// Fills in the Pay & income boxes in Settings for the month being viewed.
function renderIncomeBox(){
  const key=ymKey(selIdx),{y,m}=idxToYM(selIdx);
  const has=S.incomeMonths&&S.incomeMonths[key]!=null;
  document.getElementById('incOvLbl').textContent=MONL[m]+' '+y+' take-home';
  const ovEl=document.getElementById('incOverride');
  if(document.activeElement!==ovEl)ovEl.value=has?S.incomeMonths[key]:'';
  const n=paydaysIn(selIdx).length, per=carriedPerCheck(selIdx), base=per*n;
  ovEl.placeholder=base?String(Math.round(base)):'0';
  const payEl=document.getElementById('paycheck');
  if(document.activeElement!==payEl)payEl.value=paycheckAt(selIdx)||'';
  // The next few paydays, so you can see they're right (moved ones say why).
  const nexts=[];let pn=todayNum()-1;
  for(let i=0;i<4;i++){pn=nextPayday(pn);if(pn==null)break;const t=dayNumToDate(pn),moved=((pn-isoDayNum(PAY_CYCLE_START))%PAY_EVERY+PAY_EVERY)%PAY_EVERY!==0;nexts.push(MON[t.m]+' '+t.d+(moved?' (moved up for a bank holiday)':''));}
  document.getElementById('payNext').textContent=`Paid every other Friday; a payday on a bank holiday is paid the business day before. Next: ${nexts.join(', ')}.`;
  document.getElementById('incMonthly').textContent=`${MONL[m]}: ${n} payday${n===1?'':'s'} · ${fmt0(incomeFor(selIdx))}${has?' (entered)':' (estimated)'}. Use the month arrows at the top to enter other months.`;
  document.getElementById('incCarry').textContent=Object.keys(S.incomeMonths||{}).length
    ?`Months you haven't entered use ${fmt(per)} per paycheck, carried from your latest entered month.`
    :`Months use your paycheck amount times the paydays in that month. A paycheck change applies from ${MONL[m]} on.`;
}
// Switches tabs and remembers the choice for next time.
window.setView=v=>{
  if(!VIEWS.includes(v))v='home';
  view=v;
  document.querySelectorAll('#viewsw button').forEach(b=>b.classList.toggle('active',b.dataset.view===v));
  VIEWS.forEach(x=>document.getElementById(x+'View').classList.toggle('active',x===v));
  if(!DEMO)try{localStorage.setItem('cashflow:view',v);}catch(e){}
  render();
};
// Fills in the checking balance, the last backup date and the "undo last import" button in
// Settings.
function renderSettings(){
  const ci=document.getElementById('chkAmt'),cd=document.getElementById('chkDate');
  if(document.activeElement!==ci)ci.value=S.checking.amount==null?'':S.checking.amount;
  if(document.activeElement!==cd)cd.value=S.checking.date||'';
  const age=backupAge();
  document.getElementById('backupInfo').textContent=age==null?'No backup exported yet.':`Last backup ${age<=0?'today':age+' day'+(age===1?'':'s')+' ago'} (${S.lastExport}).`;
  Promise.resolve(store.get(PREV_KEY)).then(r=>{
    let p=null;try{p=r&&r.value?JSON.parse(r.value):null;}catch(e){}
    const b=document.getElementById('restoreBtn');b.hidden=!(p&&p.data);
    if(p&&p.data)b.textContent='Undo last import (restore data from '+p.at+')';
  }).catch(()=>{});
}
// Days since your last backup export; null if you never exported one.
function backupAge(){return S.lastExport?todayNum()-isoDayNum(S.lastExport):null;}

// ========== WHAT IS DUE ON WHICH DAY ==========
// The day of the month an item falls on: a bill's due day (or the day it was moved to that
// month), a Pay in 4 plan's first payment that month, or the day from an item's date. null
// means no fixed day.
function dayOf(it,sect,vi){
  if(sect==='recurring'){
    const adj=it.monthAdj&&it.monthAdj[ymKey(billVi(it,vi!=null?vi:selIdx))];
    if(adj&&adj.day)return Number(adj.day);
    return it.day==null?null:Number(it.day);
  }
  if(sect==='payin4'){
    const {y,m}=idxToYM(vi!=null?vi:selIdx);
    const days=payin4Dates(it).filter(d=>d.getFullYear()===y&&d.getMonth()===m).map(d=>d.getDate());
    return days.length?Math.min(...days):null;
  }
  if(it.date){return Number(it.date.split('-')[2]);}
  return null;
}
// The day a card's payment is due in a month: the day moved to for that month if there is
// one, otherwise its normal due day. null means no due day is set.
function cardDueDay(c,vi){
  const k=ymKey(vi!=null?vi:selIdx);
  if(c.dueMonths&&Object.prototype.hasOwnProperty.call(c.dueMonths,k))return Number(c.dueMonths[k]);
  return c.dueDay==null?null:Number(c.dueDay);
}
// While autoPayDay works out a date it reads the month without that card's payment
// (autoSkip) and with every other card on its due day (autoBusy), so it never calls itself.
let autoBusy=false,autoSkip=null;
// The day a card set to "pay on payday" is paid in a month: the last payday on or before
// the due day (from today on), so the payment is as late as a paycheck allows and goes to
// the card the day that money arrives instead of sitting in checking. Only if paying the
// whole planned amount there keeps checking at $0 or more at the end of every pay window
// left in the month (bills, other payments and spending included; see checkEnds). Paying
// later never lowers any day's balance, so if no earlier payday fits either, the payment
// stays on the due day, where the usual "short" warning shows. A day typed for this month
// on the Cards tab always wins.
function autoPayDay(c,vi,amt,due){
  if(due==null||(c.dueMonths&&Object.prototype.hasOwnProperty.call(c.dueMonths,ymKey(vi))))return due;
  let ends;
  autoBusy=true;autoSkip=c.id;
  try{ends=checkEnds(vi);}finally{autoBusy=false;autoSkip=null;}
  if(!ends)return due;
  const {y,m}=idxToYM(vi),dueN=dayNum(y,m,due),t=todayNum();
  let j=-1;
  ends.checks.forEach((x,k)=>{if(x.start<=dueN&&x.start>=t)j=k;});
  if(j<0)return due;
  return ends.checks.slice(j).every(k=>k.bal-amt>=0)?ends.checks[j].day:due;
}
// Everything that takes cash out of checking in a month, as one flat list of name, amount
// and day. Card charges are left out; each card's payment appears on its due day instead.
// A bill marked "paid from the previous month's last paycheck" (rent) is listed on that
// last payday and named with the date it is really due, e.g. "Rent (Dec 1)".
// Home, the Calendar and the checking projection all read from this list.
function calItems(vi){
  if(vi==null)vi=selIdx;
  const out=[],{y,m}=idxToYM(vi),last=daysInMonth(vi);
  // A due day past the end of a short month lands on that month's last day.
  const clampDay=d=>d==null?null:Math.min(d,last);
  // Calendar and paycheck coverage follow cash: card spending stays out, and what
  // appears instead is the payment that actually leaves checking.
  SECTKEYS.filter(sect=>sect!=='ccplans'&&sect!=='card').forEach(sect=>{(S[sect]||[]).forEach(it=>{
    if(it.on===false)return;
    if(SECT[sect].mode==='payin4'){
      if(evalItem(it,sect,vi).status!=='on')return;
      payin4Dates(it).forEach(dt=>{if(dt.getFullYear()===y&&dt.getMonth()===m)out.push({sect,id:it.id,name:it.name,amount:Number(it.amount)||0,day:dt.getDate(),variable:false,est:false});});
      return;
    }
    const ev=evalItem(it,sect,vi);
    if(ev.status!=='on'||ev.amt<=0)return;
    const base={sect,id:it.id,amount:ev.amt,variable:!!it.variable,est:!!ev.est,spent:ev.spent||0,bought:it.src==='chase'};
    if(sect==='recurring'&&it.paidEarly){
      const pays=paydaysIn(vi),due=dayOf(it,sect,vi),nm=MON[idxToYM(vi+1).m],dd=due==null?null:Math.min(due,daysInMonth(vi+1));
      out.push(Object.assign(base,{name:it.name+(dd?` (${nm} ${dd})`:` (${nm})`),day:pays.length?pays[pays.length-1]:clampDay(due)}));
      return;
    }
    out.push(Object.assign(base,{name:it.name,day:clampDay(dayOf(it,sect,vi))}));
  });});
  (S.ccBalances||[]).forEach(c=>{
    const amt=cardCashPay(c,vi);
    if(amt<=0||c.id===autoSkip)return;
    const due=clampDay(cardDueDay(c,vi)),day=c.autoPay&&!autoBusy?autoPayDay(c,vi,amt,due):due;
    out.push({sect:'cardpay',id:c.id,name:c.name+' payment',amount:amt,day,variable:false,est:false,
      dueTag:day!==due&&due!=null?`auto · due ${MON[m]} ${due}`:''});
  });
  // Bills a bank statement showed as paid: when, so the checking projection doesn't take them
  // out again.
  const paid=S.paid||{};
  out.forEach(i=>{const k=occKey(i,vi);if(Object.prototype.hasOwnProperty.call(paid,k)){i.paidOn=paid[k];i.dueTag=(i.dueTag?i.dueTag+' · ':'')+'paid '+fmtDay(isoDayNum(paid[k]));}});
  return out;
}
// The key for one bill in one month, e.g. "recurring|x1a2b3c|2027-01". Pay in 4 can have
// two payments in a month, so its key also has the day.
function occKey(i,vi){return i.sect+'|'+i.id+'|'+ymKey(vi)+(i.sect==='payin4'&&i.day!=null?'-'+String(i.day).padStart(2,'0'):'');}
// Each paycheck covers the bills due from that payday until the next one. That
// window usually runs 14 days, so the last check of a month covers early next-month bills
// (e.g. the Sep 18 check pays Oct 1 rent) — hence pooling two months of items.
function paycheckPeriods(vi){
  const {y,m}=idxToYM(vi),e=payEvery(),amt=paycheckFor(vi);
  const pool=[];
  [vi,vi+1].forEach(v=>{
    const ym=idxToYM(v);
    calItems(v).forEach(i=>{if(i.day!=null)pool.push({sect:i.sect,id:i.id,name:i.name,amount:i.amount,est:i.est,dueTag:i.dueTag,day:i.day,vi:v,n:dayNum(ym.y,ym.m,i.day)});});
  });
  return paydaysIn(vi).map(d=>{
    const start=dayNum(y,m,d),end=nextPayday(start)||start+e;
    const items=pool.filter(i=>i.n>=start&&i.n<end).sort((a,b)=>a.n-b.n||b.amount-a.amount);
    const total=items.reduce((s,i)=>s+i.amount,0);
    return {day:d,vi,start,end,items,total,left:amt-total};
  });
}
// The spending that falls to each of a month's paychecks. Purchases logged against a budget
// with no due day (Discretionary, groceries) count on their date, against the check whose
// window holds it; spending logged earlier without detail counts on the 1st. The part of the
// month's budget not spent yet is held back, evenly, from the checks whose window hasn't
// ended (the last check if none). Other items with no date are held back the same way.
// Returns each check's total and the dated amounts behind it ({n, amt, held}).
function checkSpending(vi,periods){
  const spend=periods.map(()=>0),events=[];
  const into=(n,amt)=>{const j=periods.findIndex(p=>n>=p.start&&n<p.end);if(j>=0&&amt){spend[j]+=amt;events.push({n,amt});}};
  let rest=0;
  // the last check's window runs into next month, so next month's early purchases count too
  [vi,vi+1].forEach(v=>calItems(v).forEach(i=>{
    if(i.day!=null)return;
    const it=i.sect==='recurring'?(S.recurring||[]).find(x=>x.id===i.id):null;
    let spent=0;
    if(it&&it.variable){
      const k=ymKey(billVi(it,v));
      discRows(it,k).forEach(r=>{const a=Number(r.amount)||0;spent+=a;into(isoDayNum(r.date),a);});
      const e=discEarlier(it,k);spent+=e;into(isoDayNum(k+'-01'),e);
    }
    if(v===vi)rest+=Math.max(0,i.amount-spent);
  }));
  const t=todayNum(),open=periods.map((p,j)=>j).filter(j=>periods[j].end>t),take=open.length?open:[periods.length-1];
  if(rest>0)take.forEach(j=>{const a=rest/take.length;spend[j]+=a;events.push({n:periods[j].start,end:periods[j].end,amt:a,held:true});});
  return {spend,events};
}
// Checking at the end of each of a month's paycheck windows, after every bill (rent paid
// ahead and card payments included) and spending. Starts from the checking balance you
// entered, so money carried over between checks counts; without one (or for a month before
// it) it starts from $0 at the month's first paycheck. One number per check, so the Calendar
// and the Cards tab can't disagree.
function checkEnds(vi){
  const periods=paycheckPeriods(vi);
  if(!periods.length)return null;
  const own=checkSpending(vi,periods);
  const rb=runningBalance(periods[periods.length-1].end);
  const checks=periods.map((p,j)=>({day:p.day,vi:p.vi,start:p.start,end:p.end,items:p.items,total:p.total,spend:own.spend[j]}));
  if(rb&&rb.start<periods[0].end){
    // spending from the balance's date on, in every month up to this one (a month's last
    // window reaches into the next, so start a month early)
    const a=dayNumToDate(rb.start),ev=[];
    for(let v=mi(a.y,a.m)-1;v<=vi;v++){
      const ps=v===vi?periods:paycheckPeriods(v);
      if(!ps.length)continue;
      (v===vi?own:checkSpending(v,ps)).events.forEach(e=>{
        // a month before the balance's month is over: its budget is taken as already spent
        // and in the balance, so only purchases logged after the balance's date count
        if(e.held&&v<mi(a.y,a.m))return;
        // budget held back for a window that was still open on the balance's date is still to come
        const n=e.held&&e.n<=rb.start?(e.end-1>rb.start?rb.start+1:e.n):e.n;
        if(n>rb.start)ev.push({n,amt:e.amt});
      });
    }
    const spentBy=n=>ev.reduce((t,e)=>t+(e.n<=n?e.amt:0),0);
    checks.forEach(c=>{c.carry=rb.at(c.start-1)-spentBy(c.start-1);c.bal=rb.at(c.end-1)-spentBy(c.end-1);});
    return {checks,fromChecking:true};
  }
  let bal=0;
  checks.forEach(c=>{bal+=paycheckFor(c.vi)-c.total-c.spend;c.bal=bal;});
  return {checks,fromChecking:false};
}
// For each check, how much of what's left must stay put for what later checks in the month
// still have to pay (a card payment on a later payday, rent paid ahead), and how much is
// really free: the lowest end-of-window balance from that check on. by is the day of that
// low point and at the index of the check it falls in. keep is 0 when nothing later needs it.
function keepFor(ends){
  return ends.checks.map((x,j)=>{
    let at=j;
    ends.checks.forEach((k,i)=>{if(i>j&&k.bal<ends.checks[at].bal)at=i;});
    const low=ends.checks[at];
    return {keep:Math.max(0,x.bal-low.bal),free:Math.max(0,low.bal),by:low.end-1,at};
  });
}
// The line under a paycheck that says how much of it to save for a later paycheck that can't
// cover its own bills, in plain words. When it's the very next paycheck, the hover text
// shows the sums: what that paycheck brings against what's due before the one after it.
function saveLine(ends,kp,j){
  const n=ends.checks[kp.at],when=`${MON[idxToYM(n.vi).m]} ${n.day}`,owed=n.total+n.spend;
  const tip=kp.at===j+1
    ?`Your ${when} paycheck brings ${fmt0(paycheckFor(n.vi))}, but ${fmt0(owed)} is due from ${when} to ${fmtDay(n.end-1)} (bills plus spending). Leave ${fmt0(kp.keep)} of this paycheck in checking to cover the gap.`
    :`The paychecks after this one won't cover everything due through ${fmtDay(kp.by)} on their own. Leave ${fmt0(kp.keep)} of this paycheck in checking to cover the gap.`;
  return `<div class="pcbal" title="${tip}"><span>Leave ${fmt0(kp.keep)} of this in checking: the ${when} paycheck needs it</span></div>`;
}
// How much is safe to pay a card in a month: what that month's paychecks leave after every
// bill, other cards' payments and spending, so the cushion already in checking is never
// spent on the card. It is also capped so checking never goes below $0 on any day (the
// lowest end-of-window balance from checkEnds).
//   left: what the month adds to checking after everything, planned payments included
//   state: 'short' - some day goes below $0; 'over' - the plan eats into the cushion;
//          'ok' - the plan fits and what is left adds to the cushion
function cardSafePay(c,vi){
  const ce=checkEnds(vi);
  if(!ce)return null;
  const low=ce.checks.reduce((m,x)=>x.bal<m.bal?x:m);
  const left=ce.checks.reduce((t,x)=>t+paycheckFor(x.vi)-x.total-x.spend,0);
  const planned=cardCashPay(c,vi);
  return {planned,left,safe:Math.max(0,planned+Math.min(left,low.bal)),low:low.bal,lowEnd:low.end-1,
    state:low.bal<-0.005?'short':left<-0.005?'over':'ok'};
}
// The one-line verdict on a card's plan, shared by the Cards tab and the Calendar.
function safeNote(a){
  if(a.state==='short')return `too much: checking runs out by ${fmtDay(a.lowEnd)} · lower it to ${fmt0(a.safe)}`;
  if(a.state==='over')return `${fmt0(-a.left)} too much · lower it to ${fmt0(a.safe)}`;
  // the room left: what the month frees up, but never more than keeps every day at $0 or more
  const more=a.safe-a.planned;
  return more>=0.5?`you can add up to ${fmt0(more)} more`:"that's the most you can pay";
}
// Cards with a balance in a month, in payoff order: highest APR first (avalanche) or
// smallest balance first (snowball). The first is the one spare money goes to.
function rankCards(vi){
  const bal=c=>balanceFor(c,vi);
  return (S.ccBalances||[]).filter(c=>bal(c)>0).sort((a,b)=>payoffStrategy==='snowball'
    ?bal(a)-bal(b)
    :(Number(b.apr)||0)-(Number(a.apr)||0));
}
// ---------- Running checking balance ----------
// Starts from the balance you entered and walks forward a day at a time: paychecks in,
// dated bills out. Spending with no due day isn't guessed at.
// Things dated on the balance date itself are treated as already posted.
function runningBalance(untilN){
  if(!S.checking||S.checking.amount==null||!S.checking.date)return null;
  const start=isoDayNum(S.checking.date), end=Math.max(untilN||0,start+1);
  const ev={},add=(n,o)=>{if(n>start&&n<=end)(ev[n]=ev[n]||[]).push(o);};
  const a=dayNumToDate(start),b=dayNumToDate(end);
  for(let vi=mi(a.y,a.m);vi<=mi(b.y,b.m);vi++){
    const {y,m}=idxToYM(vi);
    paydaysIn(vi).forEach(dd=>add(dayNum(y,m,dd),{kind:'pay',amount:paycheckFor(vi)}));
    // Purchases imported from a bank statement already happened, so they are not bills to come.
    // A bill the statement showed as paid counts on the day it was paid: if that is on or before
    // the balance's date, it's already in the balance.
    calItems(vi).forEach(i=>{if(i.day!=null&&!i.bought)add(i.paidOn?isoDayNum(i.paidOn):dayNum(y,m,i.day),Object.assign({kind:'bill'},i));});
  }
  let bal=Number(S.checking.amount);const daily=[{n:start,bal}];
  for(let n=start+1;n<=end;n++){(ev[n]||[]).forEach(e=>{bal+=e.kind==='pay'?e.amount:-e.amount;});daily.push({n,bal});}
  return {start,end,daily,at(n){if(n<=start)return daily[0].bal;return (daily[n-start]||daily[daily.length-1]).bal;}};
}
// The first payday after a given day (looks up to 60 days ahead).
function nextPayday(afterN){for(let n=afterN+1;n<=afterN+60;n++){const t=dayNumToDate(n);if(isPayday(t.y,t.m,t.d))return n;}return null;}
// Saves the checking balance typed on Home, dated today.
window.setChecking=()=>{const el=document.getElementById('homeBal');const v=el?el.value.trim():'';if(v===''||!isFinite(Number(v))){if(el)el.classList.add('invalid');return;}S.checking={amount:Number(v),date:todayISO()};save();render();};
// Dated items due between two days, soonest first.
function upcomingBills(fromN,toN){
  const out=[],a=dayNumToDate(fromN),b=dayNumToDate(toN);
  for(let vi=mi(a.y,a.m);vi<=mi(b.y,b.m);vi++){const {y,m}=idxToYM(vi);calItems(vi).forEach(i=>{if(i.day==null||i.bought||i.paidOn)return;const n=dayNum(y,m,i.day);if(n>=fromN&&n<=toN)out.push(Object.assign({n},i));});}
  return out.sort((x,z)=>x.n-z.n||z.amount-x.amount);
}
// ========== HOME TAB ==========
// One line in a list of bills: optional date, colored dot, name, amount.
function billRow(i,dateTxt){
  return `<div class="dit"><span class="nm">${dateTxt?`<span class="pcdt">${dateTxt}</span>`:''}<span class="pd" style="background:${META[i.sect].col}"></span><span class="nmx">${esc(i.name)}${i.est?'<span class="est">est</span>':''}${i.dueTag?`<span class="est">${esc(i.dueTag)}</span>`:''}</span></span><span class="vl">${fmt(i.amount)}</span></div>`;
}
// When you're short, show the biggest costs behind it.
function whyShort(items,when){
  if(!items.length)return '';
  const rows=[...items].sort((a,b)=>b.amount-a.amount).slice(0,3).map(i=>`<div class="budrow"><span>${esc(i.name)}${i.sect==='oneoff'?'<span class="est">one-time</span>':''}${i.n?` <span class="pcdt">${fmtDay(i.n)}</span>`:''}</span><span class="mono">${fmt0(i.amount)}</span></div>`);
  return `<div class="bud"><div class="hero-lab">Why you're short</div><div class="budhint" style="margin-top:4px">Biggest costs ${when}:</div>${rows.join('')}</div>`;
}
// The day in the 30 from day `from` that checking gets closest to $0: {n, v}. The first such
// day if there are several.
function lowPoint(rb,from){let low={n:from,v:rb.at(from)};for(let n=from+1;n<=from+30;n++)if(rb.at(n)<low.v-0.004)low={n,v:rb.at(n)};return low;}
// Budget vs. actual: what you've logged in month vi against each everyday budget. Used on
// Home and after a statement import.
function budgetRows(vi){
  const k=ymKey(vi);
  return (S.recurring||[]).filter(it=>it.on!==false&&it.variable&&it.day==null&&amountAt(it,vi)>0).map(it=>{
    const b=amountAt(it,vi),sp=Number(it.spent&&it.spent[k])||0,over=sp>b;
    return `<div class="budrow"><span>${esc(it.name)}</span><span class="mono${over?' warnt':''}">${fmt0(sp)} of ${fmt0(b)}${over?' · over by '+fmt0(sp-b):''}</span></div><div class="budbar"><i class="${over?'over':''}" style="width:${Math.min(100,sp/b*100)}%"></i></div>`;
  }).join('');
}
// Draws Home:
//   - Safe to spend: the projected checking balance on the day before your next payday.
//     With no checking balance entered, it shows this month's take-home minus cash out.
//   - "Why you're short" when that number is negative.
//   - Budget lines: what you've logged against each everyday budget this month.
//   - Notes: card payments left out because they have no due day, and a backup reminder.
//   - Bills due in the next 14 days.
function renderHome(){
  const el=document.getElementById('home');
  const tNow=todayNum(),cur=curIdx(),np=nextPayday(tNow);
  const rb=runningBalance(tNow+50);
  let main;
  if(rb){
    // Safe to spend = what's left in checking the day before your next paycheck.
    const end=np?np-1:tNow+14,now=rb.at(tNow),left=rb.at(end),stale=S.checking.date!==todayISO();
    const low=lowPoint(rb,tNow);
    main=`<div class="hero-lab">Safe to spend until ${np?fmtDay(np):'payday'}</div>
      <div class="hero-num${left<0?' neg':''}">${left<0?'Short '+fmt0(-left):fmt0(left)}</div>
      <div class="hero-sub">${now-left>0.5?`${fmt0(now)} in checking, minus ${fmt0(now-left)} in bills due before payday.`:'No bills due before payday.'} Groceries, gas and other day-to-day spending come out of this.</div>
      <div class="hero-sub">Lowest point in the next 30 days: <strong class="${low.v<0?'warnt':''}">${low.v<0?'short '+fmt0(-low.v):fmt0(low.v)}</strong> on ${low.n===tNow?'today':fmtDay(low.n)}, before day-to-day spending.</div>
      ${stale?`<div class="hero-meta">Based on your ${fmtDay(rb.start)} balance. <button class="lnk" data-click="setView('settings')">Update it</button></div>`:''}`;
    if(left<0)main+=whyShort(upcomingBills(tNow+1,end),'before payday');
  }else{
    const left=incomeFor(cur)-cashOut(cur);
    main=`<div class="hero-lab">Left in ${MONL[idxToYM(cur).m]} after everything clears</div>
      <div class="hero-num${left<0?' neg':''}">${fmt0(left)}</div>
      <div class="hero-sub">Add today's checking balance to see what's safe to spend until payday.</div>
      <div class="formrow" style="margin-top:8px"><label>Checking balance today $<span style="display:flex;gap:8px"><input id="homeBal" class="mono" type="number" inputmode="decimal" placeholder="0.00"><button class="btn" data-click="setChecking()">Save</button></span></label></div>`;
    if(left<0)main+=whyShort(calItems(cur),'this month');
  }
  const notes=[];
  const bud=budgetRows(cur);
  const budget=bud?`<div class="bud"><div class="hero-lab">${MONL[idxToYM(cur).m]} budget</div>${bud}<div class="budhint">Use + Log to count spending against a budget.</div></div>`:'';
  const noDue=(S.ccBalances||[]).reduce((t,c)=>t+(cardDueDay(c,cur)==null?cardCashPay(c,cur):0),0);
  if(rb&&noDue>0)notes.push(`<span class="warnt">Not counted:</span> ${fmt0(noDue)} in card payments with no due day. <button class="lnk" data-click="setView('cards')">Set due days</button>`);
  const age=backupAge();
  if(age==null||age>14)notes.push(`<span class="warnt">${age==null?'No backup yet.':'Last backup '+age+' days ago.'}</span> <button class="lnk" data-click="doExport()">Export now</button>`);
  const up=upcomingBills(tNow,tNow+14);
  const side=up.length?up.slice(0,7).map(i=>billRow(i,i.n===tNow?'Today':fmtDay(i.n))).join('')+(up.length>7?`<div class="note-block">+ ${up.length-7} more in the Calendar</div>`:''):'<div class="empty">Nothing due in the next 14 days.</div>';
  el.innerHTML=`<div class="hero-grid"><div class="hero-main">${main}${budget}<div class="hero-notes">${notes.map(n=>`<div>${n}</div>`).join('')}</div></div>
    <div class="hero-side"><div class="hero-lab">Due in the next 14 days</div>${side}</div></div>`;
}

// ========== GOALS ==========
// Your goals, in your order, on the Goals tab. Two kinds:
//   card - pay a card off by a month with its monthly payments. Its payments are already in
//          your plan, so it runs alongside everything else. If the plan finishes late, it says
//          how much more per paycheck finishes it on time.
//   save - save an amount by a month (a move, a cushion, or the money to pay a card off in one
//          payment). Savings goals take turns in your order: one starts getting money once the
//          savings goal before it reaches its month; goals with the same month share paychecks.
// The last line compares what the goals need per paycheck with what your paychecks free up
// after every bill, card payment and spending (the same figures as Paycheck coverage).
let goalsEditing=false;
// Day number of the last day of a "YYYY-MM" month.
function monthEndNum(by){const p=by.split('-').map(Number);return dayNum(p[0],p[1],0);}
// Paydays from day a to day b, both included, as day numbers.
function paydaysBetween(a,b){const out=[];for(let n=a;n<=b;n++){const t=dayNumToDate(n);if(isPayday(t.y,t.m,t.d))out.push(n);}return out;}
// A card goal: when the plan pays it off, and if that is after the goal's month, the extra a
// month (and per paycheck) that finishes it on time.
function cardGoal(g,c,cur,tNow){
  if(balanceFor(c,cur)<=0)return {state:'paid'};
  const po=payoffPlan(c,cur,0);
  if(!g.by)return {state:po.state==='ok'?'nodate':'never',v:po.v};
  const target=monthStartIdx(g.by);
  if(po.state==='ok'&&po.v<=target)return {state:'ok',v:po.v};
  if(target<cur)return {state:'passed',v:po.state==='ok'?po.v:null};
  // smallest extra a month that pays it off by the target month
  let lo=0,hi=Math.max(100,balanceFor(c,cur)*2);
  const fits=x=>{const r=payoffPlan(c,cur,0,x);return r.state==='ok'&&r.v<=target;};
  if(!fits(hi))return {state:'late',v:po.state==='ok'?po.v:null};
  for(let i=0;i<40;i++){const mid=(lo+hi)/2;if(fits(mid))hi=mid;else lo=mid;}
  const checks=paydaysBetween(tNow,monthEndNum(g.by)).length;
  return {state:'late',v:po.state==='ok'?po.v:null,extra:hi,perCheck:checks?hi*(target-cur+1)/checks:null,checks};
}
// Works out every goal, in your order, and the paycheck check at the end.
function goalPlan(){
  const cur=curIdx(),tNow=todayNum(),np=nextPayday(tNow-1);
  const saves=[];
  const rows=(S.goals||[]).map(g=>{
    const c=g.cardId?(S.ccBalances||[]).find(x=>x.id===g.cardId):null;
    if(g.kind==='card'){
      if(!c)return {g,state:'nocard'};
      return Object.assign({g,c,name:'Pay off '+c.name},cardGoal(g,c,cur,tNow));
    }
    const r={g,c,name:g.name||'Savings goal'};
    // saving to pay a card off in one payment: the target is its balance by then, unless typed
    r.target=g.amount>0?g.amount:(c&&g.by?balanceFor(c,monthStartIdx(g.by)):0);
    r.left=Math.max(0,r.target-g.saved);
    if(!g.by){r.state='nodate';return r;}
    if(r.target>0&&r.left<0.5){r.state='done';saves.push(g);return r;}
    if(r.target<=0){r.state='noamount';return r;}
    const end=monthEndNum(g.by);
    if(end<tNow){r.state='passed';return r;}
    // starts once the last earlier-dated savings goal before it in your list reaches its month
    let start=tNow;
    saves.forEach(p=>{if(p.by&&p.by<g.by)start=Math.max(start,monthEndNum(p.by)+1);});
    saves.push(g);
    const pays=paydaysBetween(start,end);
    r.start=start;r.checks=pays.length;r.first=pays[0];r.last=pays[pays.length-1];
    if(!pays.length){r.state='nochecks';return r;}
    r.state='ok';r.perCheck=r.left/pays.length;
    r.now=np!=null&&np>=start&&np<=end;
    return r;
  });
  // What paychecks free up after bills, card payments and spending, this month and the next two.
  let sum=0,n=0;
  for(let v=cur;v<cur+3;v++){const ce=checkEnds(v);if(!ce)continue;ce.checks.forEach(x=>{sum+=paycheckFor(x.vi)-x.total-x.spend;n++;});}
  const need=rows.reduce((t,r)=>t+(r.state==='ok'&&r.now?r.perCheck:0)+(r.state==='late'&&r.perCheck?r.perCheck:0),0);
  return {rows,free:n?sum/n:null,need,from:cur,to:cur+2,np};
}
// Month index to "Mar 2027".
function monLabel(v){const {y,m}=idxToYM(v);return MON[m]+' '+y;}
function byLabel(by){return by?monLabel(monthStartIdx(by)):'';}
// The Goals tab.
function renderGoals(){
  const el=document.getElementById('goals');if(!el)return;
  if(goalsEditing){el.innerHTML=goalsEditHTML();return;}
  const gp=goalPlan();
  if(!gp.rows.length){
    el.innerHTML=`<h2>Goals</h2><p class="ph">Add what you're working toward: paying off a card by a month, or saving an amount by a month. Each one shows whether you're on track and what it needs per paycheck.</p><div style="margin-top:10px"><button class="btn sm" data-click="goalEdit(true)">+ Add a goal</button></div>`;
    return;
  }
  const rows=gp.rows.map((r,i)=>{
    const g=r.g;let tag='',sub='';
    if(r.state==='nocard'){tag='<span class="warnt">pick a card</span>';sub='The card for this goal is no longer on the Cards tab.';}
    else if(g.kind==='card'){
      const fin=r.v!=null?monLabel(r.v):null;
      if(r.state==='paid'){tag='<span class="okt">● Paid off</span>';}
      else if(r.state==='ok'){tag='<span class="okt">● On track</span>';sub=`Your planned payments finish it in ${fin}.`;}
      else if(r.state==='nodate'){sub=`Your planned payments finish it in ${fin}. Add a month to track it.`;}
      else if(r.state==='never'){tag='<span class="warnt">● Not finishing</span>';sub='Your planned payments never pay it off. Raise the payment on the Cards tab.';}
      else if(r.state==='passed'){tag='<span class="warnt">● Date passed</span>';sub=fin?`Your planned payments finish it in ${fin}.`:'Your planned payments never pay it off.';}
      else{tag='<span class="warnt">● Late</span>';sub=(fin?`Your planned payments finish it in ${fin}.`:'Your planned payments never pay it off.')+(r.perCheck?` Add about ${fmt0(r.perCheck)} per paycheck (${fmt0(r.extra)} a month) to finish by ${byLabel(g.by)}.`:` Raise the payment on the Cards tab to finish by ${byLabel(g.by)}.`);}
    }else{
      const prog=r.target>0?`${fmt0(g.saved)} of ${fmt0(r.target)}`:'';
      if(r.state==='done'){tag='<span class="okt">● Saved</span>';sub=prog;}
      else if(r.state==='nodate'){tag=prog;sub='Add a month to see what it needs per paycheck.';}
      else if(r.state==='noamount'){sub=r.c?`${esc(r.c.name)} is projected to be paid off by then.`:'Add an amount to see what it needs per paycheck.';}
      else if(r.state==='passed'){tag=`<span class="warnt">● Date passed</span>`;sub=prog+(r.left>0?` · ${fmt0(r.left)} to go`:'');}
      else if(r.state==='nochecks'){tag=prog;sub=`<span class="warnt">No paychecks left before the end of ${byLabel(g.by)}.</span>`;}
      else{
        tag=prog;
        const when=r.start>todayNum()?`starts ${fmtDay(r.first)}, `:'';
        sub=`Needs ${fmt0(r.perCheck)} per paycheck · ${when}${r.checks} paycheck${r.checks===1?'':'s'} through ${fmtDay(r.last)}`;
        if(r.c&&!(g.amount>0))sub+=` · target is ${esc(r.c.name)}'s projected balance then`;
      }
    }
    const title=g.kind==='card'?esc(r.name||'Pay off a card')+(g.by?' by '+byLabel(g.by):''):esc(r.name)+(g.by?' by '+byLabel(g.by):'');
    return `<div class="goal"><div class="goalh"><span class="goaln">${i+1}</span><span class="goalt">${title}</span><span class="goals mono">${tag}</span></div>${sub?`<div class="goalsub">${sub}</div>`:''}</div>`;
  }).join('');
  let foot='';
  if(gp.free!=null){
    const span=gp.from===gp.to?MON[idxToYM(gp.from).m]:MON[idxToYM(gp.from).m]+'–'+MON[idxToYM(gp.to).m];
    if(gp.free<0)foot=`<span class="warnt">After bills, card payments and spending, your paychecks come up about ${fmt0(-gp.free)} short each (${span}), so there is nothing left for goals yet.</span>`;
    else{
      foot=`After bills, card payments and spending, each paycheck frees up about ${fmt0(gp.free)} (${span}).`;
      if(gp.need>0.5){const d=gp.free-gp.need;foot+=` The goals running now need ${fmt0(gp.need)} per paycheck. `+(d>=0?`<span class="okt">That fits, with ${fmt0(d)} to spare.</span>`:`<span class="warnt">That's ${fmt0(-d)} more than you have.</span>`);}
    }
  }
  el.innerHTML=`<div class="goalbar"><h2>Goals</h2><button class="lnk" data-click="goalEdit(true)">Edit</button></div>${rows}${foot?`<div class="goalfoot">${foot}</div>`:''}`;
}
// The edit form: one row per goal with its fields, order buttons and delete.
function goalsEditHTML(){
  const cards=S.ccBalances||[];
  const cardOpts=(sel,none)=>(none?`<option value=""${sel?'':' selected'}>${none}</option>`:'')+cards.map(c=>`<option value="${esc(c.id)}"${c.id===sel?' selected':''}>${esc(c.name)}</option>`).join('');
  const rows=(S.goals||[]).map((g,i,a)=>{
    const id=g.id;
    const kind=`<label>Goal<select data-change="goalSet('${id}','kind',this.value)"><option value="card"${g.kind==='card'?' selected':''}>Pay off a card</option><option value="save"${g.kind==='save'?' selected':''}>Save up</option></select></label>`;
    const by=`<label>By month<input type="month" placeholder="YYYY-MM" value="${esc(g.by)}" data-change="goalSet('${id}','by',this.value)"></label>`;
    const fields=g.kind==='card'
      ?`<label>Card<select data-change="goalSet('${id}','cardId',this.value)">${cardOpts(g.cardId,cards.length?'':'No cards yet')}</select></label>${by}`
      :`<label>Name<input value="${esc(g.name)}" placeholder="e.g. Moving fund" data-change="goalSet('${id}','name',this.value)"></label><label>Amount $<input class="mono" type="number" inputmode="decimal" value="${esc(g.amount||'')}" placeholder="${g.cardId?'card balance':'0'}" data-change="goalSet('${id}','amount',this.value)"></label><label>Saved so far $<input class="mono" type="number" inputmode="decimal" value="${esc(g.saved||'')}" placeholder="0" data-change="goalSet('${id}','saved',this.value)"></label>${by}<label title="Saving up to pay a card off in one payment? Pick it, and leave Amount blank to use its projected balance in that month.">To pay off<select data-change="goalSet('${id}','cardId',this.value)">${cardOpts(g.cardId,'(no card)')}</select></label>`;
    return `<div class="goaledit"><span class="goaln">${i+1}</span><div class="formrow">${kind}${fields}</div><div class="goalbtns"><button class="icon-btn" title="Move up" aria-label="Move up" ${i?'':'disabled'} data-click="goalMove('${id}',-1)">↑</button><button class="icon-btn" title="Move down" aria-label="Move down" ${i<a.length-1?'':'disabled'} data-click="goalMove('${id}',1)">↓</button><button class="icon-btn" title="Delete goal" aria-label="Delete goal" data-click="goalDel('${id}')">🗑</button></div></div>`;
  }).join('');
  return `<div class="goalbar"><h2>Goals</h2><button class="btn" data-click="goalEdit(false)">Done</button></div><p class="ph">In your order. Savings goals take turns: each starts once the one before it reaches its month (same month = shared).</p>${rows}<div style="margin-top:10px"><button class="btn sm" data-click="goalAdd()">+ Add a goal</button></div>`;
}
// Opens or closes the edit form.
window.goalEdit=on=>{goalsEditing=!!on;if(on&&!(S.goals||[]).length)goalAddRow();renderGoals();};
// A new goal: a card goal for the first card in payoff order with no goal yet, else savings.
function goalAddRow(){
  if(!S.goals)S.goals=[];if(S.goals.length>=30)return;
  const used=new Set(S.goals.filter(g=>g.kind==='card').map(g=>g.cardId));
  const c=rankCards(curIdx()).find(x=>!used.has(x.id));
  S.goals.push(c?{id:uid(),kind:'card',name:'',cardId:c.id,amount:0,saved:0,by:''}:{id:uid(),kind:'save',name:'',cardId:'',amount:0,saved:0,by:''});
}
window.goalAdd=()=>{goalAddRow();save();renderGoals();};
// Changes one field. Text and numbers save without redrawing so typing isn't interrupted;
// the kind and card choices redraw the row's fields.
window.goalSet=(id,field,v)=>{
  const g=(S.goals||[]).find(x=>x.id===id);if(!g)return;
  if(field==='kind'){g.kind=v==='card'?'card':'save';if(g.kind==='card'&&!g.cardId&&(S.ccBalances||[]).length)g.cardId=S.ccBalances[0].id;}
  else if(field==='cardId'){g.cardId=(S.ccBalances||[]).some(c=>c.id===v)?v:'';}
  else if(field==='name')g.name=String(v).slice(0,80);
  else if(field==='amount'||field==='saved')g[field]=Math.max(0,Number(v)||0);
  else if(field==='by'){if(v===''||/^\d{4}-(0[1-9]|1[0-2])$/.test(v))g.by=v;else{renderGoals();return;}}
  else return;
  save();
  if(field==='kind'||field==='cardId')renderGoals();
};
window.goalMove=(id,d)=>{const a=S.goals||[],i=a.findIndex(x=>x.id===id),j=i+d;if(i<0||j<0||j>=a.length)return;[a[i],a[j]]=[a[j],a[i]];save();renderGoals();};
window.goalDel=id=>{S.goals=(S.goals||[]).filter(x=>x.id!==id);save();renderGoals();};

// ========== CALENDAR TAB ==========
// Paycheck coverage: one box per paycheck showing the bills it covers until the next payday,
// plus the checking balance carried in and left over when a balance is entered.
function renderCoverage(){
  const periods=paycheckPeriods(selIdx);
  const m=MONL[idxToYM(selIdx).m];
  document.getElementById('pcTitle').textContent='Paycheck coverage · '+m;
  const sub=document.getElementById('pcSub');
  if(!periods.length||!paycheckFor(selIdx)){
    sub.textContent='Set your paycheck amount and a recent payday in Settings to see what each check covers.';
    document.getElementById('pcList').innerHTML='';
    return;
  }
  const noDue=(S.ccBalances||[]).filter(c=>cardDueDay(c,selIdx)==null&&cardCashPay(c,selIdx)>0).length;
  const rb=S.checking&&S.checking.amount!=null&&S.checking.date;
  sub.innerHTML=`Each paycheck covers the bills due until the next one, so the last check of the month picks up early next-month bills. The amount left counts every bill and spending${rb?' and carries over from check to check, starting from your checking balance.':', and carries over from check to check. Add your checking balance in Settings to start from it.'}`+(noDue?` <span class="warnt">${noDue} card payment${noDue===1?' has':'s have'} no due day yet, so ${noDue===1?"it isn't":"they aren't"} counted here.</span>`:'');
  // One number per check: checking at the end of its window after everything (checkEnds).
  const ends=checkEnds(selIdx), target=rankCards(selIdx)[0], av=target?cardSafePay(target,selIdx):null;
  if(av){
    sub.innerHTML+=` <span class="${av.state==='ok'?'':'warnt'}">${esc(target.name)}: ${fmt0(av.planned)} planned for ${m} · ${safeNote(av)}.</span>`;
  }
  const keeps=keepFor(ends);
  const html=periods.map((p,pi)=>{
    const sd=idxToYM(p.vi),lastDay=p.end-1,amt=paycheckFor(p.vi),x=ends.checks[pi],kp=keeps[pi];
    const rows=p.items.length?p.items.map(i=>{
      const iy=idxToYM(i.vi);
      return billRow(i,MON[iy.m]+' '+i.day);
    }).join(''):'<div class="pcempty">Nothing dated in this stretch.</div>';
    return `<div class="pcp">
      <div class="pch"><span class="ptag">payday ${MON[sd.m]} ${p.day}</span><span class="pcw">covers through ${fmtDay(lastDay)}</span><span class="pcin">+${fmt(amt)}</span></div>
      ${rows}
      <div class="pcft"><span>${p.items.length} bill${p.items.length===1?'':'s'} · ${fmt(p.total)}${x.spend>=0.5?` · ${fmt0(x.spend)} spending`:''}</span><span class="${x.bal<0?'neg':''}" title="${ends.fromChecking?'Your checking balance':'What this month\'s checks leave'} by ${fmtDay(lastDay)}, after every bill and spending.">${x.bal<0?'short '+fmt0(-x.bal):fmt0(x.bal)+' left'} by ${fmtDay(lastDay)}</span></div>
      ${ends.fromChecking?`<div class="pcbal"><span>Checking ${fmt0(x.carry)} before payday</span></div>`:''}
      ${kp.keep>=0.5&&x.bal>=0?saveLine(ends,kp,pi):''}
    </div>`;
  }).join('');
  document.getElementById('pcList').innerHTML=html;
}

// Draws the Calendar tab for the month being viewed: coverage, summary boxes, the timeline,
// the day-by-day list, and the items with no fixed day.
function renderCalendar(){
  const {y,m}=idxToYM(selIdx),ml=MONL[m],isCur=selIdx===curIdx(),tday=isCur?dayNumToDate(todayNum()).d:null;
  document.getElementById('calMonthLbl').textContent=`${ml} ${y} — switch months with the arrows at the top`;
  renderCoverage();
  const items=calItems();
  const sum=a=>a.reduce((s,i)=>s+i.amount,0);
  const dated=items.filter(i=>i.day!=null), undated=items.filter(i=>i.day==null);
  const cardPays=items.filter(i=>i.sect==='cardpay'), pays=paydaysIn(selIdx);
  document.getElementById('calCards').innerHTML=[
    `<div class="card accent"><div class="lab">Bills with a date</div><div class="big">${fmt0(sum(dated))}</div><div class="note">${dated.length} payments</div></div>`,
    `<div class="card"><div class="lab">Card payments</div><div class="big" style="color:var(--ccplan)">${fmt0(sum(cardPays))}</div><div class="note">${cardPays.length?cardPays.map(i=>esc(i.name.replace(/ payment$/,''))).join(', '):'none this month'}</div></div>`,
    `<div class="card"><div class="lab">Anytime</div><div class="big">${fmt0(sum(undated.filter(i=>i.sect!=='cardpay')))}</div><div class="note">everyday spending</div></div>`,
    `<div class="card left"><div class="lab">Paychecks</div><div class="big">${fmt0(incomeFor(selIdx))}</div><div class="note">${pays.map(dd=>MON[m]+' '+dd).join(' · ')||'no paydays'}</div></div>`,
  ].join('');
  renderTimeline(dated,tday);
  document.getElementById('tlTitle').textContent='Outflow timeline · '+ml;
  document.getElementById('listTitle').textContent='Day by day · '+ml;
  const days=[...new Set(dated.map(i=>i.day))];
  document.getElementById('listSub').textContent=days.length?`${fmt(sum(dated))} across ${days.length} days`:'No dated bills this month.';
  let html='';
  [...new Set([...days,...pays,...(tday?[tday]:[])])].sort((a,b)=>a-b).forEach(dd=>{
    const isPay=pays.includes(dd),its=dated.filter(i=>i.day===dd).sort((a,b)=>b.amount-a.amount),isT=dd===tday;
    if(isPay)html+=`<div class="payrow"><span class="ptag">payday ${MON[m]} ${dd}</span><span class="ptxt">paycheck in (${fmt(paycheckFor(selIdx))})</span></div>`;
    if(its.length||isT){
      html+=`<div class="day${isT?' today':''}"><div class="daynum ${isPay?'pay':''}"><div class="n">${dd}</div><div class="o">${isT?'today':ord(dd).replace(String(dd),'')}</div></div><div class="ditems">`+
        (its.length?its.map(i=>billRow(i,'')).join(''):'<div class="pcempty">Nothing due today.</div>')+
        `</div><div class="daysub" title="Total for the day">${its.length>1?fmt(sum(its)):''}</div></div>`;
    }
  });
  document.getElementById('days').innerHTML=html||'<div class="empty">Nothing dated this month.</div>';
  document.getElementById('anytime').innerHTML=undated.length?undated.map(i=>
    `<div class="chip"><span class="pd" style="background:${META[i.sect].col}"></span><span class="nm">${esc(i.name)}</span><span class="vl">${i.sect==='cardpay'?fmt(i.amount)+' · <button class="lnk" data-click="setView(\'cards\')">set due day</button>':fmt(i.amount)+(i.spent?` · ${fmt0(i.spent)} logged`:(i.est?' est':''))}</span></div>`
  ).join(''):'<div class="empty">Nothing undated.</div>';
}

// Draws the bar chart of cash going out on each day of the month, with lines marking paydays
// and today. Bar heights use a square-root scale so small bills stay visible next to rent.
function renderTimeline(items,tday){
  const start=1,end=daysInMonth(selIdx);
  const payDays=paydaysIn(selIdx);
  const byDay={};items.forEach(i=>byDay[i.day]=(byDay[i.day]||0)+i.amount);
  const maxV=Math.max(1,...Object.values(byDay));
  const narrow=window.innerWidth<640,fz=narrow?13:10;
  const W=narrow?440:900,H=narrow?230:180,padL=8,padR=8,padB=26,padT=18;
  const n=end-start+1,plotW=W-padL-padR,plotH=H-padB-padT,slot=plotW/n,bw=Math.min(slot*0.7,26);
  const sq=v=>Math.sqrt(v/maxV);
  let svg=`<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" font-family="ui-monospace, Menlo, monospace">`;
  svg+=`<line x1="${padL}" y1="${padT+plotH}" x2="${W-padR}" y2="${padT+plotH}" stroke="var(--line)"/>`;
  for(let dd=start;dd<=end;dd++){
    const x=padL+slot*(dd-start)+slot/2,v=byDay[dd]||0;
    if(dd===tday)svg+=`<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT+plotH}" stroke="var(--gold)" stroke-width="2"/>`;
    if(payDays.includes(dd))svg+=`<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT+plotH}" stroke="var(--income)" stroke-width="1.5" stroke-dasharray="4 3"/>`;
    if(v>0){
      const h=sq(v)*plotH,yy=padT+plotH-h;
      const its=items.filter(i=>i.day===dd);let best=null,bv=-1;its.forEach(i=>{if(i.amount>bv){bv=i.amount;best=i.sect;}});
      svg+=`<rect x="${x-bw/2}" y="${yy}" width="${bw}" height="${h}" rx="3" fill="${META[best].col}"/>`;
      if(!narrow||v>=500)svg+=`<text x="${x}" y="${yy-4}" fill="var(--mute)" font-size="${fz}" text-anchor="middle">${v>=1000?'$'+(v/1000).toFixed(1)+'k':'$'+Math.round(v)}</text>`;
    }
    if((dd-start)%(narrow?4:2)===0||payDays.includes(dd)||dd===tday)
      svg+=`<text x="${x}" y="${H-padB+16}" fill="${dd===tday?'var(--gold)':payDays.includes(dd)?'var(--income)':'var(--faint)'}" font-size="${fz}" text-anchor="middle">${dd}</text>`;
  }
  svg+='</svg>';
  document.getElementById('timeline').innerHTML=svg;
}

// ---------- Quick log ----------
// Opens the + Log dialog.
window.openLog=()=>{
  const vars=(S.recurring||[]).filter(it=>it.on!==false&&it.variable);
  const undatedV=vars.filter(it=>it.day==null),datedV=vars.filter(it=>it.day!=null);
  const opt=it=>`<option value="bill:${it.id}">${esc(it.name)}</option>`;
  showModal(`<h2>Log spending</h2>
    <p class="ph">Quick entry for what you just spent or a bill that just came in.</p>
    <div class="formrow stack">
      <label>What<select id="lg_what" data-change="logWhat()">
        ${undatedV.length?`<optgroup label="Everyday spending (adds up through the month)">${undatedV.map(opt).join('')}</optgroup>`:''}
        ${datedV.length?`<optgroup label="Bill amount that varies (sets that month's amount)">${datedV.map(opt).join('')}</optgroup>`:''}
        <optgroup label="Other"><option value="oneoff">One-time payment from checking</option><option value="card">Charge on a credit card</option></optgroup>
      </select></label>
      <label id="lg_namewrap" hidden>Name<input id="lg_name" placeholder="e.g. Dinner out"></label>
      <label>Amount $<input id="lg_amt" class="mono" type="number" inputmode="decimal" placeholder="0.00"></label>
      <label>Date<input id="lg_date" type="date" value="${todayISO()}" data-change="logWhat()"></label>
    </div>
    <div id="lg_hint" class="note-block"></div>
    <div class="imp-foot"><span></span><span style="display:flex;gap:8px"><button class="btn sm" data-click="closeModal()">Cancel</button><button class="btn" data-click="saveLog()">Save</button></span></div>`);
  logWhat();
  setTimeout(()=>{const a=document.getElementById('lg_amt');if(a)a.focus();},30);
};
// Updates the hint text in the dialog as you change what you're logging.
window.logWhat=()=>{
  const v=document.getElementById('lg_what').value,hint=document.getElementById('lg_hint');
  const dt=document.getElementById('lg_date').value||todayISO(),k=dt.slice(0,7),vi=monthStartIdx(k);
  const lb=v.startsWith('bill:')&&S.recurring.find(x=>x.id===v.slice(5));
  document.getElementById('lg_namewrap').hidden=!(v==='oneoff'||v==='card'||(lb&&lb.day==null));
  if(v.startsWith('bill:')){
    const it=S.recurring.find(x=>x.id===v.slice(5));
    hint.textContent=it.day==null
      ?`${MONL[idxToYM(vi).m]} so far: ${fmt(Number(it.spent[k])||0)} logged against a ${fmt0(amountAt(it,vi))} estimate.`
      :`Sets ${it.name}'s amount for ${MONL[idxToYM(vi).m]}${it.months[k]!=null?` (currently ${fmt(it.months[k])})`:''}.`;
  }else hint.textContent=v==='card'?'Added to Credit-card charges. It goes on your card balance, not checking.':'Added to One-time payments. It comes out of checking.';
};
// Saves the entry: adds to an everyday budget's logged spending, sets a varying bill's amount
// for that month, or adds a one-time payment or a card charge.
window.saveLog=()=>{
  const v=document.getElementById('lg_what').value,amtEl=document.getElementById('lg_amt'),amt=Math.round(Number(amtEl.value)*100)/100;
  if(!(amt>0)){amtEl.classList.add('invalid');amtEl.focus();return;}
  const dt=document.getElementById('lg_date').value||todayISO(),k=dt.slice(0,7);
  if(v.startsWith('bill:')){
    const it=S.recurring.find(x=>x.id===v.slice(5));if(!it)return;
    if(it.day==null)logPurchase(it,dt,(document.getElementById('lg_name').value||'').trim()||'Logged',amt);
    else it.months[k]=amt;
  }else{
    const name=(document.getElementById('lg_name').value||'').trim()||(v==='card'?'Card purchase':'Payment');
    if(v==='card')S.card.push({id:uid(),name,amount:amt,date:dt,left:1,kind:'once',on:true});
    else S.oneoff.push({id:uid(),name,amount:amt,date:dt,on:true});
  }
  closeModal();save();render();
};

// ========== HEADER, SUMMARY BOXES AND CHARTS ==========
// Lists what is special about a month: take-home entered, a card payment typed for it, a bill
// amount typed for it, a bill skipped or moved, a card due day moved. Shown as a dot next to the month name.
function monthOverrides(vi){
  const key=ymKey(vi),out=[];
  if(S.incomeMonths&&S.incomeMonths[key]!=null)out.push('take-home override');
  if((S.ccBalances||[]).some(c=>c.payMonths&&c.payMonths[key]!=null))out.push('card payment override');
  if((S.ccBalances||[]).some(c=>c.dueMonths&&Object.prototype.hasOwnProperty.call(c.dueMonths,key)))out.push('card due day moved');
  if((S.recurring||[]).some(it=>it.variable&&it.months&&it.months[key]!=null))out.push('bill amount override');
  if((S.recurring||[]).some(it=>it.monthAdj&&it.monthAdj[ymKey(billVi(it,vi))]))out.push('bill skipped or moved');
  return out;
}
// Draws the month name, whether it is a past month, this month or a forecast, and the dot.
function renderHeader(){
  const {y,m}=idxToYM(selIdx),c=curIdx();
  document.getElementById('mlabel').firstChild.textContent=MONL[m]+' '+y;
  const sub=document.getElementById('msub');
  if(selIdx>c){sub.textContent='forecast +'+(selIdx-c)+'mo';sub.className='future';}
  else if(selIdx<c){sub.textContent='past '+(c-selIdx)+'mo';sub.className='past';}
  else{sub.textContent='this month';sub.className='';}
  const overrides=monthOverrides(selIdx),dot=document.getElementById('mOvrDot');
  if(dot){
    dot.style.display=overrides.length?'inline-block':'none';
    dot.title=overrides.length?('This month has: '+overrides.join(', ')):'';
  }
}

// Draws the four summary boxes on Home: cash out, cash left, card payments, and card balances
// with the change by next month. (Despite the name, this is not the Cards tab.)
function renderCards(){
  const pay=cardPaymentTotal(selIdx),out=cashOut(selIdx);
  const inc=incomeFor(selIdx),left=inc-out;
  const hasOv=S.incomeMonths&&S.incomeMonths[ymKey(selIdx)]!=null;
  const m=MON[idxToYM(selIdx).m];
  const nCards=(S.ccBalances||[]).filter(c=>cardCashPay(c,selIdx)>0).length;
  const balNow=(S.ccBalances||[]).reduce((s,c)=>s+balanceFor(c,selIdx),0);
  const balNext=(S.ccBalances||[]).reduce((s,c)=>s+balanceFor(c,selIdx+1),0);
  const delta=balNext-balNow;   // payments, interest and new charges all included
  document.getElementById('cards').innerHTML=[
    `<div class="card accent"><div class="lab">${m} cash out</div><div class="big">${fmt0(out)}</div><div class="note">${inc?Math.round(out/inc*100)+'% of take-home':'set your pay in Settings'}</div></div>`,
    `<div class="card left ${left<0?'neg':''}"><div class="lab">${m} cash left${hasOv?'<span class="incov-tag">entered income</span>':''}</div><div class="big">${inc?fmt0(left):'—'}</div><div class="note">${inc?(left<0?'more going out than coming in':'after everything that leaves checking'):'set your pay in Settings'}</div></div>`,
    `<div class="card" style="border-color:rgba(106,169,160,.4)"><div class="lab">Card payments</div><div class="big" style="color:var(--ccplan)">${fmt0(pay)}</div><div class="note">${nCards?'to '+nCards+' card'+(nCards>1?'s':''):'none scheduled'} · included in cash out</div></div>`,
    `<div class="card"><div class="lab">Card balances</div><div class="big">${fmt0(balNow)}</div><div class="note" style="color:${delta>0.5?'var(--card)':'var(--income)'}">${Math.abs(delta)<0.5?'flat next month':delta<0?'down '+fmt0(-delta)+' by next month':'up '+fmt0(delta)+' by next month'}</div></div>`,
  ].join('');
}

// The numbers behind the 12-month chart, kept so the hover box can show them.
let PROJDATA=[];
// Shows the breakdown box when you hover over or tap a month on the chart.
function projHover(evt,vi){
  const dd=PROJDATA.find(x=>x.vi===vi);if(!dd)return;
  const ym=idxToYM(vi);
  const row=(nm,v,col,strong)=>`<div class="li"><span class="nm"${strong?' style="color:var(--ink);font-weight:600"':''}>${col?`<span class="pd" style="background:${col}"></span>`:''}${nm}</span><span class="vl"${strong?' style="color:var(--ink);font-weight:600"':''}>${fmt0(v)}</span></div>`;
  let html=`<div class="pt-title">${MONL[ym.m]} ${ym.y}</div><div class="legend">`;
  [['Recurring',dd.recurring,'var(--recur)'],['Installments',dd.affirm,'var(--affirm)'],['Pay in 4',dd.payin4,'var(--pay4)'],['One-time',dd.oneoff,'var(--oneoff)'],['Card payments',dd.pay,'var(--ccplan)']]
    .filter(r=>r[1]>0).forEach(r=>{html+=row(...r);});
  html+=`<div style="border-top:1px solid var(--line);margin-top:3px;padding-top:4px">${row('Cash out',dd.checking,null,true)}</div>`;
  if(dd.inc>0){const rem=dd.inc-dd.checking;html+=`<div class="li"><span class="nm" style="color:${rem<0?'var(--card)':'var(--income)'}">${rem<0?'Over take-home':'Cash left'}</span><span class="vl" style="color:${rem<0?'var(--card)':'var(--income)'}">${fmt0(Math.abs(rem))}</span></div>`;}
  if(dd.card_>0)html+=`<div class="li" style="margin-top:4px"><span class="nm" style="color:var(--mute)">Charged to cards</span><span class="vl">${fmt0(dd.card_)}</span></div>`;
  html+='</div>';
  const tip=document.getElementById('projTip');
  tip.innerHTML=html;
  tip.style.display='block';
  projMove(evt);
}
// Keeps that box next to the pointer.
function projMove(evt){
  const tip=document.getElementById('projTip'),wrap=tip.parentElement;
  if(tip.style.display!=='block')return;
  const r=wrap.getBoundingClientRect();
  let x=evt.clientX-r.left+14, y=evt.clientY-r.top+14;
  const tw=tip.offsetWidth||175;
  if(x+tw>wrap.clientWidth)x=evt.clientX-r.left-tw-14;
  tip.style.left=Math.max(0,x)+'px';
  tip.style.top=y+'px';
}
// Hides it.
function projHoverOut(){document.getElementById('projTip').style.display='none';}
// Draws the 12-month chart (7 months on a phone), starting from last month. For each month:
// a wide stacked bar of cash leaving checking, a narrow bar of spending put on cards, and a
// dashed line for take-home. Below the chart, "Biggest relief" finds the largest lasting
// drop in monthly cash out over the next 18 months and names what ends.
function renderProjection(){
  const narrow=window.innerWidth<640;
  const N=narrow?7:12,base=curIdx()-1,data=[];
  for(let k=0;k<N;k++){
    const vi=base+k,s={vi};SECTKEYS.forEach(x=>s[x]=sectionSum(x,vi));
    s.pay=cardPaymentTotal(vi);s.checking=s.recurring+s.affirm+s.payin4+s.oneoff+s.pay;s.card_=s.ccplans+s.card;s.inc=incomeFor(vi);
    data.push(s);
  }
  PROJDATA=data;
  const maxV=Math.max(...data.map(x=>Math.max(x.checking,x.card_,x.inc)),1)*1.12;
  const fz=narrow?13:10;
  const W=narrow?420:720,H=narrow?300:300,padL=10,padR=10,padB=30,padT=26;
  const plotH=H-padB-padT,plotW=W-padL-padR,slot=plotW/N;
  const groupW=slot*0.74,chkW=groupW*0.6,cardW=groupW*0.3,gap=groupW*0.1;
  const yOf=v=>padT+plotH-(v/maxV*plotH);
  const halo=`paint-order="stroke" stroke="var(--panel)" stroke-width="4" stroke-linejoin="round"`;
  let svg=`<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" font-family="ui-monospace, Menlo, monospace">`,labels='';
  for(let g=1;g<=3;g++){const v=maxV*g/3.3,y=yOf(v);svg+=`<line x1="${padL}" y1="${y}" x2="${W-padR}" y2="${y}" stroke="var(--line)" stroke-width="1"/>`;labels+=`<text x="${padL+2}" y="${y-4}" fill="var(--faint)" font-size="${fz-1}" ${halo}>${fmt0(v)}</text>`;}
  data.forEach((x,k)=>{
    const gx=padL+slot*k+(slot-groupW)/2,sel=x.vi===selIdx,chkX=gx,cardX=gx+chkW+gap;
    if(sel)svg+=`<rect x="${gx-3}" y="${padT-2}" width="${groupW+6}" height="${plotH+2}" fill="var(--gold)" opacity="0.07" rx="4"/>`;
    let yb=padT+plotH;
    [['recurring','var(--recur)'],['affirm','var(--affirm)'],['payin4','var(--pay4)'],['oneoff','var(--oneoff)'],['pay','var(--ccplan)']].forEach(([key,col])=>{const val=x[key];if(val<=0)return;const h=val/maxV*plotH;yb-=h;svg+=`<rect x="${chkX}" y="${yb}" width="${chkW}" height="${h}" fill="${col}" ${key==='pay'?'opacity="0.55"':''} rx="2"/>`;});
    if(x.inc>0){
      const rem=x.inc-x.checking,yInc=yOf(x.inc),yChk=yOf(x.checking);
      if(rem>0)svg+=`<rect x="${chkX}" y="${yInc}" width="${chkW}" height="${Math.max(0,yChk-yInc)}" fill="var(--income)" opacity="0.16" stroke="var(--income)" stroke-opacity="0.55" stroke-width="1" rx="2"/>`;
      else if(rem<0)svg+=`<rect x="${chkX}" y="${yChk}" width="${chkW}" height="${Math.max(0,yInc-yChk)}" fill="var(--card)" opacity="0.22" stroke="var(--card)" stroke-opacity="0.7" stroke-width="1" rx="2"/>`;
    }
    let cyb=padT+plotH;
    [['ccplans','var(--ccplan)'],['card','var(--card)']].forEach(([key,col])=>{const val=x[key];if(val<=0)return;const h=val/maxV*plotH;cyb-=h;svg+=`<rect x="${cardX}" y="${cyb}" width="${cardW}" height="${h}" fill="${col}" opacity="0.9" rx="2"/>`;});
    if(sel&&x.inc>0){const rem=x.inc-x.checking,cx=Math.min(Math.max(gx+groupW/2,46),W-46);labels+=`<text x="${cx}" y="${padT-10}" fill="${rem<0?'var(--card)':'var(--income)'}" font-size="${fz}" text-anchor="middle" ${halo}>${rem<0?'over '+fmt0(-rem):fmt0(rem)+' left'}</text>`;}
    const ym=idxToYM(x.vi);
    svg+=`<text x="${gx+groupW/2}" y="${H-padB+14}" fill="${sel?'var(--ink)':'var(--faint)'}" font-size="${fz}" text-anchor="middle">${MON[ym.m]}</text>`;
    if(ym.m===0)svg+=`<text x="${gx+groupW/2}" y="${H-padB+26}" fill="var(--faint)" font-size="${fz-2}" text-anchor="middle">'${String(ym.y).slice(2)}</text>`;
    svg+=`<rect x="${padL+slot*k}" y="${padT}" width="${slot}" height="${plotH}" fill="transparent" style="cursor:pointer" data-click="selectMonth(${x.vi})" data-mouseenter="projHover(event,${x.vi})" data-mousemove="projMove(event)" data-mouseleave="projHoverOut()"/>`;
  });
  if(data.some(x=>x.inc>0)){
    let path='',prevY=null;
    data.forEach((x,k)=>{const gx=padL+slot*k+(slot-groupW)/2,y=yOf(x.inc);if(k===0)path='M'+gx+' '+y+' ';else path+='L'+gx+' '+prevY+' L'+gx+' '+y+' ';path+='L'+(gx+groupW)+' '+y+' ';prevY=y;});
    svg+=`<path d="${path}" fill="none" stroke="var(--income)" stroke-width="1.5" stroke-dasharray="5 4" pointer-events="none"/>`;
  }
  svg+=labels+'</svg>';
  document.getElementById('proj').innerHTML=svg;

  // Biggest relief: a lasting drop in what leaves checking each month. One-time payments are
  // left out, so a busy month isn't mistaken for a lower monthly load.
  const el=document.getElementById('insight');
  const committed=vi=>cashOut(vi)-sectionSum('oneoff',vi);
  const from=Math.max(selIdx,curIdx());let drop={amt:0,vi:null},prev=committed(from);
  for(let vi=from+1;vi<=from+18;vi++){const c=committed(vi);if(prev-c>drop.amt+0.5)drop={amt:prev-c,vi};prev=c;}
  if(drop.vi!=null&&drop.amt>=1){
    const vi=drop.vi,pv=vi-1,ym=idxToYM(vi),ends=[];
    const live=(it,sect,v)=>{const e=evalItem(it,sect,v);return e.status==='on'&&e.amt>0;};
    ['affirm','ccplans','payin4','recurring'].forEach(sect=>(S[sect]||[]).forEach(it=>{if(it.on!==false&&live(it,sect,pv)&&!live(it,sect,vi))ends.push(it.name);}));
    (S.ccBalances||[]).forEach(c=>{if(cardCashPay(c,pv)>0&&cardCashPay(c,vi)<=0)ends.push(c.name+' (paid off)');});
    const list=ends.length>3?ends.slice(0,3).map(esc).join(', ')+` and ${ends.length-3} more`:ends.map(esc).join(' and ');
    el.innerHTML=`Biggest relief ahead: cash going out drops <strong>${fmt0(drop.amt)}/mo</strong> starting <strong>${MONL[ym.m]} ${ym.y}</strong>${ends.length?' as '+list+(ends.length>1?' end':' ends'):''}.`;
  }else el.innerHTML='No drop in your monthly payments in the next 18 months. Installments with payments left, and cards with payoff payments, show up here when they end.';
}
// Redraws the charts when the window changes size.
window.addEventListener('resize',()=>{clearTimeout(window.__rz);window.__rz=setTimeout(()=>{if(view==='home')renderProjection();else if(view==='calendar')renderCalendar();},200);});

// Draws the ring chart of where this month's cash out goes.
function renderDonut(){
  const s={recurring:sectionSum('recurring',selIdx),affirm:sectionSum('affirm',selIdx),payin4:sectionSum('payin4',selIdx),oneoff:sectionSum('oneoff',selIdx),pay:cardPaymentTotal(selIdx),ccplans:sectionSum('ccplans',selIdx),card:sectionSum('card',selIdx)};
  const total=s.recurring+s.affirm+s.payin4+s.oneoff+s.pay;
  document.getElementById('compSub').textContent='Cash leaving checking · '+MONL[idxToYM(selIdx).m]+' (same total as "cash out")';
  const segs=[['Recurring',s.recurring,'var(--recur)'],['Installments',s.affirm,'var(--affirm)'],['Pay in 4',s.payin4,'var(--pay4)'],['One-time',s.oneoff,'var(--oneoff)'],['Card payments',s.pay,'var(--ccplan)']];
  const R=64,C=2*Math.PI*R,cx=80,cy=80;let off=0,arcs='';
  if(total>0)segs.forEach(([nm,v,col])=>{if(v<=0)return;const len=v/total*C;arcs+=`<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${col}" stroke-width="22" stroke-dasharray="${len} ${C-len}" stroke-dashoffset="${-off}" transform="rotate(-90 ${cx} ${cy})"/>`;off+=len;});
  else arcs=`<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="var(--panel2)" stroke-width="22"/>`;
  document.getElementById('donut').innerHTML=`<svg viewBox="0 0 160 160" width="160" height="160" font-family="ui-monospace, Menlo, monospace">${arcs}<text x="${cx}" y="${cy-3}" text-anchor="middle" fill="var(--ink)" font-size="17" font-weight="600">${fmt0(total)}</text><text x="${cx}" y="${cy+14}" text-anchor="middle" fill="var(--faint)" font-size="9">cash out</text></svg>`;
  const li=(nm,v,col)=>`<div class="li"><span class="nm"><span class="pd" style="background:${col}"></span>${nm}</span><span class="vl">${fmt(v)}</span></div>`;
  document.getElementById('donutLegend').innerHTML=segs.map(x=>li(...x)).join('')+
    `<div class="li" style="font-size:11px;color:var(--faint);text-transform:uppercase;letter-spacing:.8px;margin:8px 0 -2px">Also charged to cards · ${fmt0(s.ccplans+s.card)}</div>`+
    `<div class="note-block" style="margin-top:2px">Card plans ${fmt(s.ccplans)} and card charges ${fmt(s.card)} go on your card balances, not checking. You pay them later through card payments.</div>`;
}

// Shows or hides the finished items in a list on the Bills tab.
window.toggleDone=(sect)=>{doneOpen[sect]=!doneOpen[sect];renderSections();};
// Draws all six lists on the Bills tab.
// Bills tab: what leaves checking, in three groups (recurring with Discretionary, payment
// plans, one-time). Cards tab: what is charged to a card (card plans and card charges), under
// the card balances. Both are drawn together, so a click that changes either list redraws it.
function renderSections(){
  const bills=document.getElementById('sections');
  if(bills)bills.innerHTML=dupNoteHTML()+sectionHTML('recurring')+discSectionHTML()
    +groupHTML('Payment plans','var(--affirm)',['affirm','payin4'],'Nothing here yet. Add a loan you pay monthly from checking (Affirm, Sunbit, Klarna) or a purchase split into 4 payments.')
    +sectionHTML('oneoff');
  const cards=document.getElementById('cardSections');
  if(cards)cards.innerHTML=groupHTML('Charged to your cards','var(--card)',['ccplans','card'],'Nothing here yet. Add a purchase financed on a card (a card plan) or something you charge to a card, like a subscription.',
    'These add to the balance of the card chosen under "New charges land on". They never come out of checking; the card payment does.');
}
// Several lists in one panel, e.g. Payment plans = installment loans + Pay in 4. Each list
// keeps its own columns; a list with nothing in it is left out until you add to it.
function groupHTML(title,color,sects,empty,note){
  const m=MON[idxToYM(selIdx).m],tot=sects.reduce((t,k)=>t+sectionSum(k,selIdx),0);
  const shown=sects.filter(k=>S[k].length||addOpen[k]||editing.sect===k);
  return `<div class="section panel">
    <div class="sechead"><div class="tt"><span class="pd" style="background:${color}"></span>${title}</div><div class="sectot">${fmt(tot)} / mo · ${m}</div></div>
    ${note?`<p class="ph" style="margin-top:0">${note}</p>`:''}
    ${shown.map(k=>sectionHTML(k,true)).join('')||`<div class="empty">${empty}</div>`}
    <div class="grpadd">${sects.map(k=>`<button class="btn${addOpen[k]?'':' sm'}" data-click="toggleAdd('${k}')">${addOpen[k]?'Cancel':'+ Add '+addLabel(k)}</button>`).join('')}</div>
  </div>`;
}
// The words that make two names "the same": lower case, without "card", "payment" and the
// like, and without anything in brackets. "Discover card" and "Discover" both give "discover".
const DUP_STOP=new Set(['card','cards','credit','payment','payments','pmt','bill','autopay','monthly','the']);
function nameKey(n){return String(n).toLowerCase().replace(/\(.*?\)/g,' ').split(/[^a-z0-9]+/).filter(w=>w&&!DUP_STOP.has(w)).sort().join(' ');}
// Bills that look like a card on the Cards tab: the card's payment is already counted there,
// so the bill would count it a second time. Only bills that count in the month being viewed:
// a bill that ended (deleted "from this month on"), hasn't started, or is skipped is left out.
// [{it, c}]
function dupBills(){
  const cards=(S.ccBalances||[]).map(c=>({c,k:nameKey(c.name)})).filter(x=>x.k);
  const out=[];
  ['recurring','affirm','payin4','oneoff'].forEach(sect=>(S[sect]||[]).forEach(it=>{
    const ev=evalItem(it,sect,selIdx);
    if(ev.status!=='on'||!(ev.amt>0))return;
    const k=nameKey(it.name),hit=k&&cards.find(x=>x.k===k);
    if(hit)out.push({sect,it,c:hit.c});
  }));
  return out;
}
function dupNoteHTML(){
  const d=dupBills();
  if(!d.length)return '';
  return `<div class="panel dupnote">${d.map(x=>`<div><span class="warnt">May be counted twice:</span> the bill <strong>${esc(x.it.name)}</strong> looks like your <strong>${esc(x.c.name)}</strong> card on the Cards tab, which already counts its payment. Keep it in one place: delete this bill, or set the card's payment to $0.</div>`).join('')}</div>`;
}

// ---------- Discretionary section ----------
// Your discretionary budget (the everyday budget named Discretionary, Dining or Fun), shown
// on the Bills tab one purchase per row for the month you are viewing. The purchases come
// from a bank import or + Log, or are added here. Adding, editing or deleting a row updates
// that month's total, which is what the Home budget bar and the month's cash out use.
function discBill(){return (S.recurring||[]).find(it=>it.on!==false&&it.variable&&it.day==null&&/discretion|dining|fun|entertain/i.test(it.name));}
function discRows(it,k){return Array.isArray(it.logged&&it.logged[k])?it.logged[k]:[];}
// Spending in a month that was logged before purchases were kept: the total minus the rows.
function discEarlier(it,k){const r=discRows(it,k).reduce((t,x)=>t+(Number(x.amount)||0),0);return Math.max(0,Math.round(((Number(it.spent[k])||0)-r)*100)/100);}
// Changes a month's rows and keeps its total in step (rows plus anything logged earlier).
function discChange(it,k,f){
  const earlier=discEarlier(it,k);
  if(!it.logged[k])it.logged[k]=[];
  f(it.logged[k]);
  if(!it.logged[k].length)delete it.logged[k];
  const total=Math.round((earlier+discRows(it,k).reduce((t,x)=>t+(Number(x.amount)||0),0))*100)/100;
  if(total>0)it.spent[k]=total;else delete it.spent[k];
}
function discSectionHTML(){
  const it=discBill();if(!it)return '';
  const k=ymKey(billVi(it,selIdx)),m=MON[idxToYM(selIdx).m],b=amountAt(it,selIdx),spent=Number(it.spent[k])||0,earlier=discEarlier(it,k);
  const rows=discRows(it,k).slice().sort((x,y)=>String(y.date).localeCompare(String(x.date))||(Number(y.amount)||0)-(Number(x.amount)||0));
  const row=r=>editing.sect==='disc'&&editing.id===r.id
    ?`<tr><td class="editcell"><input id="dc_name" value="${esc(r.name)}"></td><td class="editcell"><input id="ed_date" class="datein" type="text" autocapitalize="off" autocorrect="off" data-iso="${esc(r.date)}" value="${esc(dispDate(r.date))}" placeholder="7/23"></td><td class="editcell"><input id="dc_cat" value="${esc(r.cat||'')}" placeholder="Category"></td><td class="editcell"><input id="dc_amt" class="mono" type="number" value="${esc(r.amount)}"></td><td style="text-align:right;white-space:nowrap"><button class="icon-btn" data-click="discSave('${r.id}')">✓</button><button class="icon-btn" data-click="cancelEdit()">✕</button></td></tr>`
    :`<tr><td><span class="nmtxt">${esc(r.name)}</span></td><td class="mono" style="color:var(--mute)">${esc(fmtDate(r.date))}</td><td style="color:var(--mute);font-size:12px">${esc(r.cat||'')}</td><td class="amt">${fmt(r.amount)}</td><td style="text-align:right;white-space:nowrap"><button class="icon-btn" data-click="startEdit('disc','${r.id}')">✎</button><button class="icon-btn" data-click="discDel('${r.id}')">🗑</button></td></tr>`;
  const body=rows.map(row).join('')
    +(earlier>0?`<tr><td><span class="nmtxt" style="color:var(--mute)">Logged earlier</span> <span class="tag">no detail</span></td><td class="mono" style="color:var(--mute)">—</td><td></td><td class="amt">${fmt(earlier)}</td><td style="text-align:right"><button class="icon-btn" title="Remove this amount" data-click="discClearEarlier('${k}')">🗑</button></td></tr>`:'')
    ||`<tr><td colspan="5" class="empty">No discretionary spending in ${m} yet. Import a bank statement, use + Log, or add a purchase here.</td></tr>`;
  const add=addOpen.disc?`<div class="addrow" style="grid-template-columns:1.4fr .9fr .9fr .8fr auto"><input id="af_name" placeholder="e.g. Dinner out"><input id="af_date" class="datein" type="text" autocapitalize="off" autocorrect="off" placeholder="${esc(dispDate(todayISO()))}" title="date of the purchase"><input id="af_cat" placeholder="Category (optional)"><input id="af_amt" class="mono" type="number" placeholder="Amount"><button class="btn" data-click="discAdd()">Save</button></div>`:'';
  return `<div class="section panel">
    <div class="sechead"><div class="tt"><span class="pd" style="background:var(--oneoff)"></span>Discretionary</div><div class="sectot${b&&spent>b?' warnt':''}">${fmt(spent)} of ${fmt0(b)} · ${m}</div></div>
    <table><thead><tr><th>Item</th><th>Date</th><th>Category</th><th class="amt">Amount</th><th style="width:60px"></th></tr></thead><tbody>${body}</tbody></table>
    ${add}
    <div style="margin-top:10px"><button class="btn" data-click="toggleAdd('disc')">${addOpen.disc?'Cancel':'+ Add purchase'}</button></div>
  </div>`;
}
// Adds a purchase from the section's add form, in the month of its date.
window.discAdd=()=>{
  const it=discBill();if(!it)return;
  const nameEl=document.getElementById('af_name'),amtEl=document.getElementById('af_amt');
  const amt=Math.round(Number(amtEl.value)*100)/100;
  if(!(amt>0)){amtEl.classList.add('invalid');amtEl.focus();return;}
  const date=dateVal('af_date',selIdx)||todayISO(),cat=document.getElementById('af_cat').value.trim();
  discChange(it,date.slice(0,7),rows=>rows.push(Object.assign({id:uid(),date,name:(nameEl.value.trim()||'Purchase').slice(0,80),amount:amt},cat?{cat:cat.slice(0,40)}:{})));
  addOpen.disc=false;save();render();
};
// Saves an edited purchase. A new date in another month moves it to that month.
window.discSave=id=>{
  const it=discBill();if(!it)return;
  const k=Object.keys(it.logged).find(m=>discRows(it,m).some(r=>r.id===id));if(!k)return;
  const amtEl=document.getElementById('dc_amt'),amt=Math.round(Number(amtEl.value)*100)/100;
  if(!(amt>0)){amtEl.classList.add('invalid');amtEl.focus();return;}
  const old=discRows(it,k).find(r=>r.id===id),date=dateVal('ed_date',monthStartIdx(k))||old.date,cat=document.getElementById('dc_cat').value.trim();
  const upd=Object.assign({id,date,name:(document.getElementById('dc_name').value.trim()||old.name).slice(0,80),amount:amt},cat?{cat:cat.slice(0,40)}:{});
  const nk=date.slice(0,7);
  if(nk===k)discChange(it,k,rows=>{rows[rows.findIndex(r=>r.id===id)]=upd;});
  else{discChange(it,k,rows=>rows.splice(rows.findIndex(r=>r.id===id),1));discChange(it,nk,rows=>rows.push(upd));}
  editing={sect:null,id:null};save();render();
};
// Removes the "Logged earlier" amount (spending with no detail) after asking. For when you
// will add those purchases again one by one, by hand or from a fresh import.
window.discClearEarlier=k=>{
  const it=discBill();if(!it||!/^\d{4}-\d{2}$/.test(String(k)))return;
  const e=discEarlier(it,k);if(!(e>0))return;
  if(!confirm(`Remove ${fmt(e)} logged earlier without detail? Only do this if you'll add those purchases again (import or + Add purchase), or they won't be counted.`))return;
  const rows=Math.round(discRows(it,k).reduce((t,x)=>t+(Number(x.amount)||0),0)*100)/100;
  if(rows>0)it.spent[k]=rows;else delete it.spent[k];
  save();render();
};
// Deletes a purchase after asking, and takes it off that month's total.
window.discDel=id=>{
  const it=discBill();if(!it)return;
  const k=Object.keys(it.logged).find(m=>discRows(it,m).some(r=>r.id===id));if(!k)return;
  const r=discRows(it,k).find(x=>x.id===id);
  if(!confirm(`Delete "${r.name}" (${fmt(r.amount)})? This takes it off your ${MONL[idxToYM(monthStartIdx(k)).m]} discretionary total.`))return;
  discChange(it,k,rows=>rows.splice(rows.findIndex(x=>x.id===id),1));save();render();
};

// ========== CARDS TAB ==========
// Draws one editable row per card (balance, APR, due day, payments) and the "new charges land
// on" picker.
function renderCardBalances(){
  const key=ymKey(selIdx), mLabel=MON[idxToYM(selIdx).m];
  ccbDueNew=new Set();
  const rows=S.ccBalances.map(c=>{
    const hasOv=c.payMonths&&c.payMonths[key]!=null;
    const dueOv=c.dueMonths&&Object.prototype.hasOwnProperty.call(c.dueMonths,key);
    const availTitle=`What's safe to pay this card in ${esc(mLabel)}: what ${esc(mLabel)}'s paychecks leave after every bill (rent and other cards included) and spending. It never counts the cushion already in checking, and never lets a day go below $0. Same figures as Paycheck coverage on the Calendar.`;
    const dueTitle=c.dueDay==null
      ?'Day of the month this card\'s payment comes out. The first day you set is used for every month.'
      :`Day this card's payment comes out in ${esc(mLabel)}. Changing it moves ${esc(mLabel)} only; other months keep the ${ord(c.dueDay)}.`;
    const bd=balanceBreakdown(c,selIdx), bal=bd.bal, isAct=balanceIsActual(c,selIdx);
    const balTitle=isAct
      ?`Your actual ${esc(mLabel)} balance. Later months project forward from here.`
      :`Projected for ${esc(mLabel)} from your ${MON[idxToYM(bd.from).m]} balance of ${fmt(bd.fromBal)}, over ${bd.months} month${bd.months===1?'':'s'}: −${fmt(bd.payments)} payments, +${fmt(bd.interest)} interest, +${fmt(bd.charges)} new charges. Type your real balance here to correct it from this month on.`;
    return `<div class="ccbrow">
    <div><span class="lab">Card</span><input value="${esc(c.name)}" data-input="ccbInput('${c.id}','name',this.value)"></div>
    <div><span class="lab" style="cursor:help" title="${balTitle}">Balance $ <span class="btag${isAct?' act':''}" id="ccbtag_${c.id}">${isAct?'actual':'proj'}</span></span><input class="mono" type="number" inputmode="decimal" value="${bal?Math.round(bal*100)/100:''}" placeholder="0" title="${balTitle}" data-input="ccbBalInput('${c.id}',this.value)"></div>
    <div><span class="lab">APR %</span><input class="mono" type="number" inputmode="decimal" value="${esc(c.apr||'')}" placeholder="0" data-input="ccbInput('${c.id}','apr',this.value)"></div>
    <div><span class="lab" style="cursor:help" title="${dueTitle}">Due day <span class="btag" id="ccbduetag_${c.id}" style="display:${dueOv?'inline':'none'}">${esc(mLabel)} only</span></span><input class="mono" type="number" inputmode="numeric" min="1" max="31" value="${esc(cardDueDay(c,selIdx)||'')}" placeholder="—" title="${dueTitle}" data-input="ccbDueInput('${c.id}',this.value)"><button class="lnk" id="ccbdueall_${c.id}" style="display:${dueOv?'inline':'none'};font-size:11px;margin-top:3px" title="Make this day the normal due day for every month" data-click="ccbDueAll('${c.id}')">use every month</button><label class="autolab" title="The Calendar puts each month's payment on the last payday before the due day, so it goes to the card the day the money arrives. Only if checking stays at $0 or more; otherwise it stays on the due day. A day you type for one month still wins."><input type="checkbox" ${c.autoPay?'checked':''} data-change="ccbAuto('${c.id}',this.checked)">pay on payday</label></div>
    <div><span class="lab" style="color:var(--ccplan);cursor:help" title="Your normal monthly payment to this card. Changes apply from ${esc(mLabel)} on. Stops once the card is paid off.">Payment $/mo</span><input class="mono" type="number" inputmode="decimal" value="${esc(paymentAt(c,selIdx)||'')}" placeholder="0" title="Your normal monthly payment to this card. Changes apply from ${esc(mLabel)} on. Stops once the card is paid off." data-input="ccbInput('${c.id}','payment',this.value)"></div>
    <div><span class="lab" style="color:var(--ccplan);cursor:help" title="Optional override for ${esc(mLabel)} only. Leave blank to use your normal payment (${fmt0(paymentAt(c,selIdx))}). Counted in the payoff estimate.">${esc(mLabel)} $/mo</span><input class="mono" type="number" inputmode="decimal" value="${esc(hasOv?c.payMonths[key]:'')}" placeholder="${paymentAt(c,selIdx)}" title="Optional override for ${esc(mLabel)} only. Leave blank to use your normal payment (${fmt0(paymentAt(c,selIdx))}). Counted in the payoff estimate." data-input="ccbMonthInput('${c.id}',this.value)"></div>
    <div><span class="lab" style="color:var(--income);cursor:help" title="${availTitle}">${esc(mLabel)} safe to pay</span><span class="intv" id="ccbavail_${c.id}" title="${availTitle}" style="color:var(--income)">$0.00</span><span class="availx" id="ccbavailx_${c.id}"></span></div>
    <div><span class="lab" style="color:var(--income);cursor:help" title="What's left on this card once ${esc(mLabel)}'s payment goes through. This is the figure next month builds on.">After pay</span><span class="intv" id="ccbafter_${c.id}" style="color:var(--income)">$0.00</span></div>
    <div><span class="lab">Interest/mo</span><span class="intv" id="ccbint_${c.id}">$0.00</span></div>
    <div style="text-align:right"><button class="icon-btn" title="remove" data-click="ccbDel('${c.id}')">🗑</button></div>
  </div>`;}).join('')||'<div class="empty">No cards yet — add a credit card to track its balance and payoff.</div>';
  document.getElementById('ccBalRows').innerHTML=rows;
  const sel=document.getElementById('chargeCardSel');
  if(sel)sel.innerHTML=`<option value="">No card</option>`+S.ccBalances.map(c=>
    `<option value="${c.id}"${S.chargeCardId===c.id?' selected':''}>${esc(c.name)}</option>`).join('');
  document.getElementById('stratAvalanche').classList.toggle('active',payoffStrategy==='avalanche');
  document.getElementById('stratSnowball').classList.toggle('active',payoffStrategy==='snowball');
  ccbRecalc();
}
// Walks the card forward month by month using the same rules as the projection, so
// planned payments for specific months and balances you've entered all count.
// Returns state 'ok' with the payoff month (v), the number of months (n) and the interest
// paid; 'nopay' if no payment is set; 'under' if the payment never clears the balance;
// 'none' if nothing is owed. It gives up after 30 years.
// extra: an amount added to every month's planned payment (the Goals panel uses it to find
// what finishes a card by a date).
function payoffPlan(c,from,charge,extra){
  const im=(Number(c.apr)||0)/100/12, ch=Number(charge)||0, start=balanceFor(c,from);
  if(start<=0)return {state:'none',interest:0};
  let bal=start,interest=0;
  for(let v=from;v<from+360;v++){
    const key=ymKey(v);
    if(v>from&&c.balanceMonths&&c.balanceMonths[key]!=null)bal=Math.max(0,Number(c.balanceMonths[key])||0);
    const ov=c.payMonths&&c.payMonths[key];
    const pay=Math.min(bal,(ov!=null?Number(ov):Math.min(paymentAt(c,v),bal))+(Number(extra)||0));
    const after=Math.max(0,bal-pay);
    if(after<0.005)return {state:'ok',n:v-from+1,v,paid:interest,charge:ch};
    const int=after*im;
    interest+=int;
    bal=after+int+cardChargesFor(c,v);
  }
  const pm=paymentAt(c,from),net=pm-ch;
  return pm<=0?{state:'nopay',interest:start*im,charge:ch}:{state:'under',interest:start*im,charge:ch,net};
}
// Recalculates the figures on the Cards tab without redrawing the input boxes, so typing isn't
// interrupted: interest and balance after payment for each card, the totals, and the summary
// with each card's payoff date and which card to pay first.
function ccbRecalc(){
  let totB=0,totI=0,totP=0;
  const mLab=MON[idxToYM(selIdx).m], bals={};
  S.ccBalances.forEach(c=>{
    const bal=balanceFor(c,selIdx); bals[c.id]=bal;
    const i=bal*(Number(c.apr)||0)/100/12;
    const span=document.getElementById('ccbint_'+c.id); if(span)span.textContent=fmt(i);
    const aft=document.getElementById('ccbafter_'+c.id); if(aft)aft.textContent=fmt(balanceAfterPay(c,selIdx));
    // the actual/proj marker can flip without a full row re-render, so patch it in place
    const tag=document.getElementById('ccbtag_'+c.id);
    if(tag){const act=balanceIsActual(c,selIdx);tag.textContent=act?'actual':'proj';tag.classList.toggle('act',act);}
    const av=document.getElementById('ccbavail_'+c.id), avx=document.getElementById('ccbavailx_'+c.id);
    if(av){
      const a=cardSafePay(c,selIdx);
      av.textContent=a?fmt(a.safe):'—';
      av.style.color=a&&a.state!=='ok'?'var(--card)':'var(--income)';
      if(avx){const pd=a&&calItems(selIdx).find(i=>i.sect==='cardpay'&&i.id===c.id);avx.textContent=a?`${fmt0(a.planned)} planned${pd&&pd.day?` · pays ${MON[idxToYM(selIdx).m]} ${pd.day}`:''}\n${safeNote(a)}`:'';avx.style.color=a&&a.state!=='ok'?'var(--card)':'';}
    }
    totB+=bal; totI+=i; totP+=cardCashPay(c,selIdx);
  });
  document.getElementById('ccBalTot').innerHTML=`${fmt(totB)} balance ${mLab} · ${fmt(totI)}/mo interest · ${fmt(totP)}/mo paid`;
  // the ongoing spend the projections actually apply - a future month, so past one-off
  // purchases already sitting in your balance don't inflate it
  const charging=monthlyChargesFor(Math.max(selIdx,curIdx())+1);
  const active=S.ccBalances.filter(c=>bals[c.id]>0);
  let html;
  if(!active.length){html='Enter a balance, APR, and a monthly payment per card to see payoff times and which card to attack first.';}
  else{
    const ranked=rankCards(selIdx);
    const target=ranked[0];
    const lines=ranked.map(c=>{
      const chg=cardChargesFor(c,Math.max(selIdx,curIdx())+1); // ongoing monthly spend
      const po=payoffPlan(c,selIdx,chg);
      let t;
      if(po.state==='nopay')t=`set a payment`;
      else if(po.state==='under')t=chg>0
        ?`<span style="color:var(--card)">underwater</span> — ${fmt0(paymentAt(c,selIdx))}/mo less ${fmt0(chg)}/mo new charges leaves ${fmt0(po.net)} against ${fmt0(po.interest)}/mo interest, balance grows`
        :`<span style="color:var(--card)">underwater</span> — ${fmt0(paymentAt(c,selIdx))}/mo < ${fmt0(po.interest)}/mo interest, balance grows`;
      else t=`paid off <strong>${MON[idxToYM(po.v).m]} ${idxToYM(po.v).y}</strong> (${po.n}mo), ~${fmt0(po.paid)} interest${chg>0?` (after ${fmt0(chg)}/mo new charges)`:''}`;
      return `<div style="margin:2px 0">• <strong>${esc(c.name)}</strong> — ${fmt0(bals[c.id])} at ${(Number(c.apr)||0).toFixed(2)}%, ${fmt0(cardCashPay(c,selIdx))} in ${mLab} → ${t}</div>`;
    }).join('');
    let strat=payoffStrategy==='snowball'
      ?`<div style="margin-top:8px"><strong>Snowball:</strong> keep paying the others as scheduled and put every spare dollar toward <strong>${esc(target.name)}</strong> (${fmt0(bals[target.id])} — your smallest balance, for a quick win). Clear it, then roll its payment onto the next-smallest balance.</div>`
      :`<div style="margin-top:8px"><strong>Avalanche:</strong> keep paying the others as scheduled and put every spare dollar toward <strong>${esc(target.name)}</strong> (${(Number(target.apr)||0).toFixed(2)}% — your most expensive). Clear it, then roll its payment onto the next-highest APR.</div>`;
    // What an extra $100 a month to the card to pay first would save.
    {const chg=cardChargesFor(target,Math.max(selIdx,curIdx())+1),a=payoffPlan(target,selIdx,chg),b=payoffPlan(target,selIdx,chg,100);
     if(a.state==='ok'&&b.state==='ok'&&a.paid-b.paid>=1)strat+=`<div style="margin-top:6px">An extra $100 a month to <strong>${esc(target.name)}</strong> saves about <strong>${fmt0(a.paid-b.paid)}</strong> in interest${a.n>b.n?` and pays it off ${a.n-b.n} month${a.n-b.n===1?'':'s'} sooner`:''}.</div>`;}
    const chgCard=S.ccBalances.find(c=>c.id===S.chargeCardId);
    const note=charging>0?`<div style="margin-top:6px;color:var(--mute)">You're charging about ${fmt0(charging)}/mo in recurring plans + charges — ${chgCard
      ?`added back onto <strong>${esc(chgCard.name)}</strong> each month in the projections above.`
      :`not in the projected balances above. Pick the card you actually spend on under "new charges land on" so they get added back.`}</div>`:'';
    html=`<div style="margin-bottom:6px">${fmt0(totB)} total as of ${mLab} at ${fmt0(totI)}/mo interest:</div>${lines}${strat}${note}`;
  }
  document.getElementById('ccBalSummary').innerHTML=html;
  renderPayoff();
}
// Month-by-month payoff: what you pay and what's left on each card, from this month on.
function renderPayoff(){
  const el=document.getElementById('payoffProj');if(!el)return;
  const cur=curIdx(),cs=(S.ccBalances||[]).filter(c=>balanceFor(c,cur)>0.005);
  if(!cs.length){el.innerHTML='';return;}
  const done={},rows=[];let interest=0;
  for(let v=cur;v<cur+60&&cs.some(c=>done[c.id]==null);v++){
    let paid=0,total=0;
    const cells=cs.map(c=>{
      if(done[c.id]!=null)return '—';
      const bal=balanceFor(c,v),pay=Math.min(cardCashPay(c,v),bal),after=bal-pay;
      paid+=pay;
      if(after<0.005){done[c.id]=v;return '<span class="okt">paid off</span>';}
      interest+=after*(Number(c.apr)||0)/1200;total+=after;return fmt0(after);
    });
    rows.push({v,paid,cells,total});
  }
  const stuck=cs.filter(c=>done[c.id]==null),ym=idxToYM(rows[rows.length-1].v),multi=cs.length>1;
  const head=stuck.length
    ?`<span class="warnt">Not paid off within 5 years</span> at these payments: ${stuck.map(c=>esc(c.name)).join(', ')}. Raise the payment to see a payoff date.`
    :`Debt-free after your <strong>${MONL[ym.m]} ${ym.y}</strong> payment — ${rows.length} month${rows.length===1?'':'s'}, about ${fmt0(interest)} in interest.`;
  const show=rows.slice(0,24),lab=v=>{const t=idxToYM(v);return MON[t.m]+" '"+String(t.y).slice(2);};
  el.innerHTML=`<div class="hero-lab" style="margin-top:16px">Payoff projection</div><div class="po-head">${head}</div>
    <div class="po" style="grid-template-columns:auto repeat(${cs.length+(multi?2:1)},1fr)">
      <span class="h l">Month</span><span class="h">You pay</span>${cs.map(c=>`<span class="h">${esc(c.name)} left</span>`).join('')}${multi?'<span class="h">Total left</span>':''}
      ${show.map(r=>`<span class="l">${lab(r.v)}</span><span>${fmt0(r.paid)}</span>${r.cells.map(x=>`<span>${x}</span>`).join('')}${multi?`<span><strong>${fmt0(r.total)}</strong></span>`:''}`).join('')}
    </div>${rows.length>24?`<div class="note-block">+ ${rows.length-24} more months</div>`:''}`;
}
let payoffStrategy='avalanche'; // which card to pay first; saved with your data as S.payoffStrategy
// Switches between avalanche (highest interest rate first) and snowball (smallest balance
// first).
window.setPayoffStrategy=(s)=>{
  payoffStrategy=s;S.payoffStrategy=s;save();
  const a=document.getElementById('stratAvalanche'),b=document.getElementById('stratSnowball');
  if(a)a.classList.toggle('active',s==='avalanche');
  if(b)b.classList.toggle('active',s==='snowball');
  ccbRecalc();
};
// Sets which card new spending lands on.
window.setChargeCard=(id)=>{
  S.chargeCardId=String(id||'');
  save();renderCardBalances();
};
// A timer, so typing in a card box saves once you pause and not on every key.
let ccbT;
// A card's name, APR or normal payment was edited.
window.ccbInput=(id,field,val)=>{
  const c=S.ccBalances.find(x=>x.id===id);if(!c)return;
  if(field==='payment')setFrom(c,'payment',Number(val)||0);
  else c[field]=field==='name'?val:(Number(val)||0);
  ccbRecalc();
  if(field!=='name'){renderCards();renderProjection();}
  clearTimeout(ccbT);ccbT=setTimeout(save,400);
};
// A card's balance was typed for the month being viewed. Clearing the box removes that
// reading.
window.ccbBalInput=(id,val)=>{
  const c=S.ccBalances.find(x=>x.id===id);if(!c)return;
  const key=ymKey(selIdx);
  if(!c.balanceMonths)c.balanceMonths={};
  if(String(val).trim()==='')delete c.balanceMonths[key];else c.balanceMonths[key]=Number(val)||0;
  c.balance=balanceFor(c,curIdx()); // keep the legacy field meaning "balance as of today"
  ccbRecalc();renderCards();renderProjection();
  clearTimeout(ccbT);ccbT=setTimeout(save,400);
};
// A payment was typed for just the month being viewed. Clearing the box goes back to the
// normal payment.
window.ccbMonthInput=(id,val)=>{
  const c=S.ccBalances.find(x=>x.id===id);if(!c)return;
  const key=ymKey(selIdx);
  if(!c.payMonths)c.payMonths={};
  if(val==='')delete c.payMonths[key];else c.payMonths[key]=Number(val)||0;
  c.balance=balanceFor(c,curIdx());
  ccbRecalc();renderCards();renderProjection();
  clearTimeout(ccbT);ccbT=setTimeout(save,400);
};
// Cards whose first due day is being typed right now, so "2" then "20" sets the normal day
// to 20 rather than the normal day to 2 and this month to 20. Cleared when the rows redraw.
let ccbDueNew=new Set();
// A due day was typed while viewing a month. It changes that month only; the card's normal
// day stays put. Clearing the box, or typing the normal day, goes back to normal. A card
// with no due day yet takes the day for every month.
window.ccbDueInput=(id,val)=>{
  const c=S.ccBalances.find(x=>x.id===id);if(!c)return;
  const key=ymKey(selIdx),d=Math.floor(Number(val)),ok=String(val).trim()!==''&&d>=1&&d<=31;
  if(!c.dueMonths)c.dueMonths={};
  if(c.dueDay==null||ccbDueNew.has(id)){ccbDueNew.add(id);c.dueDay=ok?d:null;delete c.dueMonths[key];}
  else if(ok&&d!==c.dueDay)c.dueMonths[key]=d;
  else delete c.dueMonths[key];
  ccbDuePatch(c);renderHeader();ccbRecalc();
  clearTimeout(ccbT);ccbT=setTimeout(save,400);
};
// Shows or hides the "<Month> only" tag and the "use every month" link without redrawing the
// row, so typing isn't interrupted.
function ccbDuePatch(c){
  const ov=!!(c.dueMonths&&Object.prototype.hasOwnProperty.call(c.dueMonths,ymKey(selIdx)));
  ['ccbduetag_','ccbdueall_'].forEach(p=>{const e=document.getElementById(p+c.id);if(e)e.style.display=ov?'inline':'none';});
}
// Turns "pay on payday" on or off for a card.
window.ccbAuto=(id,on)=>{
  const c=S.ccBalances.find(x=>x.id===id);if(!c)return;
  c.autoPay=on===true;
  save();ccbRecalc();
};
// Makes the day set for the viewed month the card's normal due day for every month.
window.ccbDueAll=(id)=>{
  const c=S.ccBalances.find(x=>x.id===id);if(!c)return;
  const key=ymKey(selIdx);
  if(!c.dueMonths||!Object.prototype.hasOwnProperty.call(c.dueMonths,key))return;
  c.dueDay=Number(c.dueMonths[key]);delete c.dueMonths[key];
  save();renderCardBalances();renderHeader();
};
// Adds a new card.
window.ccbAdd=()=>{
  const c={id:uid(),name:'Card',balance:0,apr:0,payment:0,payMonths:{},dueMonths:{},balanceMonths:{}};
  S.ccBalances.push(c);
  if(S.ccBalances.length===1&&!S.chargeCardId)S.chargeCardId=c.id;
  save();renderCardBalances();
};
// Deletes a card after asking.
window.ccbDel=(id)=>{
  const c=S.ccBalances.find(x=>x.id===id);if(!c)return;
  if(!confirm(`Delete "${c.name}"? This removes its balance, APR, and payment history — this can't be undone.`))return;
  S.ccBalances=S.ccBalances.filter(x=>x.id!==id);
  if(S.chargeCardId===id)S.chargeCardId='';
  save();renderCardBalances();renderCards();renderProjection();
};
// ========== BILLS TAB ==========
// Builds one list (e.g. Recurring expenses): the heading with its total, the rows sorted by
// day, and the add form.
// One list. sub: drawn inside a group (smaller heading, the group has the add buttons).
function sectionHTML(sect,sub){
  const cfg=SECT[sect],tot=sectionSum(sect,selIdx),m=MON[idxToYM(selIdx).m];
  const pausedN=S[sect].filter(x=>x.on===false).length;
  const pausedTxt=pausedN?` · <span style="color:var(--faint)">${pausedN} paused</span>`:'';
  // Anything already finished - a past one-time charge, a paid-off plan - contributes $0
  // to this month, so it only clutters the list. Hide it behind a count you can expand.
  const isDone=it=>evalItem(it,sect,selIdx).status==='done';
  const doneN=S[sect].filter(isDone).length, showDone=!!doneOpen[sect];
  const doneTxt=doneN?` · <span class="lnkd" data-click="toggleDone('${sect}')" title="${showDone?'Hide':'Show'} items that already finished">${doneN} finished${showDone?' — hide':''}</span>`:'';
  const listed=showDone?[...S[sect]]:S[sect].filter(it=>!isDone(it));
  const rows=listed.sort((a,b)=>{
    const da=dayOf(a,sect,selIdx),db=dayOf(b,sect,selIdx);
    if(da==null&&db==null)return 0;
    if(da==null)return 1;
    if(db==null)return -1;
    return da-db;
  }).map(it=>rowHTML(sect,it)).join('')||`<tr><td colspan="5" class="empty">${doneN?`Nothing due in ${m} — ${doneN} item${doneN>1?'s':''} here already finished.`:emptyMsg(sect)}</td></tr>`;
  const ths=sect==='recurring'
    ?`<th>Item</th><th>Due day</th><th>Type</th><th class="amt">${m} $</th><th style="width:60px"></th>`
    :sect==='payin4'
    ?`<th>Item</th><th>Next payment</th><th>Payments left</th><th class="amt">${m} due $</th><th style="width:60px"></th>`
    :sect==='oneoff'
    ?`<th>Item</th><th>Date</th><th>Status</th><th class="amt">Amount</th><th style="width:60px"></th>`
    :sect==='card'
    ?`<th>Item</th><th>Date</th><th>Type</th><th class="amt">Amount</th><th style="width:60px"></th>`
    :`<th>Item</th><th>Next payment</th><th>Payments left</th><th class="amt">Monthly $</th><th style="width:60px"></th>`;
  if(sub)return `<div class="subsec">
    <div class="sechead subhead"><div class="tt"><span class="pd" style="background:${cfg.color}"></span>${cfg.title}</div><div class="sectot">${fmt(tot)} / mo${pausedTxt}${doneTxt}</div></div>
    <table><thead><tr>${ths}</tr></thead><tbody>${rows}</tbody></table>
    ${addFormHTML(sect)}
  </div>`;
  return `<div class="section panel">
    <div class="sechead"><div class="tt"><span class="pd" style="background:${cfg.color}"></span>${cfg.title}</div><div class="sectot">${fmt(tot)} / mo · ${m}${pausedTxt}${doneTxt}</div></div>
    <table><thead><tr>${ths}</tr></thead><tbody>${rows}</tbody></table>
    ${addFormHTML(sect)}
    <div style="margin-top:10px"><button class="btn" data-click="toggleAdd('${sect}')">${addOpen[sect]?'Cancel':'+ Add '+addLabel(sect)}</button></div>
  </div>`;
}
// The word used on each list's add button ("loan", "plan", "charge" and so on).
function addLabel(sect){return sect==='affirm'?'loan':sect==='ccplans'?'plan':sect==='payin4'?'Pay in 4 plan':sect==='card'?'charge':sect==='oneoff'?'payment':'expense';}
// The message shown when a list has nothing in it.
function emptyMsg(sect){
  if(sect==='card')return 'No card charges yet. Add a recurring charge (e.g. a subscription) or log a one-time charge.';
  if(sect==='payin4')return 'No Pay in 4 plans yet. Add a purchase split into 4 payments — set the per-payment amount, the first payment date, and how often (weekly or every 2 weeks). The 4 payments are spread across the right calendar months automatically.';
  if(sect==='ccplans')return 'No credit-card plans yet. Add financed card purchases (monthly installment / pay-over-time plans) with the number of payments left.';
  if(sect==='oneoff')return 'No one-time payments yet. Log a single cash payment (e.g. registration, a deposit, a repair) — it counts only in the month of its date and leaves your checking that month.';
  if(sect==='affirm')return 'No installment loans yet. Add a financed purchase (Affirm, Klarna, etc.) with its monthly amount and payments left.';
  return 'Nothing here yet.';
}

// Builds one row of a list. Each kind of item shows different columns.
function rowHTML(sect,it){
  if(editing.sect===sect&&editing.id===it.id)return editRowHTML(sect,it);
  const ev=evalItem(it,sect,selIdx);
  // "off" covers both paused everywhere and turned off for just this month. (A recurring
  // bill turned off for the month shows its own "skipped" tag below.)
  const skip=sect!=='recurring'&&ev.status==='skipped',off=it.on===false||skip;
  const offWord=skip?'skipped':'paused',offPill='<span class="leftpill">'+offWord+'</span>';
  const cls=off?'done':(ev.status==='done'||ev.status==='skipped')?'done':ev.status==='pending'?'pending':'';
  if(sect==='recurring'){
    const badge=it.variable?'<span class="tag var">varies</span>':'';
    const offbadge=off?'<span class="tag">paused</span>':'';
    const startTxt=(it.start&&ev.status==='pending')?(()=>{const s=monthStartIdx(it.start);const ym=idxToYM(s);return `<span class="tag" style="color:var(--gold);border-color:rgba(224,166,78,.4)">starts ${MON[ym.m]} '${String(ym.y).slice(2)}</span>`;})():'';
    const amtTxt=off?'<span style="color:var(--faint)">'+fmt(amountAt(it,billVi(it,selIdx)))+'</span>'
      :(ev.status==='pending'||ev.status==='skipped')?'<span style="color:var(--faint)">'+fmt(amountAt(it,billVi(it,selIdx)))+'</span>'
      :fmt(ev.amt)+(ev.est?' <span class="estmark">est</span>':'')+(ev.spent?' <span class="estmark">'+fmt0(ev.spent)+' logged</span>':'');
    const adj=it.monthAdj&&it.monthAdj[ymKey(billVi(it,selIdx))], shownDay=dayOf(it,sect,selIdx), paidTag=it.paidEarly?'<span class="tag">paid ahead</span>':'';
    const adjTag=adj?`<span class="tag" style="color:var(--gold);border-color:rgba(224,166,78,.4)">${adj.skip?'skipped':'moved'}</span>`:'';
    return `<tr class="${cls}"><td><span class="nmtxt">${esc(it.name)}</span>${badge}${startTxt}${adjTag}${paidTag}${offbadge}</td><td class="mono" style="color:var(--mute)">${shownDay?'day '+shownDay:'—'}</td><td style="color:var(--mute);font-size:12px">${it.variable?'Varies':'Fixed'}</td><td class="amt">${amtTxt}</td>${actions(sect,it)}</tr>`;
  }
  const offbadge=off?'<span class="tag">'+offWord+'</span>':'';
  if(sect==='payin4'){
    const dates=payin4Dates(it);
    const today=new Date();today.setHours(0,0,0,0);
    const remaining=dates.filter(d=>d>=today).length;
    const next=dates.find(d=>d>=today);
    const cnt=dates.length||4;
    const nextTxt=off?'—':(!dates.length?'set date':next?(MON[next.getMonth()]+' '+next.getDate()):'done');
    const leftPill=off?offPill:(!dates.length?'<span class="leftpill">—</span>':remaining>0?'<span class="leftpill">'+remaining+' of '+cnt+' left</span>':'<span class="leftpill">paid off</span>');
    const perTxt=(ev.inMonth>0&&!off)?' <span class="estmark">'+ev.inMonth+'×'+fmt0(it.amount)+'</span>':'';
    const amtCell=(ev.status==='on'&&!off)?fmt(ev.amt)+perTxt:'<span style="color:var(--faint)">'+fmt(ev.amt)+'</span>';
    return `<tr class="${cls}"><td><span class="nmtxt">${esc(it.name)}</span>${offbadge}</td><td class="mono" style="color:var(--mute)">${nextTxt}</td><td>${leftPill}</td><td class="amt">${amtCell}</td>${actions(sect,it)}</tr>`;
  }
  if(sect==='card'){
    const once=(it.kind==='once')||(it.kind==null&&Number(it.left)===1);
    const dateTxt=once?(it.date?fmtDate(it.date):'—'):(nextDue(it)||'—');
    const midCol=off?offPill
      :once?(ev.status==='done'?'<span class="leftpill">finished</span>':ev.status==='pending'?'<span class="leftpill">'+fmtDate(it.date)+'</span>':'<span class="leftpill">one-time</span>')
      :'<span class="leftpill">recurring</span>';
    const amtCell=(ev.status==='on'&&!off)?fmt(it.amount):'<span style="color:var(--faint)">'+fmt(it.amount)+'</span>';
    return `<tr class="${cls}"><td><span class="nmtxt">${esc(it.name)}</span>${offbadge}</td><td class="mono" style="color:var(--mute)">${dateTxt}</td><td>${midCol}</td><td class="amt">${amtCell}</td>${actions(sect,it)}</tr>`;
  }
  if(sect==='oneoff'){
    const dateTxt=it.date?fmtDate(it.date):'—';
    const midCol=off?offPill
      :ev.status==='done'?'<span class="leftpill">finished</span>'
      :ev.status==='pending'?'<span class="leftpill">'+(it.date?fmtDate(it.date):'upcoming')+'</span>'
      :'<span class="leftpill">this month</span>';
    const amtCell=(ev.status==='on'&&!off)?fmt(it.amount):'<span style="color:var(--faint)">'+fmt(it.amount)+'</span>';
    return `<tr class="${cls}"><td><span class="nmtxt">${esc(it.name)}</span>${offbadge}</td><td class="mono" style="color:var(--mute)">${dateTxt}</td><td>${midCol}</td><td class="amt">${amtCell}</td>${actions(sect,it)}</tr>`;
  }
  const leftTxt=off?offPill:(it.left===''||it.left==null)?'<span class="leftpill">ongoing</span>':ev.status==='done'?'<span class="leftpill">paid off</span>':ev.status==='pending'?'<span class="leftpill">starts '+fmtDate(it.date)+'</span>':'<span class="leftpill">'+ev.leftAt+' left</span>';
  return `<tr class="${cls}"><td><span class="nmtxt">${esc(it.name)}</span>${offbadge}</td><td class="mono" style="color:var(--mute)">${off?'—':(nextDue(it)||'—')}</td><td>${leftTxt}</td><td class="amt">${(ev.status==='on'&&!off)?fmt(it.amount):'<span style="color:var(--faint)">'+fmt(it.amount)+'</span>'}</td>${actions(sect,it)}</tr>`;
}
// The pause, edit and delete buttons at the end of a row.
function actions(sect,it){
  const off=it.on===false||isSkipped(it,sect,selIdx);
  const toggle=`<button class="icon-btn" title="${off?'Turn on':isOneTime(it,sect)?'Turn off':'Turn off for this month'}" data-click="toggleOn('${sect}','${it.id}')">${off?'○':'◉'}</button>`;
  return `<td style="text-align:right;white-space:nowrap">${toggle}<button class="icon-btn" data-click="startEdit('${sect}','${it.id}')">✎</button><button class="icon-btn" data-click="del('${sect}','${it.id}')">🗑</button></td>`;
}

// Builds a row in edit mode, with input boxes for that kind of item.
function editRowHTML(sect,it){
  const act=`<td style="text-align:right;white-space:nowrap"><button class="icon-btn" data-click="commitEdit('${sect}','${it.id}')">✓</button><button class="icon-btn" data-click="cancelEdit()">✕</button></td>`;
  const nameI=`<td class="editcell"><input id="ed_name" value="${esc(it.name)}"></td>`;
  if(sect==='recurring'){
    const varies=editTypeTmp!=null?editTypeTmp==='varies':it.variable;
    const m=MON[idxToYM(selIdx).m],key=ymKey(billVi(it,selIdx)),adj=it.monthAdj&&it.monthAdj[key];
    const typeSel=`<td class="editcell"><select id="ed_type" data-change="setEditType(this.value)"><option value="fixed" ${!varies?'selected':''}>Fixed</option><option value="varies" ${varies?'selected':''}>Varies</option></select></td>`;
    const amtCell=varies
      ?`<td class="editcell"><div style="display:flex;gap:5px"><input id="ed_est" class="mono" type="number" value="${amountAt(it,billVi(it,selIdx))||''}" placeholder="est/mo" title="estimate"><input id="ed_actual" class="mono" type="number" value="${esc((it.months&&it.months[key]!=null)?it.months[key]:'')}" placeholder="${m} actual" title="actual for ${m}"></div></td>`
      :`<td class="editcell"><input id="ed_amt" class="mono" type="number" value="${amountAt(it,billVi(it,selIdx))||''}"></td>`;
    return `<tr>${nameI}<td class="editcell"><input id="ed_day" type="number" min="1" max="31" value="${esc(it.day||'')}"></td>${typeSel}${amtCell}${act}</tr>
      <tr><td colspan="5" class="editcell"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--mute)"><select id="ed_adj" style="width:auto" data-change="adjModeChanged(this.value)"><option value="" ${!adj?'selected':''}>Normal</option><option value="skip" ${adj&&adj.skip?'selected':''}>Skip</option><option value="move" ${adj&&adj.day?'selected':''}>Moved to day</option></select><input id="ed_adjday" class="mono" type="number" min="1" max="31" style="width:70px" placeholder="day" value="${esc(adj&&adj.day?adj.day:'')}" ${adj&&adj.day?'':'disabled'}><label style="display:inline-flex;align-items:center;gap:6px;margin-left:10px;cursor:pointer"><input id="ed_early" type="checkbox" style="width:auto;accent-color:var(--gold)" ${it.paidEarly?'checked':''}>Paid from the previous month's last paycheck</label></div>
      <div class="edrow2"><label>Amount change applies<select id="ed_scope" style="width:auto"><option value="from" selected>from ${MON[idxToYM(billVi(it,selIdx)).m]} ${idxToYM(billVi(it,selIdx)).y} on</option><option value="all">to every month</option></select></label><label>Last month<input id="ed_end" type="month" style="width:auto" value="${esc(it.end||'')}" title="Leave blank if it doesn't end"></label></div></td></tr>`;
  }
  if(sect==='payin4'){
    const every=Number(it.every)||7;
    const freqSel=`<td class="editcell"><select id="ed_p4freq"><option value="7" ${every===7?'selected':''}>Weekly</option><option value="14" ${every===14?'selected':''}>Every 2 wks</option></select></td>`;
    return `<tr>${nameI}<td class="editcell"><input id="ed_date" class="datein" type="text" autocapitalize="off" autocorrect="off" data-iso="${esc(it.date||'')}" value="${esc(dispDate(it.date))}" placeholder="7/23" title="first payment"></td>${freqSel}<td class="editcell"><input id="ed_amt" class="mono" type="number" value="${esc(it.amount||'')}" title="$ per payment"></td>${act}</tr>`;
  }
  if(sect==='card'){
    const kind=(it.kind==='once'||(it.kind==null&&Number(it.left)===1))?'once':'recur';
    const kindSel=`<td class="editcell"><select id="ed_cardkind"><option value="recur" ${kind!=='once'?'selected':''}>Recurring</option><option value="once" ${kind==='once'?'selected':''}>One-time</option></select></td>`;
    return `<tr>${nameI}<td class="editcell"><input id="ed_date" class="datein" type="text" autocapitalize="off" autocorrect="off" data-iso="${esc(it.date||'')}" value="${esc(dispDate(it.date))}" placeholder="7/23"></td>${kindSel}<td class="editcell"><input id="ed_amt" class="mono" type="number" value="${esc(it.amount||'')}"></td>${act}</tr>`;
  }
  if(sect==='oneoff'){
    return `<tr>${nameI}<td class="editcell"><input id="ed_date" class="datein" type="text" autocapitalize="off" autocorrect="off" data-iso="${esc(it.date||'')}" value="${esc(dispDate(it.date))}" placeholder="7/23"></td><td class="editcell" style="color:var(--faint);font-size:11px">one-time</td><td class="editcell"><input id="ed_amt" class="mono" type="number" value="${esc(it.amount||'')}"></td>${act}</tr>`;
  }
  const leftPh=sect==='payin4'?'4':'# payments';
  return `<tr>${nameI}<td class="editcell"><input id="ed_date" class="datein" type="text" autocapitalize="off" autocorrect="off" data-iso="${esc(it.date||'')}" value="${esc(dispDate(it.date))}" placeholder="7/23"></td><td class="editcell"><input id="ed_left" type="number" min="0" placeholder="${leftPh}" value="${esc(it.left??'')}"></td><td class="editcell"><input id="ed_amt" class="mono" type="number" value="${esc(it.amount||'')}"></td>${act}</tr>`;
}

// Builds the "add" form for a list, if it is open.
function addFormHTML(sect){
  if(!addOpen[sect])return '';
  if(sect==='recurring')return `<div class="addrow" style="grid-template-columns:1.3fr .6fr .8fr .8fr .9fr auto"><input id="af_name" placeholder="e.g. Water"><input id="af_day" type="number" min="1" max="31" placeholder="Due day"><select id="af_type"><option value="fixed">Fixed</option><option value="varies">Varies</option></select><input id="af_amt" class="mono" type="number" placeholder="Amount / est"><input id="af_start" type="month" title="Optional: month it starts"><button class="btn" data-click="addItem('recurring')">Save</button></div>`;
  if(sect==='payin4')return `<div class="addrow" style="grid-template-columns:1.3fr 1fr .9fr .9fr auto"><input id="af_name" placeholder="e.g. Groceries"><input id="af_date" class="datein" type="text" autocapitalize="off" autocorrect="off" placeholder="7/23" title="first payment date"><select id="af_p4freq"><option value="7">Weekly</option><option value="14">Every 2 weeks</option></select><input id="af_amt" class="mono" type="number" placeholder="$ per payment"><button class="btn" data-click="addItem('payin4')">Save</button></div>`;
  if(sect==='card')return `<div class="addrow" style="grid-template-columns:.9fr 1.4fr 1fr .9fr auto"><select id="af_cardkind"><option value="recur">Recurring</option><option value="once">One-time</option></select><input id="af_name" placeholder="e.g. Streaming / Dinner"><input id="af_date" class="datein" type="text" autocapitalize="off" autocorrect="off" placeholder="7/23" title="charge date (one-time) or start month (recurring, optional)"><input id="af_amt" class="mono" type="number" placeholder="Amount"><button class="btn" data-click="addItem('card')">Save</button></div>`;
  if(sect==='oneoff')return `<div class="addrow" style="grid-template-columns:1.4fr 1fr .9fr auto"><input id="af_name" placeholder="e.g. Vehicle registration"><input id="af_date" class="datein" type="text" autocapitalize="off" autocorrect="off" placeholder="7/23" title="date paid — counts only in this month"><input id="af_amt" class="mono" type="number" placeholder="Amount"><button class="btn" data-click="addItem('oneoff')">Save</button></div>`;
  const namePh=sect==='affirm'?'e.g. Furniture':'e.g. Laptop installments';
  const leftPh=sect==='payin4'?'4':'# payments';
  return `<div class="addrow" style="grid-template-columns:1.4fr 1fr .9fr .9fr auto"><input id="af_name" placeholder="${namePh}"><input id="af_date" class="datein" type="text" autocapitalize="off" autocorrect="off" placeholder="7/23"><input id="af_left" type="number" min="0" placeholder="${leftPh}"><input id="af_amt" class="mono" type="number" placeholder="Amount"><button class="btn" data-click="addItem('${sect}')">Save</button></div>`;
}

// Makes text safe to put on the page, so a name containing < or " can't be read as code. Names
// shown on screen go through this.
// Makes text safe to put inside HTML, including inside a quoted attribute. Every value that
// comes from saved data, an imported file or something typed must go through this (or
// through fmt/fmt0, which only ever produce numbers) before it reaches innerHTML.
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
// Next payment date (today or later) for something billed monthly from its start date.
function nextDue(it){
  const st=parseStart(it.date);if(st==null)return null;
  const dd=Number(String(it.date).split('-')[2])||1,cur=curIdx(),today=dayNumToDate(todayNum()).d;
  let v=Math.max(st,cur);
  if(v===cur&&Math.min(dd,daysInMonth(v))<today)v++;
  const hasLeft=it.left!==''&&it.left!=null&&!isNaN(Number(it.left));
  if(hasLeft&&v>st+Number(it.left)-1)return null;
  return MON[idxToYM(v).m]+' '+Math.min(dd,daysInMonth(v));
}
// "2026-11-13" to "Nov 13".
function fmtDate(d){const p=d.split('-');return MON[Number(p[1])-1]+' '+Number(p[2]);}

// ========== BUTTONS AND INPUT BOXES ==========
// Month navigation: jump to a month, previous, next, back to today.
window.selectMonth=vi=>{selIdx=vi;render();};
document.getElementById('prevM').onclick=()=>{selIdx--;render();};
document.getElementById('nextM').onclick=()=>{selIdx++;render();};
document.getElementById('todayBtn').onclick=()=>{selIdx=curIdx();render();};
// Opens or closes a list's add form.
window.toggleAdd=sect=>{addOpen[sect]=!addOpen[sect];renderSections();};
// Remembers the Fixed/Varies choice while a row is being edited.
window.setEditType=v=>{editTypeTmp=v;renderSections();};
// Adds a new item to a list from its add form.
window.addItem=sect=>{
  const name=document.getElementById('af_name').value.trim();if(!name)return;
  const amount=Number(document.getElementById('af_amt').value)||0;
  let it={id:uid(),name,amount,on:true};
  if(sect==='recurring'){it.day=Number(document.getElementById('af_day').value)||null;it.variable=document.getElementById('af_type').value==='varies';it.months={};const st=document.getElementById('af_start');if(st&&st.value)it.start=st.value;}
  else if(sect==='payin4'){it.date=dateVal('af_date');it.every=Number(document.getElementById('af_p4freq').value)||7;it.count=4;}
  else if(sect==='card'){const kind=document.getElementById('af_cardkind').value;const dv=dateVal('af_date');if(kind==='once'){it.kind='once';it.date=dv||todayISO();it.left=1;}else{it.kind='recur';it.date=dv||'';it.left='';}}
  else if(sect==='oneoff'){it.date=dateVal('af_date')||todayISO();}
  else{it.date=dateVal('af_date');const lv=document.getElementById('af_left').value;it.left=lv===''?(sect==='payin4'?4:''):Number(lv);}
  S[sect].push(it);addOpen[sect]=false;save();render();
};
// Start editing a row; pause or resume an item; cancel an edit.
window.startEdit=(sect,id)=>{editing={sect,id};editTypeTmp=null;renderSections();};
// The on/off button turns an item off for the month you are viewing only; other months
// are untouched. A one-time item has only one month, so it is simply switched off or on.
// An item paused everywhere by an older version is switched back on first.
window.toggleOn=(sect,id)=>{
  const it=S[sect].find(x=>x.id===id);if(!it)return;
  if(isOneTime(it,sect)||it.on===false)it.on=it.on===false;
  else{
    const k=skipKey(it,sect,selIdx);
    if(!it.monthAdj)it.monthAdj={};
    if(it.monthAdj[k]&&it.monthAdj[k].skip)delete it.monthAdj[k];else it.monthAdj[k]={skip:true};
  }
  save();render();
};
window.cancelEdit=()=>{editing={sect:null,id:null};editTypeTmp=null;renderSections();};
// Saves an edited row. For a recurring bill this also handles: paid from the previous month's
// last paycheck, an amount change from this month on or for every month, a last month, skip or
// move for one month, and the actual amount for a bill that varies.
window.commitEdit=(sect,id)=>{
  const it=S[sect].find(x=>x.id===id);if(!it)return;
  it.name=document.getElementById('ed_name').value||it.name;
  if(sect==='recurring'){
    it.day=Number(document.getElementById('ed_day').value)||null;
    if(!it.monthAdj)it.monthAdj={};
    it.paidEarly=document.getElementById('ed_early').checked;
    const scope=document.getElementById('ed_scope').value,bk=billVi(it,selIdx);
    // "from this month on" records a change instead of rewriting past months
    const setAmt=v=>{if(scope==='all'){it.amount=v;it.amountFrom={};}else if(Math.abs(v-amountAt(it,bk))>0.004){if(!it.amountFrom)it.amountFrom={};it.amountFrom[ymKey(bk)]=v;}};
    {const ev_=document.getElementById('ed_end').value;if(/^\d{4}-\d{2}$/.test(ev_))it.end=ev_;else delete it.end;}
    {const k=ymKey(billVi(it,selIdx)),mode=document.getElementById('ed_adj').value,ad=Math.floor(Number(document.getElementById('ed_adjday').value));
     if(mode==='skip')it.monthAdj[k]={skip:true};
     else if(mode==='move'&&ad>=1&&ad<=31)it.monthAdj[k]={day:ad};
     else delete it.monthAdj[k];}
    const varies=editTypeTmp!=null?editTypeTmp==='varies':it.variable;
    it.variable=varies;
    if(varies){
      setAmt(Number(document.getElementById('ed_est').value)||0);
      if(!it.months)it.months={};
      const key=ymKey(billVi(it,selIdx)),av=document.getElementById('ed_actual').value;
      if(av==='')delete it.months[key];else it.months[key]=Number(av)||0;
    }else setAmt(Number(document.getElementById('ed_amt').value)||0);
  }else if(sect==='payin4'){
    it.amount=Number(document.getElementById('ed_amt').value)||0;
    it.date=dateVal('ed_date');
    it.every=Number(document.getElementById('ed_p4freq').value)||7;
    if(!it.count)it.count=4;
  }else if(sect==='card'){
    const kind=document.getElementById('ed_cardkind').value;
    it.amount=Number(document.getElementById('ed_amt').value)||0;
    const dv=dateVal('ed_date');
    if(kind==='once'){it.kind='once';it.date=dv||todayISO();it.left=1;}
    else{it.kind='recur';it.date=dv||'';it.left='';}
  }else if(sect==='oneoff'){
    it.amount=Number(document.getElementById('ed_amt').value)||0;
    it.date=dateVal('ed_date')||it.date;
  }else{
    it.amount=Number(document.getElementById('ed_amt').value)||0;
    it.date=dateVal('ed_date');
    const lv=document.getElementById('ed_left').value;it.left=lv===''?'':Number(lv);
  }
  editing={sect:null,id:null};editTypeTmp=null;save();render();
};
// Deletes an item after asking. Anything that repeats asks which months to remove it from.
window.del=(sect,id)=>{
  const it=S[sect].find(x=>x.id===id);if(!it)return;
  if(!isOneTime(it,sect)){
    const ml=MONL[idxToYM(selIdx).m],b=how=>`<button class="btn sm" data-click="delBill('${sect}','${it.id}','${how}')">`;
    showModal(`<h2>Remove "${esc(it.name)}"</h2><p class="ph">Which months should it be removed from?</p>
      <div style="display:flex;flex-direction:column;gap:8px">${b('month')}${ml} only</button>${b('later')}${ml} and every month after</button>${b('all')}Every month (delete it)</button></div>
      <div class="imp-foot"><span></span><button class="btn sm" data-click="closeModal()">Cancel</button></div>`);
    return;
  }
  if(!confirm(`Delete "${it.name}"? This can't be undone.`))return;
  S[sect]=S[sect].filter(x=>x.id!==id);save();render();
};
// Carries out the choice made in the remove dialog:
//   month - turn it off for the month being viewed; later - set its last month to the
//   month before, so earlier months keep it; all - delete it completely. "later" on an
//   item that only starts in the viewed month or after leaves nothing, so it is deleted.
window.delBill=(sect,id,how)=>{
  const it=S[sect].find(x=>x.id===id);if(!it)return;
  const vi=sect==='recurring'?billVi(it,selIdx):selIdx,st=sect==='recurring'?monthStartIdx(it.start):parseStart(it.date);
  if(how==='month'){if(!it.monthAdj)it.monthAdj={};it.monthAdj[skipKey(it,sect,selIdx)]={skip:true};}
  else if(how==='later'&&!(st!=null&&st>=vi))it.end=ymKey(vi-1);
  else S[sect]=S[sect].filter(x=>x.id!==id);
  closeModal();save();render();
};
// Settings boxes: paycheck amount, a known payday, take-home for the month being viewed (and
// its clear button), checking balance and its date. Typing saves after a short pause.
// Paycheck and card payment changes apply from the month being viewed on.
function setFrom(obj,key,v){const f=obj[key+'From']||(obj[key+'From']={});f[ymKey(selIdx)]=v;}
let inT;document.getElementById('paycheck').oninput=e=>{setFrom(S,'paycheck',Number(e.target.value)||0);clearTimeout(inT);inT=setTimeout(()=>{save();render();},400);};
let inOvT;document.getElementById('incOverride').oninput=e=>{
  const key=ymKey(selIdx),v=e.target.value;
  if(!S.incomeMonths)S.incomeMonths={};
  if(v==='')delete S.incomeMonths[key];else S.incomeMonths[key]=Number(v)||0;
  clearTimeout(inOvT);inOvT=setTimeout(()=>{save();render();},400);
};
document.getElementById('incOvClear').onclick=()=>{
  const key=ymKey(selIdx);
  if(S.incomeMonths)delete S.incomeMonths[key];
  document.getElementById('incOverride').value='';
  save();render();
};
document.getElementById('chkAmt').oninput=e=>{
  const v=e.target.value.trim();
  S.checking.amount=v===''||!isFinite(Number(v))?null:Number(v);
  S.checking.date=todayISO();document.getElementById('chkDate').value=S.checking.date;
  clearTimeout(inT);inT=setTimeout(()=>{save();},400);
};
document.getElementById('chkDate').onchange=e=>{if(/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)){S.checking.date=e.target.value;save();}};
// Flexible date fields (class="datein") normalize to M/D/YY on blur; unparseable text gets a red border
// instead of silently being dropped. focusout is used (not blur) since it bubbles for delegation.
document.addEventListener('focusout',e=>{
  const el=e.target;
  if(!el.classList||!el.classList.contains('datein'))return;
  const v=el.value.trim();
  if(!v){el.classList.remove('invalid');el.dataset.iso='';return;}
  const iso=parseFlexDate(v,selIdx);
  if(iso){el.value=dispDate(iso);el.dataset.iso=iso;el.classList.remove('invalid');}
  else el.classList.add('invalid');
});
// ========== BACKUP ==========
// Downloads all your data as a file named cashflow-YYYY-MM-DD.json and records today as the
// date of your last backup.
function doExport(){
  S.lastExport=todayISO();
  const b=new Blob([JSON.stringify(S,null,2)],{type:'application/json'}),url=URL.createObjectURL(b),a=document.createElement('a');
  a.href=url;a.download='cashflow-'+todayISO()+'.json';document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
  save();render();
}
window.doExport=doExport;
// ========== PAYMENT REMINDERS ==========
// A calendar file (.ics) with every dated payment from today to the end of next month, one
// all-day event each, e.g. "Phone · $80.00". Google Calendar can import it. Bills a statement
// showed as paid are left out. Names come from saved data, so they are escaped for the file
// format and line breaks are removed: a name can't add lines of its own to the file.
function remindersICS(){
  const from=todayNum(),t=dayNumToDate(from),to=monthEndNum(ymKey(mi(t.y,t.m)+1));
  const ics=v=>String(v).replace(/[\x00-\x1f\x7f]+/g,' ').replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,');
  const ymd=n=>{const d=dayNumToDate(n);return d.y+String(d.m+1).padStart(2,'0')+String(d.d).padStart(2,'0');};
  // lines over 75 characters are folded onto the next line, as the format requires
  const fold=l=>{let o='';while(l.length>74){o+=l.slice(0,74)+'\r\n ';l=l.slice(74);}return o+l;};
  const now=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+/,'');
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Cashflow//Payment reminders//EN','CALSCALE:GREGORIAN','X-WR-CALNAME:Cashflow payments'];
  upcomingBills(from,to).forEach(i=>{
    lines.push('BEGIN:VEVENT',
      // the same payment gets the same id each time, so a calendar can tell it is not new
      'UID:'+i.sect+'-'+i.id+'-'+ymd(i.n)+'@cashflow',
      'DTSTAMP:'+now,'DTSTART;VALUE=DATE:'+ymd(i.n),'DTEND;VALUE=DATE:'+ymd(i.n+1),
      'SUMMARY:'+ics(i.name+' · '+(i.est?'about ':'')+fmt(i.amount)),
      'TRANSP:TRANSPARENT','END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n')+'\r\n';
}
document.getElementById('remindersBtn').onclick=()=>{
  const b=new Blob([remindersICS()],{type:'text/calendar'}),url=URL.createObjectURL(b),a=document.createElement('a');
  a.href=url;a.download='cashflow-reminders-'+todayISO()+'.ics';document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
};
document.getElementById('exportBtn').onclick=doExport;
document.getElementById('importBtn').onclick=()=>document.getElementById('importFile').click();
// The largest file either import will read. A real backup or statement is far smaller; the
// cap stops a huge or wrong file from freezing the page.
const MAX_IMPORT_BYTES=10*1024*1024;
function tooBig(f){
  if(f.size<=MAX_IMPORT_BYTES)return false;
  showModal(`<h2>That file is too large</h2><p class="ph">${esc(f.name)} is over 10 MB, so it was not opened. Nothing was changed.</p><div class="imp-foot"><span></span><button class="btn" data-click="closeModal()">OK</button></div>`);
  return true;
}
// Where the data from just before an import is kept, so the import can be undone.
const PREV_KEY=KEY+':before-import';
// A backup file that has been read but not yet confirmed.
let IMPORT_PENDING=null;
// Why a file can't be imported: 'notBackup' if it isn't a cashflow backup, 'newer' if a newer
// version of the app saved it (this page could lose what it doesn't know), else ''.
function backupProblem(obj){
  const known=['recurring','affirm','payin4','ccplans','oneoff','card','ccBalances'];
  if(!obj||typeof obj!=='object'||Array.isArray(obj)||!known.some(k=>Array.isArray(obj[k])))return 'notBackup';
  if(dataVersion(obj)>DATA_VERSION)return 'newer';
  return '';
}
// One line describing how much is in a set of data, for the import preview.
function dataSummary(o){const n=k=>Array.isArray(o[k])?o[k].length:0;return `${n('recurring')} recurring bills · ${n('affirm')+n('ccplans')+n('payin4')} installment plans · ${n('oneoff')} one-time payments · ${n('card')} card charges · ${n('ccBalances')} cards`;}
// A backup file was chosen: check that it looks like a cashflow backup, then show a preview
// and ask before replacing anything.
document.getElementById('importFile').onchange=e=>{
  const f=e.target.files[0];if(!f)return;
  if(tooBig(f)){e.target.value='';return;}
  const rd=new FileReader();
  rd.onload=()=>{
    let obj=null;try{obj=JSON.parse(rd.result);}catch(err){}
    const why=backupProblem(obj);
    if(why){
      showModal(`<h2>That file can't be imported</h2><p class="ph">${esc(f.name)} ${why==='newer'
        ?`was saved by a newer version of this app (version ${dataVersion(obj)}; this page is version ${DATA_VERSION}). Reload the page to get the newest version, then import it again.`
        :"isn't a cashflow backup."} Nothing was changed.</p><div class="imp-foot"><span></span><button class="btn" data-click="closeModal()">OK</button></div>`);
      return;
    }
    IMPORT_PENDING=obj;
    showModal(`<h2>Replace your data with this backup?</h2>
      <p class="ph"><strong>${esc(f.name)}</strong>${obj.lastExport?' · exported '+esc(String(obj.lastExport)):''}</p>
      <div class="imp-grp"><span>In the backup</span></div><div class="note-block" style="margin-top:0">${dataSummary(obj)}</div>
      <div class="imp-grp"><span>What's here now (will be replaced)</span></div><div class="note-block" style="margin-top:0">${dataSummary(S)}</div>
      <p class="note-block">Your current data is kept, so you can undo this from Settings.</p>
      <div class="imp-foot"><span></span><span style="display:flex;gap:8px"><button class="btn sm" data-click="closeModal()">Cancel</button><button class="btn" data-click="confirmImport()">Replace my data</button></span></div>`);
  };
  rd.readAsText(f);e.target.value='';
};
// Replaces your data with the backup, keeping the old data so it can be restored.
window.confirmImport=async()=>{
  if(!IMPORT_PENDING)return;
  try{await store.set(PREV_KEY,JSON.stringify({at:todayISO(),data:S}));}catch(e){}
  S=normalize(IMPORT_PENDING);IMPORT_PENDING=null;payoffStrategy=S.payoffStrategy;
  closeModal();await save();render();
};
// Undo last import: swaps the current data with the copy kept from before it.
window.restorePrev=async()=>{
  let p=null;try{const r=await store.get(PREV_KEY);p=r&&r.value?JSON.parse(r.value):null;}catch(e){}
  if(!p||!p.data)return;
  if(dataVersion(p.data)>DATA_VERSION){showBanner('That copy was saved by a newer version of this app. Reload the page to get the newest version, then undo again.','warn');return;}
  const cur=JSON.stringify({at:todayISO(),data:S});
  S=normalize(p.data);payoffStrategy=S.payoffStrategy;
  try{await store.set(PREV_KEY,cur);}catch(e){}
  await save();render();
};

/* ---------- Chase statement import (CSV) ----------
   Runs entirely in the browser. Keeps only date / cleaned name / amount
   from checked rows; the raw file, balances, and refs are never stored. */
// Splits the text of a CSV file into rows and columns, handling quoted values.
function csvParse(text){
  const rows=[];let row=[],cur='',q=false;
  text=String(text).replace(/^\uFEFF/,'');
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(q){ if(c==='"'){ if(text[i+1]==='"'){cur+='"';i++;} else q=false; } else cur+=c; }
    else if(c==='"')q=true;
    else if(c===','){row.push(cur);cur='';}
    else if(c==='\n'||c==='\r'){ if(c==='\r'&&text[i+1]==='\n')i++; row.push(cur);cur=''; if(row.some(f=>f.trim()!==''))rows.push(row); row=[]; }
    else cur+=c;
  }
  row.push(cur); if(row.some(f=>f.trim()!==''))rows.push(row);
  return rows;
}
// US state codes, removed from the end of merchant names.
const IMP_STATE=/\b(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)$/;
// Tidies a bank description into a short merchant name: strips ids, dates, phone and store
// numbers and payment-processor prefixes, and fixes ALL CAPS.
function cleanDesc(raw){
  let d=String(raw).replace(/\s+/g,' ').trim();
  const refs=[]; d=d.replace(/\(\.\.\.(\d{4})\)/g,(m,n)=>{refs.push(n);return '\u0001'+(refs.length-1)+'\u0001';});
  d=d.replace(/\b(WEB|PPD|TEL|CCD)\s+ID:?\s*\S+/gi,' ');
  d=d.replace(/^\s*(POS DEBIT|RECURRING PAYMENT|CHECKCARD|DEBIT CARD PURCHASE|PURCHASE AUTHORIZED ON)\b/i,' ');
  d=d.replace(/^\s*(SQ|TST|SP\+AFF|SP|PY|PP|IN|EB|GOOGLE|PAYPAL|CKE)\s*\*\s*/i,'');
  d=d.replace(/\b\d{1,2}\/\d{1,2}\b/g,' ');
  d=d.replace(/\b\d{3}-\d{3,7}(-\d{4})?\b/g,' ');
  d=d.replace(/#\s?\d+/g,' ');
  d=d.replace(/\b\d{4,}\b/g,' ');
  d=d.replace(/\s+/g,' ').trim().replace(IMP_STATE,'').trim();
  d=d.split(' ').map(w=>w.length>2&&w===w.toUpperCase()?w[0]+w.slice(1).toLowerCase():w).join(' ');
  d=d.replace(/\u0001(\d+)\u0001/g,(m,i)=>'(...'+refs[Number(i)]+')');
  if(d.length>40)d=d.slice(0,40).trim();
  return d||'Imported payment';
}
// Where an imported purchase should go: the bill you picked for this merchant last time,
// else a likely everyday bill by name, else One-time payments.
const DEST_GUESS=[
  [/shell|exxon|conoco|chevron|7-?eleven|sinclair|maverik|phillips 66|circle k|valero|bp\b|fuel|\bgas\b/i,/^gas|fuel/i],
  [/sprouts|king soopers|safeway|whole ?foods|trader joe|grocer|natural grocers|aldi|kroger|costco|h-?e-?b|albertsons|market/i,/grocer/i],
  [/restaurant|cafe|coffee|starbucks|\bbar\b|grill|pizza|taco|chipotle|doordash|uber ?eats|grubhub|brew|kitchen/i,/dining|discretionary|fun|eat/i],
];
// When the bank file has a Category column, it decides first: [category, which budget].
const CAT_GUESS=[
  [/grocer/i,/grocer/i],
  [/^gas|fuel/i,/^gas|fuel/i],
  [/dining|restaurant|drink|coffee|entertainment|alcohol|bar|fun/i,/dining|discretionary|fun|eat/i],
];
// Categories that are payments on a debt, which the app already tracks under Installments,
// Pay in 4 or Cards. They are listed but not imported unless you tick them.
const DEBT_CAT=/debt|loan|credit card payment|transfer/i;
// Adds one purchase to an everyday budget: raises that month's total and keeps the detail.
function logPurchase(it,date,name,amount,cat){
  const k=date.slice(0,7);
  it.spent[k]=Math.round(((Number(it.spent[k])||0)+amount)*100)/100;
  if(!it.logged)it.logged={};
  if(!Array.isArray(it.logged[k]))it.logged[k]=[];
  const row={id:uid(),date,name:String(name||'Logged').slice(0,80),amount};if(cat)row.cat=String(cat).slice(0,40);
  it.logged[k].push(row);
}
// Your everyday budgets: bills that vary and have no fixed day (Groceries, Gas).
function everydayBills(){return (S.recurring||[]).filter(it=>it.variable&&it.day==null);}
// Picks where one imported purchase goes, using the rules described above.
function guessDest(name,cat){
  if(cat)for(const [re,bill] of CAT_GUESS){if(re.test(cat)){const it=everydayBills().find(x=>bill.test(x.name));if(it)return it.id;}}
  // hasOwn: a merchant called "constructor" or "__proto__" must not match built-in properties.
  const m=Object.prototype.hasOwnProperty.call(S.merchantMap,name)?S.merchantMap[name]:undefined;
  if(m==='oneoff')return 'oneoff';
  if(m&&everydayBills().some(it=>it.id===m))return m;
  for(const [re,bill] of DEST_GUESS){if(re.test(name)){const it=everydayBills().find(x=>bill.test(x.name));if(it)return it.id;}}
  return 'oneoff';
}
// Reads a Chase checking export. Keeps money going out, ignores deposits, and marks each row
// as a likely purchase (ticked), a likely autopay you already track (unticked), or already
// imported (unticked).
function parseChaseCSV(text){
  const rows=csvParse(text);
  if(rows.length<2)return null;
  const hdr=rows[0].map(h=>h.trim().toLowerCase());
  const ix={det:hdr.indexOf('details'),date:hdr.indexOf('posting date'),desc:hdr.indexOf('description'),amt:hdr.indexOf('amount'),type:hdr.indexOf('type'),cat:hdr.indexOf('category'),bal:hdr.indexOf('balance')};
  if(ix.date<0||ix.desc<0||ix.amt<0)return null;
  const existing=new Set((S.oneoff||[]).map(it=>(it.date||'')+'|'+(Number(it.amount)||0).toFixed(2)));
  const lastDest={};
  const txns=[],all=[];let credits=0;
  for(let i=1;i<rows.length;i++){
    const r=rows[i];if(r.length<=Math.max(ix.date,ix.desc,ix.amt))continue;
    const det=(ix.det>=0?String(r[ix.det]):'').trim().toUpperCase();
    const amtRaw=Number(String(r[ix.amt]).replace(/[$,]/g,''));
    if(!isFinite(amtRaw)||amtRaw===0)continue;
    const m=String(r[ix.date]).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if(!m)continue;
    const date=m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0');
    // every row, money in and out, for the balance check; a pending row has no balance
    const balTxt=ix.bal>=0?String(r[ix.bal]==null?'':r[ix.bal]).replace(/[$,\s]/g,''):'';
    all.push({n:isoDayNum(date),amt:det==='CREDIT'?Math.abs(amtRaw):amtRaw,bal:balTxt!==''&&isFinite(Number(balTxt))?Number(balTxt):null});
    if(det==='CREDIT'||amtRaw>0){credits++;continue;}
    const type=(ix.type>=0?String(r[ix.type]):'').trim().toUpperCase();
    const amount=Math.abs(amtRaw);
    const cat=(ix.cat>=0?String(r[ix.cat]||''):'').trim();
    let group='buy',why='';
    // A category from the file says what the row is; without one, guess from the payment type.
    if(cat&&DEBT_CAT.test(cat)){group='skip';why='debt payment — likely already in Installments, Pay in 4 or Cards';}
    else if(cat){}
    else if(type==='LOAN_PMT'){group='skip';why='autopay — likely your Pay in 4 section';}
    else if(type==='ACH_DEBIT'){group='skip';why='autopay/bill — likely Recurring or Installments';}
    const name=cleanDesc(r[ix.desc]),key=date+'|'+amount.toFixed(2)+'|'+name;
    const wasImported=Object.prototype.hasOwnProperty.call(S.imported,key);
    const dup=existing.has(date+'|'+amount.toFixed(2))||wasImported;
    // Already imported into an everyday budget before purchases were kept one by one: that
    // budget has the amount in its total but no row for it. Importing it again adds the row
    // (the detail) without counting the money a second time.
    const was=wasImported&&Object.prototype.hasOwnProperty.call(S.merchantMap,name)?S.merchantMap[name]:null;
    const bill=was&&everydayBills().find(x=>x.id===was),k=date.slice(0,7);
    const fill=!!(bill&&!discRows(bill,k).some(r=>r.date===date&&r.name===name&&Math.abs((Number(r.amount)||0)-amount)<0.005)&&discEarlier(bill,k)+0.004>=amount);
    if(fill)txns.push({date,name,key,amount,cat,group:'buy',dest:bill.id,fill:true,why:'already counted, adds the detail',sel:true});
    else txns.push({date,name,key,amount,cat,group,dup,dest:guessDest(name,cat),why:dup?'already imported or a similar entry exists':why,sel:group==='buy'&&!dup});
  }
  // Rows that look like a bill you already track: mark that bill paid instead of adding them.
  const used=new Set();
  txns.forEach(t=>{
    if(t.fill||t.dup)return;
    if(t.group!=='skip'&&t.dest!=='oneoff')return;
    const hit=matchBill(t,t.group==='skip',used);
    if(!hit)return;
    used.add(hit.key);
    Object.assign(t,{group:'paid',dest:'paid',match:hit,sel:true,why:''});
  });
  const order={paid:0,buy:1,skip:2};
  txns.sort((a,b)=>a.group===b.group?(a.date<b.date?1:-1):order[a.group]-order[b.group]);
  return {txns,credits,bal:statementBalance(all)};
}
// The checking balance a statement shows: the newest balance in the file, less any pending
// rows (they have no balance yet). Only offered if every balance in the file follows from the
// one before it; otherwise ok is false and nothing is changed.
function statementBalance(all){
  const posted=all.filter(r=>r.bal!=null);
  if(!posted.length)return null;
  // Chase lists newest first; check the dates rather than assume it
  const ord=all[0].n>=all[all.length-1].n?posted.slice().reverse():posted;
  let ok=true;
  for(let i=1;i<ord.length;i++)if(Math.abs(ord[i].bal-(ord[i-1].bal+ord[i].amt))>0.005){ok=false;break;}
  const pending=Math.round(all.filter(r=>r.bal==null).reduce((t,r)=>t+r.amt,0)*100)/100;
  const n=Math.max(...all.map(r=>r.n)),t=dayNumToDate(n);
  const date=t.y+'-'+String(t.m+1).padStart(2,'0')+'-'+String(t.d).padStart(2,'0');
  const newer=!!(S.checking&&S.checking.date&&S.checking.amount!=null&&isoDayNum(S.checking.date)>n);
  return {ok,posted:ord[ord.length-1].bal,pending,amount:Math.round((ord[ord.length-1].bal+pending)*100)/100,date,newer,sel:ok&&!newer};
}
// Words in a bill's name that a bank description might contain ("Xcel Energy" for Energy).
const BILL_STOP=new Set(['payment','payments','card','loan','bill','monthly','credit','plan','fund','with','from']);
function billWords(name){return String(name).toLowerCase().replace(/\(.*?\)/g,' ').split(/[^a-z]+/).filter(w=>w.length>=4&&!BILL_STOP.has(w));}
// The bill a statement row most likely paid: due within 7 days of the row's date, not marked
// paid yet, and the same amount (within $1). A row the bank calls an autopay or debt payment
// (byName) can also match a bill by its name, for a card or bill paid a different amount than
// planned. A purchase needs the amount to match. Returns {key, name, n} or null.
function matchBill(t,byName,used){
  const n0=isoDayNum(t.date),v0=monthStartIdx(t.date.slice(0,7)),desc=t.name.toLowerCase();
  let best=null;
  for(let v=v0-1;v<=v0+1;v++){
    const {y,m}=idxToYM(v);
    calItems(v).forEach(i=>{
      if(i.day==null||i.bought||i.paidOn)return;
      const key=occKey(i,v);if(used.has(key))return;
      const n=dayNum(y,m,i.day),dd=Math.abs(n-n0);if(dd>7)return;
      const amtOk=Math.abs(i.amount-t.amount)<=1;
      const nameOk=byName&&billWords(i.name).some(w=>desc.includes(w));
      if(!amtOk&&!nameOk)return;
      // best: amount and name; then amount only; then name only; nearest date breaks ties
      const score=amtOk&&nameOk?0:amtOk?1:2;
      if(!best||score<best.score||(score===best.score&&dd<best.dd))best={key,name:i.name,n,score,dd};
    });
  }
  return best&&{key:best.key,name:best.name,n:best.n};
}
// The statement currently being reviewed.
let IMP=null;
// Draws the import review dialog: each row with a tick box and a choice of where it goes.
function impRender(){
  let bg=document.getElementById('impModal');
  if(!bg){bg=document.createElement('div');bg.className='modal-bg';bg.id='impModal';document.body.appendChild(bg);}
  const buys=IMP.txns.filter(t=>t.group==='buy'),skips=IMP.txns.filter(t=>t.group==='skip'),paids=IMP.txns.filter(t=>t.group==='paid');
  const selected=IMP.txns.filter(t=>t.sel),sum=selected.reduce((s,t)=>s+t.amount,0);
  const bills=everydayBills(),B=IMP.bal,balOn=!!(B&&B.ok&&B.sel);
  const rowHTML=t=>{const i=IMP.txns.indexOf(t);
    const sel=`<select data-change="impDest(${i},this.value)" title="Where this goes">${t.match?`<option value="paid"${t.dest==='paid'?' selected':''}>Paid: ${esc(t.match.name)} (${fmtDay(t.match.n)})</option>`:''}<option value="oneoff"${t.dest==='oneoff'?' selected':''}>One-time payment</option>${bills.map(b=>`<option value="${esc(b.id)}"${t.dest===b.id?' selected':''}>${esc(b.name)}</option>`).join('')}</select>`;
    return `<div class="imp-row${t.sel?'':' off'}"><input type="checkbox" ${t.sel?'checked':''} data-change="impToggle(${i})" aria-label="Import this row"><span class="d">${fmtDate(t.date)}</span><span class="n">${esc(t.name)}${t.why?` <span class="why">${esc(t.why)}</span>`:''}</span>${sel}<span class="a">${fmt(t.amount)}</span></div>`;};
  bg.innerHTML=`<div class="modal">
    <h2>Import bank statement</h2>
    <p class="ph">Pick where each purchase goes. Sending groceries, gas, or dining to that everyday bill counts it toward the month's spending instead of adding it on top of your estimate. Only the date, name, and amount are kept, and nothing leaves this device.${IMP.credits?` ${IMP.credits} deposit/credit row${IMP.credits>1?'s':''} ignored.`:''}</p>
    ${B?(B.ok?`<label class="imp-row imp-bal${balOn?'':' off'}"><input type="checkbox" ${balOn?'checked':''} data-change="impBal(this.checked)" aria-label="Update checking balance"><span class="n">Update checking to <strong>${fmt(B.amount)}</strong> as of ${fmtDay(isoDayNum(B.date))}<span class="why">${B.pending?`newest balance ${fmt(B.posted)}, ${B.pending<0?'minus':'plus'} ${fmt(Math.abs(B.pending))} pending`:'newest balance in the file'}${B.newer?` · your saved balance (${fmtDay(isoDayNum(S.checking.date))}) is newer`:''}</span></span></label>`
      :`<div class="imp-bal warnt">The balances in this file don't add up row to row, so your checking balance was not changed. Enter it yourself in Settings.</div>`):''}
    ${paids.length?`<div class="imp-grp"><span>Bills paid (${paids.length}) — marked paid so they aren't counted again</span><span><button class="lnk" data-click="impSet('paid',true)">all</button> · <button class="lnk" data-click="impSet('paid',false)">none</button></span></div>
    <div class="imp-list">${paids.map(rowHTML).join('')}</div>`:''}
    <div class="imp-grp"><span>Purchases (${buys.length})</span><span><button class="lnk" data-click="impSet('buy',true)">all</button> · <button class="lnk" data-click="impSet('buy',false)">none</button></span></div>
    <div class="imp-list">${buys.map(rowHTML).join('')||'<div class="empty">No purchases found.</div>'}</div>
    ${skips.length?`<div class="imp-grp"><span>Skipped — likely tracked elsewhere (${skips.length})</span><span><button class="lnk" data-click="impSet('skip',true)">all</button> · <button class="lnk" data-click="impSet('skip',false)">none</button></span></div>
    <div class="imp-list">${skips.map(rowHTML).join('')}</div>`:''}
    <div class="note-block">The app remembers your choice for each merchant next time. You can delete the CSV after importing.</div>
    <div class="imp-foot"><span class="imp-sum">${selected.length} selected · ${fmt(sum)}${balOn?' · checking updated':''}</span><span style="display:flex;gap:8px"><button class="btn sm" data-click="impClose()">Cancel</button><button class="btn" data-click="impCommit()" ${selected.length||balOn?'':'disabled'}>${selected.length?'Add selected':'Update balance'}</button></span></div>
  </div>`;
}
// Tick or untick a row; change where a row goes; tick or untick a whole group; close the
// dialog.
window.impToggle=i=>{IMP.txns[i].sel=!IMP.txns[i].sel;impRender();};
window.impDest=(i,v)=>{IMP.txns[i].dest=v;};
window.impBal=v=>{if(IMP&&IMP.bal&&IMP.bal.ok)IMP.bal.sel=!!v;impRender();};
window.impSet=(g,v)=>{IMP.txns.forEach(t=>{if(t.group===g)t.sel=v;});impRender();};
window.impClose=()=>{IMP=null;const m=document.getElementById('impModal');if(m)m.remove();};
// Imports the ticked rows: adds each to an everyday budget's logged spending or to One-time
// payments, remembers the choice for that merchant, and records the row so it isn't imported
// twice.
window.impCommit=()=>{
  if(!IMP)return;
  // keep a copy of the data from before, so "Undo last import" in Settings can put it back
  const before=JSON.stringify({at:todayISO(),data:S});
  Promise.resolve().then(()=>store.set(PREV_KEY,before)).catch(()=>{});
  if(IMP.bal&&IMP.bal.ok&&IMP.bal.sel)S.checking={amount:IMP.bal.amount,date:IMP.bal.date};
  const budMonths=new Set();
  IMP.txns.filter(t=>t.sel).forEach(t=>{
    if(t.dest==='paid'&&t.match){S.paid[t.match.key]=t.date;S.imported[t.key]=todayISO();return;}
    const it=t.dest!=='oneoff'&&S.recurring.find(x=>x.id===t.dest);
    // A purchase already in this budget's total: add its row only, the total stays the same.
    if(t.fill&&it&&t.dest===S.merchantMap[t.name]){
      const k=t.date.slice(0,7);
      if(discEarlier(it,k)+0.004>=t.amount){
        if(!Array.isArray(it.logged[k]))it.logged[k]=[];
        it.logged[k].push(Object.assign({id:uid(),date:t.date,name:t.name.slice(0,80),amount:t.amount},t.cat?{cat:String(t.cat).slice(0,40)}:{}));
        return;
      }
    }
    // Already counted, but you picked a different place for it this time: take it off the
    // old budget's total first, so it moves instead of being counted twice.
    if(t.fill&&t.dest!==S.merchantMap[t.name]){
      const old=S.recurring.find(x=>x.id===S.merchantMap[t.name]),k=t.date.slice(0,7);
      if(old&&discEarlier(old,k)+0.004>=t.amount){const v=Math.round(((Number(old.spent[k])||0)-t.amount)*100)/100;if(v>0)old.spent[k]=v;else delete old.spent[k];}
    }
    if(it){logPurchase(it,t.date,t.name,t.amount,t.cat);budMonths.add(t.date.slice(0,7));}
    else S.oneoff.push({id:uid(),name:t.name,amount:t.amount,date:t.date,on:true,src:'chase'});
    S.merchantMap[t.name]=it?it.id:'oneoff';
    S.imported[t.key]=todayISO();
  });
  impClose();save();
  // Where the budgets this import added to stand now (the two latest months).
  const months=[...budMonths].sort().reverse().slice(0,2).map(k=>{const vi=monthStartIdx(k),{y,m}=idxToYM(vi),rows=budgetRows(vi);
    return rows?`<div class="bud"><div class="hero-lab">${MONL[m]} ${y}</div>${rows}</div>`:'';}).join('');
  if(months)showModal(`<h2>Imported</h2><p class="ph">Where your budgets stand now:</p>${months}<div class="imp-foot"><span></span><button class="btn" data-click="closeModal()">OK</button></div>`);
  render();
};
// A statement file was chosen: read it and open the review dialog.
document.getElementById('stmtBtn').onclick=()=>document.getElementById('stmtFile').click();
document.getElementById('stmtFile').onchange=e=>{
  const f=e.target.files[0];if(!f)return;
  if(tooBig(f)){e.target.value='';return;}
  const rd=new FileReader();
  rd.onload=()=>{const res=parseChaseCSV(rd.result);if(!res||(!res.txns.length&&!res.bal)){showModal('<h2>No transactions found</h2><p class="ph">Make sure this is a Chase account-activity CSV download. Nothing was changed.</p><div class="imp-foot"><span></span><button class="btn" data-click="closeModal()">OK</button></div>');return;}IMP=res;impRender();};
  rd.readAsText(f);e.target.value='';
};

// ========== BUTTON AND INPUT WIRING ==========
// The site's security policy does not allow script written inside HTML (onclick="..."). So a
// button or input says what it does in a data attribute instead, for example
//   <button data-click="del('recurring','x1a2b3c')">
// and the listeners below carry it out. Only the functions named in ACTIONS can be called,
// and only with plain values: quoted text, numbers, true/false, this.value, this.checked or
// event. Anything else is ignored, so text that slips into the page cannot run as code.
const ACTIONS=['addItem','impBal','goalAdd','goalDel','goalEdit','goalMove','goalSet','adjModeChanged','cancelEdit','ccbAdd','ccbAuto','ccbBalInput','ccbDel','ccbDueAll','ccbDueInput','ccbInput','ccbMonthInput','closeModal','commitEdit','confirmImport','del','delBill','discAdd','discClearEarlier','discDel','discSave','doExport','hideBanner','impClose','impCommit','impDest','impSet','impToggle','logWhat','openLog','projHover','projHoverOut','projMove','restorePrev','saveLog','selectMonth','setChargeCard','setChecking','setEditType','setPayoffStrategy','setView','startEdit','toggleAdd','toggleDone','toggleOn'];
// The Bills edit form: the "moved to day" box is only usable when "Moved to day" is chosen.
function adjModeChanged(v){document.getElementById('ed_adjday').disabled=v!=='move';}
window.adjModeChanged=adjModeChanged;
// Reads one data attribute such as "ccbInput('x1','apr',this.value)" and calls that function.
function runAction(el,ev,src){
  const m=/^([A-Za-z0-9_]+)\((.*)\)$/.exec(String(src).trim());
  if(!m||!ACTIONS.includes(m[1])||typeof window[m[1]]!=='function')return;
  const args=[],rest=m[2],re=/\s*(?:'([^']*)'|(-?\d+(?:\.\d+)?)|(true|false)|(this\.value|this\.checked|event))\s*(,|$)/y;
  if(rest.trim()!==''){
    for(;;){
      const a=re.exec(rest);if(!a)return;
      args.push(a[1]!==undefined?a[1]:a[2]!==undefined?Number(a[2]):a[3]!==undefined?a[3]==='true':a[4]==='this.value'?el.value:a[4]==='this.checked'?el.checked:ev);
      if(a[5]!==',')break;
    }
    if(re.lastIndex!==rest.length)return;
  }
  window[m[1]](...args);
}
// Clicks, changes and typing: find the nearest element that names an action and run it.
['click','change','input'].forEach(t=>document.addEventListener(t,e=>{
  const el=e.target&&e.target.closest?e.target.closest('[data-'+t+']'):null;
  if(el)runAction(el,e,el.getAttribute('data-'+t));
}));
// Pointer moving over the projection chart's bars (these events are watched on the way down
// to the element, because entering and leaving do not travel back up the page).
['mouseenter','mousemove','mouseleave'].forEach(t=>document.addEventListener(t,e=>{
  const el=e.target;
  if(el&&el.hasAttribute&&el.hasAttribute('data-'+t))runAction(el,e,el.getAttribute('data-'+t));
},true));

// Offline support once it's hosted (service workers need https).
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
// Start the app.
load();
