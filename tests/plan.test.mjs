import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/plan.js';

const S = { pay_days: [15, 31], weekend_rule: 'before', pay_amount: 12500, daily_budget: 250, family_limit: 0, notify_days_before: 1 };

test('paydays: 15th and last day, Feb uses the 28th, weekends move to Friday', () => {
  const d = P.paydaysBetween(new Date(2027, 0, 1), new Date(2027, 2, 31), [15, 31], 'before').map(P.ymd);
  // Jan 15 2027 Fri, Jan 31 Sun -> Jan 29 Fri, Feb 15 Mon, Feb 28 Sun -> Feb 26 Fri, Mar 15 Mon, Mar 31 Wed
  assert.deepEqual(d, ['2027-01-15', '2027-01-29', '2027-02-15', '2027-02-26', '2027-03-15', '2027-03-31']);
  const n = P.paydaysBetween(new Date(2026, 10, 1), new Date(2026, 10, 30), [15, 31], 'none').map(P.ymd);
  assert.deepEqual(n, ['2026-11-15', '2026-11-30']);
});

test('current period runs from the last payday to the day before the next', () => {
  const p = P.currentPeriod(new Date(2026, 11, 18), S); // Dec 15 2026 is a Tuesday
  assert.equal(P.ymd(p.start), '2026-12-15');
  assert.equal(P.ymd(p.next), '2026-12-31');
  assert.equal(p.daysLeft, 13);
  assert.equal(p.length, 16);
});

test('implied rate of an installment: 20,000 received, 2,200 x 12', () => {
  const r = P.impliedMonthlyRate(20000, 2200, 12);
  assert.ok(Math.abs(r - 0.0456) < 0.001, `got ${r}`);
  assert.ok(Math.abs(P.flatMonthlyRate(20000, 2200, 12) - 0.02667) < 0.001);
  assert.equal(P.impliedMonthlyRate(12000, 1000, 12), 0);
  assert.equal(P.impliedMonthlyRate(null, 1000, 12), null);
});

test('priority suggestion', () => {
  assert.equal(P.suggestPriority({ has_cutoff: true }), 'critical');
  assert.equal(P.suggestPriority({ has_collection: true }), 'critical');
  assert.equal(P.suggestPriority({ late_fee: 500 }), 'high');
  assert.equal(P.suggestPriority({ kind: 'personal' }), 'low');
  assert.equal(P.suggestPriority({ kind: 'installment' }), 'normal');
});

const debts = [
  { id: 'card', title: 'Card', kind: 'revolving', status: 'active', balance: 30000, monthly_payment: 1500, apr: 36, priority: 'high' },
  { id: 'atome', title: 'Atome', kind: 'installment', status: 'active', balance: 4000, monthly_payment: 1000, early_discount: false, priority: 'high' },
  { id: 'tita', title: 'Tita', kind: 'personal', status: 'active', balance: 5000, monthly_payment: 0, priority: 'low' },
  { id: 'old', title: 'Old', kind: 'personal', status: 'on_hold', balance: 9000, monthly_payment: 0, priority: 'low' },
];

test('simulation pays everything; on-hold debts are left out', () => {
  const plan = P.bestPlan(debts, 6000);
  assert.ok(plan.chosen.done);
  assert.ok(plan.chosen.months > 0 && plan.chosen.months < 24);
  assert.equal(plan.chosen.payoff.old, undefined);
  assert.ok(plan.minimumOnly.interest >= plan.chosen.interest);
  // Avalanche puts extra on the card first (3%/month); the no-discount installment earns nothing.
  const av = plan.results.find((r) => r.strategy === 'avalanche');
  assert.equal(av.order[0], 'card');
});

test('installment without early discount gets no interest saving', () => {
  const sim = P.toSimDebts([debts[1]]);
  assert.equal(sim[0].rate, 0);
  const withDiscount = P.toSimDebts([{ ...debts[1], early_discount: true, apr: 48 }]);
  assert.ok(withDiscount[0].principal < 4000);
});

test('shortfall is reported when the budget is below the minimums', () => {
  const r = P.simulate(P.toSimDebts(debts), 1000, 'avalanche');
  assert.ok(r.shortfall > 0);
});

test('a pinned debt goes first and its cost is reported', () => {
  const pinned = debts.map((d) => (d.id === 'tita' ? { ...d, pinned: true } : d));
  const plan = P.bestPlan(pinned, 6000, 'avalanche');
  assert.equal(plan.chosen.order[0], 'tita');
  assert.ok(plan.pinCost.interest >= 0);
});

test('payday plan gives every peso a job', () => {
  const today = new Date(2026, 11, 15);
  const period = P.currentPeriod(today, S);
  const bills = [{ id: 'b1', title: 'Electricity', active: true, due_day: 20, amount: 1800, priority: 'critical' }];
  const plan = P.bestPlan(debts, 6000);
  const pp = P.paydayPlan({ settings: S, bills, debts: debts.map((d) => ({ ...d, due_day: 22 })), txs: [], goals: [], today, period, plan });
  const total = pp.lines.reduce((s, l) => s + l.amount, 0);
  assert.equal(pp.shortfall, 0);
  assert.ok(Math.abs(total - 12500) < 1, `allocated ${total}`);
  assert.equal(pp.lines[0].label, 'Electricity');
});

test('variable bill uses the average of the last three', () => {
  const bill = { id: 'e', variable: true, amount: 1500 };
  const txs = [1600, 1800, 2000, 900].map((a, i) => ({ kind: 'bill', bill_id: 'e', amount: a, occurred_on: `2026-0${9 - i}-20` }));
  assert.equal(P.billAmount(bill, txs), 1800);
});

test('streak counts days with at least one entry', () => {
  const t = new Date(2026, 11, 14);
  const txs = ['2026-12-14', '2026-12-13', '2026-12-12', '2026-12-10'].map((d) => ({ occurred_on: d }));
  assert.equal(P.streak(txs, t), 3);
});

test('short cutoff: suggestions cheapest first, renewal shows its fee', () => {
  const today = new Date(2026, 11, 15);
  const settings = { ...S, pay_amount: 6000, family_limit: 1000 };
  const period = P.currentPeriod(today, settings);
  const ds = [
    { id: 'loan', title: 'Lending app', kind: 'installment', status: 'active', balance: 9000, monthly_payment: 3000, due_day: 20, priority: 'high', can_renew: true, renew_fee: 600, renew_days: 30 },
    { id: 'tita', title: 'Tita', kind: 'personal', status: 'active', balance: 5000, monthly_payment: 1000, due_day: 25, priority: 'low' },
  ];
  const plan = P.bestPlan(ds, 4000);
  const payday = P.paydayPlan({ settings, bills: [], debts: ds, txs: [], goals: [], today, period, plan });
  assert.ok(payday.shortfall > 0);
  const sug = P.cutoffSuggestions({ settings, bills: [], debts: ds, txs: [], goals: [], today, period, payday, plan });
  const ids = sug.list.map((x) => x.id);
  assert.ok(ids.includes('renew:loan'));
  assert.ok(ids.includes('family'));
  const renew = sug.list.find((x) => x.id === 'renew:loan');
  assert.equal(renew.cost, 600);
  assert.equal(renew.saves, 2400);
  assert.ok(sug.list.indexOf(renew) > ids.indexOf('family'), 'free options come before paid ones');
});

test('a renewed debt leaves this cutoff', () => {
  const today = new Date(2026, 11, 15);
  const period = P.currentPeriod(today, S);
  const d = { id: 'x', title: 'X', kind: 'installment', status: 'active', balance: 3000, monthly_payment: 1000, due_day: 20, priority: 'high', deferred_until: '2027-01-19' };
  const pp = P.paydayPlan({ settings: S, bills: [], debts: [d], txs: [], goals: [], today, period, plan: P.bestPlan([d], 1000) });
  assert.ok(!pp.lines.some((l) => l.kind === 'debt'));
});
