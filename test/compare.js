// 窓口(gateway/Code.gs)の計算が kakeibo 本体と一致するか、ランダムなデータで比べる
// 使い方: node test/compare.js <kakeiboのindex.htmlの場所>
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const html = fs.readFileSync(process.argv[2] || path.join(__dirname, '../../kakeibo/index.html'), 'utf8');
const script = html.match(/<script>\n([\s\S]*)<\/script>/)[1].split('// ===== RENDER =====')[0];
const app = vm.runInNewContext(`${script}
;(s, today) => { state = normalizeState(s); const key = periodKeyFor(today); return [key, nextKey(key), nextKey(nextKey(key))].map(key => ({ key, p: openPeriod(key), b: computeMonth(key, toDate(today)) })); }`, { console });
const gate = vm.runInNewContext(`${fs.readFileSync(path.join(__dirname, '../gateway/Code.gs'), 'utf8')}
;(s, today) => summarize(normalizeState(s), today)`, { console });

let seed = 1;
const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
const pick = a => a[rnd(a.length)];
const pad = n => String(n).padStart(2, '0');
const plain = v => JSON.parse(JSON.stringify(v));
const SECRET = '秘密の収入', keys = ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
let shortages = 0, carries = 0;
const RUNS = 3000;
for (let i = 0; i < RUNS; i++) {
  const list = (n, cats) => Array.from({ length: rnd(n) }, (_, j) => ({ id: `e${i}_${j}_${rnd(1e6)}`, day: 1 + rnd(28), category: pick(cats), item: '品目', amount: rnd(30000) - 500, ...(rnd(2) ? { src: 'wallet' } : {}) }));
  const data = {};
  keys.forEach(k => {
    const planned = list(5, ['その他', '娯楽']);
    data[k] = { income: rnd(4) ? rnd(300000) : 0, expenses: list(15, ['食費']), planned, incomes: list(3, ['収入']).map(e => ({ ...e, item: SECRET })), moves: list(3, ['引き出し']).map(e => ({ ...e, dir: pick(['out', 'in']) })), overrides: {}, paid: {} };
    ['d0', 'd1', ...planned.map(e => e.id)].forEach(id => { if (rnd(2)) data[k].paid[id] = true; });
    if (!rnd(5)) data[k].overrides.d0 = rnd(2) ? { deleted: true } : { day: 5, category: 'その他', item: '品目', amount: 777 };
  });
  if (rnd(2)) data['2026-11'].cert = '2026-11-06';
  if (rnd(2)) data['2026-12'].cert = '2026-12-04';
  if (!rnd(3)) data['2026-12'].start = '2026-12-14';
  const s = { schema: 1, settings: { weekMode: pick(['four', 'mon', 'sun']), carry: !!rnd(2), defaults: [
    { id: 'd0', day: 31, category: 'その他', item: '品目', amount: rnd(80000), since: '2026-10' },
    { id: 'd1', day: 10, category: 'NISA', item: '品目', amount: 10000, since: '2026-11', until: '2026-12' }] }, data };
  const today = `${pick(keys.slice(1, 4))}-${pad(1 + rnd(30))}`;
  const months = plain(app(plain(s), today)), res = plain(gate(plain(s), today));
  const got = [res, ...res.next];
  assert.strictEqual(got.length, 3);
  months.forEach((a, n) => {
    const g = got[n];
    assert.deepStrictEqual(
      [g.month, g.from, g.to, n ? 'なし' : g.balance, g.spent, g.shortage, g.noIncome, g.weeks.map(w => [w.no, w.from, w.to, w.now, w.past, w.carriedOut, w.budget, w.scheduled, w.spent, w.left])],
      [a.key, a.p.from, a.p.to, n ? 'なし' : a.b.onHand + a.b.wallet, a.b.spent + a.b.paidTotal, a.b.shortage, !a.b.income, a.b.weeks.map(w => [w.no, w.from, w.to, w.now, w.past, w.carriedOut, w.budget, w.scheduledTotal, w.spent + w.funTotal, w.left])]);
    if (n) assert(!('balance' in g), '来月以降の残高から財布の額が分かってしまう');
    g.weeks.forEach((w, x) => {
      const src = a.b.weeks[x];
      assert.strictEqual(w.items.length, src.scheduled.length + src.fun.length + src.expenses.length);
      assert.strictEqual(w.items.reduce((sum, e) => sum + e.amount, 0), w.scheduled + w.spent, '内訳の合計が合わない');
    });
    if (g.shortage) shortages++;
    if (a.b.weeks.some(w => w.carry)) carries++;
  });
  assert(!JSON.stringify(res).includes(SECRET), '収入の品目が漏れている');
}
console.log(`OK: ${RUNS}件×3か月すべて一致(不足あり ${shortages}件、繰り越しあり ${carries}件)`);
