// 家計簿ビューの閲覧専用の窓口(Google Apps Script)。使い方は README.md
// kakeibo の同期先からデータを読み、今月から再来月までの週ごとの予算と内訳・支出の合計・手持ちの合計(口座+財布)だけを返す。書き込みはできない。

// ▼ kakeibo の「設定」→「自動同期」→「URLをコピー」でコピーしたURLを、'' の間に貼り付ける
const SYNC_URL = '';

const VIEW_APP = 'aykyosan';
const CACHE_SECONDS = 4; // 何人で見ても、同期先へ読みに行くのはこの間隔まで

function doGet() {
  const cache = CacheService.getScriptCache();
  let text = cache.get('view');
  if (!text) {
    try {
      text = JSON.stringify(summarize(readState(), Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd')));
      try { cache.put('view', text, CACHE_SECONDS); } catch (e) { /* 100KBを超えると置けない。毎回読みに行けばよい */ }
    } catch (e) {
      // 例外の文章には同期URLが入ることがあるので、見る人には返さない(詳しくは「実行数」で見られる)
      console.error(e);
      text = JSON.stringify({ app: VIEW_APP, ok: false });
    }
  }
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}

function readState() {
  const res = UrlFetchApp.fetch(SYNC_URL.trim() + '?t=' + Date.now(), { muteHttpExceptions: true });
  const data = JSON.parse(res.getContentText());
  if (data.app !== 'weekly-kakeibo' || !data.ok) throw new Error('同期先から読めませんでした');
  const loaded = normalizeState(data.state);
  if (!loaded) throw new Error('同期先にデータがありません');
  return loaded;
}

// 見る人に渡すのはここで返す項目だけ。収入の額と品目は入れない
// 今月分をいちばん上に、来月分・再来月分を next に入れる(前の版の画面でも今月分は読める)
function summarize(loaded, today) {
  state = loaded;
  const key = periodKeyFor(today);
  const months = [key, nextKey(key), nextKey(nextKey(key))].map(k => summarizeMonth(k, today));
  const now = computeMonth(key, toDate(today));
  return Object.assign({
    app: VIEW_APP, ok: true, next: months.slice(1),
    // 口座残高と財布の合計。内訳は渡さない。来月以降に入れると財布の額だけになって分かってしまうので、今月分だけに入れる
    balance: now.onHand + now.wallet,
    withWallet: true // 前の版の窓口(口座残高だけ)と画面で見分けるため
  }, months[0]);
}

function summarizeMonth(key, today) {
  const period = openPeriod(key);
  const b = computeMonth(key, toDate(today));
  const row = (e, planned) => ({ date: e.date, category: e.category, item: e.item || '', amount: e.amount, planned: planned, paid: planned && e.paid });
  return {
    month: key, from: period.from, to: period.to,
    spent: b.spent + b.paidTotal,
    noIncome: !b.income,
    shortage: b.shortage,
    weeks: b.weeks.map(w => ({
      no: w.no, from: w.from, to: w.to, now: w.now, past: w.past, carriedOut: w.carriedOut,
      budget: w.budget, scheduled: w.scheduledTotal, spent: w.spent + w.funTotal, left: w.left,
      items: [...w.scheduled.map(e => row(e, true)), ...w.fun.map(e => row(e, true)), ...w.expenses.map(e => row(e, false))]
        .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
    }))
  };
}

// ===== ここから下は kakeibo の index.html と同じ計算(書き換えずに写す。test/compare.js で一致を確認する)=====
const FUN = '娯楽';
let state = null;
function emptyState() {
  return {
    schema: 1,
    settings: { weekMode: 'four', carry: true, defaults: [] }, // defaults: [{id, day, category, item, amount, since, until?}]
    data: {} // 'YYYY-MM' => { income, cert, expenses:[], planned:[], incomes:[], moves:[], overrides:{}, paid:{} }
    // income と cert(認定日)は「◯月分」のもの。支出・予定・上書き・支払い済みは、日付の暦月に入れる
    // expenses・planned・incomes の src が 'wallet' なら財布、それ以外は口座。moves は口座と財布の間の移動(dir: 'out'=引き出し, 'in'=預け入れ)
  };
}
function normalizeState(s) {
  const base = emptyState();
  if (!s || typeof s !== 'object' || s.schema !== 1 || typeof s.data !== 'object' || !s.data) return null;
  const settings = { ...base.settings, ...(s.settings || {}) };
  if (!Array.isArray(settings.defaults)) settings.defaults = [];
  return { schema: 1, settings, data: s.data };
}
function monthKey(y, m) { return `${y}-${String(m).padStart(2, '0')}`; }
function prevKey(key) { const [y, m] = key.split('-').map(Number); return m === 1 ? monthKey(y - 1, 12) : monthKey(y, m - 1); }
function lastDay(y, m) { return new Date(y, m, 0).getDate(); }
function sum(list) { return list.reduce((s, e) => s + e.amount, 0); }
function monthData(key) {
  const d = state.data[key] || (state.data[key] = {});
  if (!d.income) d.income = 0;
  ['expenses', 'planned', 'incomes', 'moves'].forEach(k => { if (!Array.isArray(d[k])) d[k] = []; });
  ['overrides', 'paid'].forEach(k => { if (!d[k]) d[k] = {}; });
  return d;
}
function iso(d) { return `${monthKey(d.getFullYear(), d.getMonth() + 1)}-${String(d.getDate()).padStart(2, '0')}`; }
function toDate(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(s, n) { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); }
function countDays(from, to) { return Math.round((toDate(to) - toDate(from)) / 86400000) + 1; }
function dateOf(key, day) { return `${key}-${String(day).padStart(2, '0')}`; }
function monthEnd(key) { const [y, m] = key.split('-').map(Number); return dateOf(key, lastDay(y, m)); }
function nextKey(key) { const [y, m] = key.split('-').map(Number); return m === 12 ? monthKey(y + 1, 1) : monthKey(y, m + 1); }
const holidayCache = {};
function holidaysOf(y) {
  if (holidayCache[y]) return holidayCache[y];
  const set = new Set();
  const add = (m, d) => set.add(dateOf(monthKey(y, m), d));
  const monday = (m, n) => add(m, 1 + (8 - new Date(y, m - 1, 1).getDay()) % 7 + (n - 1) * 7);
  const equinox = base => Math.floor(base + 0.242194 * (y - 1980)) - Math.floor((y - 1980) / 4);
  [[1, 1], [2, 11], [2, 23], [3, equinox(20.8431)], [4, 29], [5, 3], [5, 4], [5, 5], [8, 11], [9, equinox(23.2488)], [11, 3], [11, 23]].forEach(([m, d]) => add(m, d));
  monday(1, 2); monday(7, 3); monday(9, 3); monday(10, 2);
  const base = [...set].sort();
  base.forEach(d => { // 祝日にはさまれた平日は国民の休日
    const mid = addDays(d, 1);
    if (!set.has(mid) && base.includes(addDays(d, 2)) && toDate(mid).getDay() !== 0) set.add(mid);
  });
  base.filter(d => toDate(d).getDay() === 0).forEach(d => { // 日曜の祝日は次の祝日でない日に振替
    let next = addDays(d, 1);
    while (set.has(next)) next = addDays(next, 1);
    set.add(next);
  });
  return holidayCache[y] = set;
}
function isBusinessDay(s) {
  const dow = toDate(s).getDay();
  const day = s.slice(5);
  return dow !== 0 && dow !== 6 && day < '12-29' && day > '01-03' && !holidaysOf(Number(s.slice(0, 4))).has(s);
}
function payDay(cert) {
  let d = cert;
  for (let n = 0; n < 2;) {
    d = addDays(d, 1);
    if (isBusinessDay(d)) n++;
  }
  return d;
}
function certOf(key) { return (state.data[key] && state.data[key].cert) || ''; }
function guessCert(key) {
  let d = dateOf(key, 1);
  while (toDate(d).getDay() !== 5) d = addDays(d, 1);
  while (!isBusinessDay(d)) d = addDays(d, 7);
  return d;
}
function periodStart(key) {
  const known = certOf(key) || (Object.keys(state.data).some(k => k < key && certOf(k)) ? guessCert(key) : '');
  return known ? payDay(known) : dateOf(key, 1);
}
function periodOf(key) {
  return { from: periodStart(key), to: addDays(periodStart(nextKey(key)), -1) };
}
function openPeriod(key) {
  const p = periodOf(key);
  const start = monthData(key).start;
  return start && p.from < start && start <= p.to ? { ...p, from: start } : p;
}
function periodKeyFor(date) {
  let key = date.slice(0, 7);
  while (periodOf(key).from > date) key = prevKey(key);
  while (periodOf(key).to < date) key = nextKey(key);
  return key;
}
function monthsIn(p) {
  const keys = [];
  for (let k = p.from.slice(0, 7); k <= p.to.slice(0, 7); k = nextKey(k)) keys.push(k);
  return keys;
}
function entriesIn(p, field) {
  return monthsIn(p).flatMap(k => monthData(k)[field].map(e => ({ ...e, bucket: k, date: dateOf(k, e.day) })))
    .filter(e => p.from <= e.date && e.date <= p.to);
}
// 週の始まりの日か。mode 'four'(標準)は火曜始まりで、月曜が祝日の週だけ水曜始まり(入金日の決まりと同じ)
function isWeekStart(d, mode) {
  const dow = toDate(d).getDay();
  if (mode === 'sun') return dow === 0;
  if (mode === 'mon') return dow === 1;
  if (dow !== 2 && dow !== 3) return false;
  const monday = addDays(d, 1 - dow);
  return holidaysOf(Number(monday.slice(0, 4))).has(monday) === (dow === 3);
}
function splitWeeks(p, mode) {
  const weeks = [];
  for (let d = p.from; d <= p.to; d = addDays(d, 1)) {
    if (!weeks.length || isWeekStart(d, mode)) weeks.push({ from: d, to: d });
    else weeks[weeks.length - 1].to = d;
  }
  return weeks;
}
function splitByDays(total, weeks) {
  const days = weeks.reduce((s, w) => s + countDays(w.from, w.to), 0);
  let rest = total;
  return weeks.map((w, i) => {
    const share = i === weeks.length - 1 ? rest : Math.floor(total * countDays(w.from, w.to) / days);
    rest -= share;
    return share;
  });
}
function scheduledFor(key) {
  const p = openPeriod(key);
  const defaults = monthsIn(p).flatMap(k => {
    const d = monthData(k);
    return state.settings.defaults
      .filter(e => e.since <= k && (!e.until || k <= e.until))
      .map(e => ({ ...e, ...(d.overrides[e.id] || {}), id: e.id, type: 'default', bucket: k }))
      .filter(e => !e.deleted)
      .map(e => { const day = Math.min(e.day, Number(monthEnd(k).slice(8))); return { ...e, day, date: dateOf(k, day) }; });
  }).filter(e => p.from <= e.date && e.date <= p.to);
  return [...defaults, ...entriesIn(p, 'planned').map(e => ({ ...e, type: 'planned' }))]
    .map(e => ({ ...e, paid: !!monthData(e.bucket).paid[e.id] }));
}
// 財布の中身。月が変わっても引き継ぐので、記録の最初から period の終わりまでを足し引きする
function walletAt(to, today) {
  const isWallet = e => e.src === 'wallet';
  return Object.keys(state.data).filter(k => k <= to.slice(0, 7)).reduce((total, k) => {
    const d = monthData(k);
    const pick = (list, limit) => list.filter(e => dateOf(k, e.day) <= limit);
    const past = to < today ? to : today; // 先の日付の収入と移動は、その日が来るまで入れない
    return total + sum(pick(d.incomes, past).filter(isWallet)) + movedToWallet(pick(d.moves, past))
      - sum(pick(d.expenses, to).filter(isWallet)) - sum(pick(d.planned, to).filter(e => isWallet(e) && d.paid[e.id]));
  }, 0);
}
function movedToWallet(moves) { return moves.reduce((s, e) => s + (e.dir === 'in' ? -e.amount : e.amount), 0); }
function computeMonth(key, now) {
  const period = openPeriod(key);
  const incomes = entriesIn(period, 'incomes');
  const added = sum(incomes); // 「収入」で登録した分は、欄に入れた今月の収入に足す
  const income = monthData(key).income + added;
  const expenses = entriesIn(period, 'expenses');
  const moves = entriesIn(period, 'moves'); // 口座と財布の間で移すだけなので、予算と支出には関係しない
  const all = scheduledFor(key);
  const isWallet = e => e.src === 'wallet';
  const isFun = e => e.type === 'planned' && e.category === FUN;
  const scheduled = all.filter(e => !isFun(e));
  const fun = all.filter(isFun);
  const living = income - sum(scheduled);
  const today = iso(now);

  const weeks = splitWeeks(periodOf(key), state.settings.weekMode)
    .filter(w => w.to >= period.from)
    .map(w => ({ ...w, from: w.from < period.from ? period.from : w.from }));
  const inWeek = (list, w) => list.filter(e => w.from <= e.date && e.date <= w.to);
  // 収入が支払いに足りないときは、自由枠を0円にして不足額(shortage)を出す
  const shares = splitByDays(Math.max(living, 0), weeks);
  weeks.forEach((w, i) => {
    w.no = i + 1;
    w.scheduled = inWeek(scheduled, w);
    w.expenses = inWeek(expenses, w);
    w.incomes = inWeek(incomes, w);
    w.moves = inWeek(moves, w);
    w.scheduledTotal = sum(w.scheduled);
    w.fun = inWeek(fun, w);
    w.funTotal = sum(w.fun);
    w.spent = sum(w.expenses);
    w.share = shares[i];
    w.carry = 0;
    w.past = w.to < today;
    w.now = w.from <= today && today <= w.to;
  });

  // 週が終わったら、自由に使えるお金の残りを今週以降に日数割りで振り分け直す(月が終わったら振り分け先がないのでしない)
  const rest = weeks.filter(w => !w.past);
  const carried = state.settings.carry && rest.length > 0 && rest.length < weeks.length;
  let pool = living;
  if (carried) {
    pool -= weeks.filter(w => w.past).reduce((s, w) => s + w.spent + w.funTotal, 0);
    splitByDays(Math.max(pool, 0), rest).forEach((c, i) => { rest[i].carry = c - rest[i].share; });
  }
  // 今週がオーバーしたら、週の終わりを待たずに先の週から引く(待つと、先の週の予算が手持ちを超えて見える)。余りは週が終わるまで動かさない
  const later = weeks.filter(w => w.from > today);
  const over = weeks.find(w => w.now && w.share + w.carry < w.spent + w.funTotal);
  const cutLater = state.settings.carry && !!over && later.length > 0;
  if (cutLater) {
    pool -= over.spent + over.funTotal;
    splitByDays(Math.max(pool, 0), later).forEach((c, i) => { later[i].carry = c - later[i].share; });
  }
  weeks.forEach(w => {
    w.budget = w.scheduledTotal + w.share + w.carry;
    w.left = w.share + w.carry - w.spent - w.funTotal;
    w.carriedOut = (carried && w.past) || (cutLater && w === over);
  });

  const spent = sum(expenses);
  const paidTotal = sum(all.filter(e => e.paid)); // 支払い済みにチェックしたデフォルト支出と予定支出(娯楽も)
  return {
    income, added, weeks, spent, living,
    scheduledTotal: sum(scheduled),
    left: living - spent - sum(fun),
    shortage: Math.max(-pool, 0),
    paidTotal,
    // いまの口座残高と合う額。財布の分は除く。まだ来ていない先の日付の収入と移動は入れない
    onHand: monthData(key).income + sum(incomes.filter(e => e.date <= today && !isWallet(e))) - movedToWallet(moves.filter(e => e.date <= today))
      - sum(expenses.filter(e => !isWallet(e))) - sum(all.filter(e => e.paid && !isWallet(e))),
    wallet: walletAt(period.to, today)
  };
}
