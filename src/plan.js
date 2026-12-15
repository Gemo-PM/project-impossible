// Project Impossible: planning logic. Pure functions, no DOM, no database.

export const PRIORITY = ['critical', 'high', 'normal', 'low'];
export const PRI_RANK = { critical: 0, high: 1, normal: 2, low: 3 };
export const CARD_RATE_ASSUMED = 0.03; // per month: the Philippine credit card cap when the rate is unknown

// ---------- Dates (local time, "YYYY-MM-DD") ----------
export const ymd = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const dayDiff = (a, b) => Math.round((startOf(b) - startOf(a)) / 864e5);
export const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const lastDay = (y, m) => new Date(y, m + 1, 0).getDate();
export const dateIn = (y, m, day) => new Date(y, m, Math.min(day, lastDay(y, m)));

// A payday on a weekend moves to the Friday before (or the Monday after).
export function shiftWeekend(d, rule) {
  let x = startOf(d);
  if (rule === 'before') while (x.getDay() === 0 || x.getDay() === 6) x = addDays(x, -1);
  if (rule === 'after') while (x.getDay() === 0 || x.getDay() === 6) x = addDays(x, 1);
  return x;
}

// Paydays from `from` to `to` inclusive. pay_days like [15, 31]: 31 means the last day of the month.
export function paydaysBetween(from, to, payDays = [15, 31], rule = 'before') {
  const out = [];
  let y = from.getFullYear(), m = from.getMonth() - 1;
  const endKey = to.getFullYear() * 12 + to.getMonth() + 1;
  while (y * 12 + m <= endKey) {
    for (const day of [...payDays].sort((a, b) => a - b)) {
      const d = shiftWeekend(dateIn(y, m, day), rule);
      if (d >= startOf(from) && d <= startOf(to)) out.push(d);
    }
    m++; if (m > 11) { m = 0; y++; }
  }
  return out.sort((a, b) => a - b).filter((d, i, a) => i === 0 || +d !== +a[i - 1]);
}

// The pay period that contains `today`: from the last payday up to the day before the next one.
export function currentPeriod(today, settings) {
  const t = startOf(today);
  const days = paydaysBetween(addDays(t, -40), addDays(t, 40), settings.pay_days, settings.weekend_rule);
  const start = [...days].reverse().find((d) => d <= t) || addDays(t, -15);
  const next = days.find((d) => d > t) || addDays(t, 15);
  return { start, next, end: addDays(next, -1), daysLeft: dayDiff(t, next), length: dayDiff(start, next) };
}

// The due date of a monthly item that falls inside [start, endExclusive).
export function dueInPeriod(dueDay, start, endExclusive) {
  const hits = [];
  for (let k = -1; k <= 1; k++) {
    const d = dateIn(start.getFullYear(), start.getMonth() + k, dueDay);
    if (d >= start && d < endExclusive) hits.push(d);
  }
  return hits[0] || null;
}

// Next due date on or after `from`.
export function nextDue(dueDay, from) {
  const f = startOf(from);
  const d = dateIn(f.getFullYear(), f.getMonth(), dueDay);
  return d >= f ? d : dateIn(f.getFullYear(), f.getMonth() + 1, dueDay);
}

// ---------- Interest ----------
// Monthly rate that makes `payment` x `months` repay `principal` (the real cost of an installment).
export function impliedMonthlyRate(principal, payment, months) {
  if (!(principal > 0 && payment > 0 && months > 0)) return null;
  if (payment * months <= principal + 0.005) return 0;
  const pv = (r) => payment * (1 - (1 + r) ** -months) / r;
  let lo = 1e-7, hi = 1;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (pv(mid) > principal) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// The add-on ("flat") rate lenders often quote, for comparison.
export const flatMonthlyRate = (principal, payment, months) =>
  principal > 0 && months > 0 ? Math.max(0, (payment * months - principal) / principal / months) : null;

// What the app knows about a debt's monthly interest.
export function rateInfo(d) {
  if (d.apr != null && d.apr !== '') return { rate: Number(d.apr) / 1200, source: 'given' };
  if (d.kind === 'installment') {
    const r = impliedMonthlyRate(Number(d.amount_received), Number(d.monthly_payment), Number(d.term_months));
    if (r != null) return { rate: r, source: 'computed' };
    return { rate: 0, source: 'unknown' };
  }
  if (d.kind === 'revolving') return { rate: CARD_RATE_ASSUMED, source: 'assumed' };
  return { rate: 0, source: d.kind === 'personal' ? 'none' : 'unknown' };
}

export const monthsLeft = (d) =>
  Number(d.monthly_payment) > 0 ? Math.ceil(Number(d.balance) / Number(d.monthly_payment) - 1e-9) : null;

// Minimum or fixed monthly payment.
export function minPayment(d) {
  const bal = Number(d.balance);
  if (Number(d.monthly_payment) > 0) return Math.min(Number(d.monthly_payment), bal);
  if (d.kind === 'revolving') return Math.min(bal, Math.max(500, bal * 0.03));
  return 0;
}

// ---------- Salary and loans taken from it ----------
export const isSalary = (d) => !!d.salary_deducted && Number(d.per_cutoff) > 0;

// 0 for the first payday of the month, 1 for the second.
export function payIndex(date, settings) {
  const days = [...(settings.pay_days || [15, 31])].sort((a, b) => a - b);
  if (days.length < 2) return 0;
  return date.getDate() <= (days[0] + Math.min(days[1], 30)) / 2 ? 0 : 1;
}

// What one payday really looks like: pay before loans, the loans taken from it, and take-home.
export function salaryFor(settings, debts, payDate) {
  const loans = debts.filter((d) => d.status === 'active' && isSalary(d) && Number(d.balance) > 0)
    .map((d) => ({ id: d.id, label: d.title, amount: Math.min(Number(d.per_cutoff), Number(d.balance)) }));
  const loanTotal = Math.round(loans.reduce((a, l) => a + l.amount, 0) * 100) / 100;
  const gross = Number(settings.gross_pay) || 0;
  if (gross > 0) {
    const gov = Number(payIndex(payDate, settings) ? settings.deduct_second : settings.deduct_first) || 0;
    const before = Math.max(0, gross - gov);
    return { mode: 'gross', gross, gov, before, loans, loanTotal, takeHome: before - loanTotal };
  }
  const takeHome = Number(settings.pay_amount) || 0;
  return { mode: 'net', gross: 0, gov: 0, before: takeHome + loanTotal, loans, loanTotal, takeHome };
}

// Pay before loans for a whole month (the money the payoff plan works with).
export function monthlyIncome(settings, debts) {
  const n = settings.pay_days?.length || 2;
  const gross = Number(settings.gross_pay) || 0;
  if (gross > 0) return gross * n - (Number(settings.deduct_first) || 0) - (n > 1 ? Number(settings.deduct_second) || 0 : 0);
  const loans = debts.filter((d) => d.status === 'active' && isSalary(d) && Number(d.balance) > 0)
    .reduce((a, d) => a + Math.min(Number(d.per_cutoff), Number(d.balance)), 0);
  return (Number(settings.pay_amount) + loans) * n;
}

// When each salary loan ends, and how much more is taken home after.
export function salaryLoanEnds(debts, settings, today) {
  return debts.filter((d) => d.status === 'active' && isSalary(d) && Number(d.balance) > 0).map((d) => {
    const left = Math.max(1, Math.ceil((Number(d.balance) - 1) / Number(d.per_cutoff) - 1e-9)); // under ₱1 left over is rounding
    const from = addDays(d.deducted_through && parseYmd(d.deducted_through) > startOf(today) ? parseYmd(d.deducted_through) : startOf(today), 1);
    const days = paydaysBetween(from, addDays(from, left * 20 + 62), settings.pay_days, settings.weekend_rule);
    return { id: d.id, title: d.title, perCutoff: Number(d.per_cutoff), left, last: days[left - 1] || null, next: days[0] || null };
  }).sort((a, b) => (a.last || 0) - (b.last || 0));
}

// The most expensive active debt (highest real monthly interest).
export function mostExpensive(debts) {
  return debts.filter((d) => d.status === 'active' && Number(d.balance) > 0)
    .map((d) => ({ d, rate: rateInfo(d).rate })).sort((a, b) => b.rate - a.rate)[0] || null;
}

// A bonus or 13th month: part to the emergency fund, the rest to the most expensive debt.
export function bonusSplit(amount, { goals, debts }) {
  const em = goals.find((g) => g.kind === 'emergency' && !g.done_at);
  const need = em ? Math.max(0, Number(em.target_amount || 0) - Number(em.current_amount || 0)) : 0;
  const save = Math.min(need, Math.round(amount * 0.3));
  const top = mostExpensive(debts);
  return { save, debt: top ? Math.min(amount - save, Number(top.d.balance)) : 0, target: top?.d || null, rate: top?.rate || 0,
    keep: Math.max(0, amount - save - (top ? Math.min(amount - save, Number(top.d.balance)) : 0)) };
}

// Average pay per cutoff from logged payslips (last 6 of each).
export function payslipAverages(payslips, settings) {
  const reg = payslips.filter((p) => p.kind !== 'bonus').sort((a, b) => b.pay_date.localeCompare(a.pay_date));
  const groups = [[], []];
  for (const p of reg) { const g = groups[payIndex(parseYmd(p.pay_date), settings)]; if (g.length < 6) g.push(p); }
  const avg = (arr, f) => arr.length ? Math.round(arr.reduce((a, x) => a + f(x), 0) / arr.length * 100) / 100 : 0;
  const all = [...groups[0], ...groups[1]];
  if (!all.length) return null;
  const gross = avg(all, (p) => Number(p.gross));
  const before = groups.map((g) => avg(g, (p) => Number(p.net) + Number(p.loans)));
  return { count: all.length, gross, before,
    deduct: before.map((b, i) => (groups[i].length ? Math.max(0, Math.round((gross - b) * 100) / 100) : 0)) };
}

// ---------- Priority ----------
export function suggestPriority({ has_cutoff, has_collection, late_fee, affects_credit, kind }) {
  if (has_cutoff || has_collection) return 'critical';
  if (Number(late_fee) > 0 || affects_credit) return 'high';
  if (kind === 'personal') return 'low';
  return 'normal';
}

export const byPriority = (a, b) =>
  (PRI_RANK[a.priority] ?? 2) - (PRI_RANK[b.priority] ?? 2) || (a.rank || 0) - (b.rank || 0);

// ---------- Payoff simulation ----------
// Turn stored debts into what the simulation works with.
export function toSimDebts(debts) {
  return debts.filter((d) => d.status === 'active' && Number(d.balance) > 0).map((d) => {
    const info = rateInfo(d);
    const pay = minPayment(d);
    let principal = Number(d.balance), rate = info.rate;
    // An installment's balance is the sum of the payments left. Paying it early only saves money
    // when the lender gives a discount: then the real amount owed is the present value of what's left.
    if (d.kind === 'installment') {
      const n = monthsLeft(d);
      if (d.early_discount === true && rate > 0 && n) principal = Math.min(principal, pay * (1 - (1 + rate) ** -n) / rate);
      else rate = 0;
    }
    return { id: d.id, title: d.title, priority: d.priority, rank: d.rank, pinned: !!d.pinned,
      principal, rate, pay, kind: d.kind, rateSource: info.source };
  });
}

export const STRATEGIES = {
  avalanche: { name: 'Highest interest first', order: (a, b) => b.rate - a.rate || a.principal - b.principal },
  snowball: { name: 'Smallest balance first', order: (a, b) => a.principal - b.principal || b.rate - a.rate },
  cashflow: { name: 'Free up cash first', order: (a, b) => a.principal / (a.pay || 1) - b.principal / (b.pay || 1) || b.rate - a.rate },
  custom: { name: 'Your priority order', order: byPriority },
};

// Simulate month by month. `budget` is the total per month for all debt payments.
// Freed-up payments roll over to the next debt automatically, because the budget stays the same.
export function simulate(simDebts, budget, strategy = 'avalanche', maxMonths = 600) {
  const ds = simDebts.map((d) => ({ ...d }));
  const order = [...ds].sort((a, b) => (b.pinned - a.pinned) || STRATEGIES[strategy].order(a, b));
  const mins = [...ds].sort(byPriority);
  const payoff = {}, timeline = [], schedule = [];
  let interest = 0, month = 0, shortfall = 0;
  const totalMin = ds.reduce((s, d) => s + Math.min(d.pay, d.principal), 0);
  if (budget < totalMin) shortfall = totalMin - budget;
  timeline.push(ds.reduce((s, d) => s + d.principal, 0));
  while (ds.some((d) => d.principal > 0.005) && month < maxMonths) {
    month++;
    for (const d of ds) if (d.principal > 0) { const i = d.principal * d.rate; d.principal += i; interest += i; }
    let avail = budget;
    const pays = {}, extra = {};
    for (const d of mins) {
      if (d.principal <= 0) continue;
      const p = Math.min(d.pay, d.principal, avail);
      d.principal -= p; avail -= p; pays[d.id] = p;
    }
    for (const d of order) {
      if (avail <= 0.005) break;
      if (d.principal <= 0.005) continue;
      const p = Math.min(avail, d.principal);
      d.principal -= p; avail -= p; pays[d.id] = (pays[d.id] || 0) + p; extra[d.id] = p;
    }
    const cleared = [];
    for (const d of ds) if (d.principal <= 0.005 && payoff[d.id] == null) { d.principal = 0; payoff[d.id] = month; cleared.push(d.id); }
    if (month <= 60) schedule.push({ month, pays, extra, cleared });
    timeline.push(ds.reduce((s, d) => s + d.principal, 0));
    if (month >= 24 && timeline[month] >= timeline[month - 12] - 0.01) break; // not shrinking
  }
  const done = ds.every((d) => d.principal <= 0.005);
  return { strategy, months: done ? month : null, interest: Math.round(interest * 100) / 100,
    payoff, timeline, schedule, order: order.map((d) => d.id), shortfall, done };
}

// Try every order and pick the one that finishes first, then the one with less interest.
export function bestPlan(debts, budget, preferred = 'auto') {
  const sim = toSimDebts(debts);
  const results = ['avalanche', 'snowball', 'cashflow', 'custom'].map((s) => simulate(sim, budget, s));
  const rank = (r) => [r.done ? r.months : 1e9, r.interest];
  const sorted = [...results].sort((a, b) => rank(a)[0] - rank(b)[0] || rank(a)[1] - rank(b)[1]);
  const chosen = preferred !== 'auto' ? results.find((r) => r.strategy === preferred) : sorted[0];
  const best = sorted[0];
  // What pinning costs: run the chosen order again with no pins.
  let pinCost = null;
  if (sim.some((d) => d.pinned)) {
    const free = simulate(sim.map((d) => ({ ...d, pinned: false })), budget, chosen.strategy);
    pinCost = { months: (chosen.months ?? 0) - (free.months ?? 0), interest: chosen.interest - free.interest };
  }
  const minimumOnly = simulate(sim, sim.reduce((s, d) => s + d.pay, 0), chosen.strategy);
  return { chosen, best, results, pinCost, minimumOnly, unknownRates: sim.filter((d) => d.rateSource === 'unknown') };
}

export const monthLabel = (from, n) => {
  const d = new Date(from.getFullYear(), from.getMonth() + n, 1);
  return d.toLocaleDateString('en-PH', { month: 'short', year: 'numeric' });
};

// ---------- Budget ----------
// Average of the last three amounts paid for a bill that changes every month.
export function billAmount(bill, txs) {
  if (!bill.variable) return Number(bill.amount);
  const paid = txs.filter((t) => t.kind === 'bill' && t.bill_id === bill.id)
    .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on)).slice(0, 3);
  if (!paid.length) return Number(bill.amount);
  return Math.round(paid.reduce((s, t) => s + Number(t.amount), 0) / paid.length);
}

// Daily spending: the estimate at first, then the real average once there are 14+ days of logs.
export function dailyAverage(txs, today, estimate) {
  const from = addDays(today, -28);
  const spent = txs.filter((t) => t.kind === 'expense' && parseYmd(t.occurred_on) >= from && parseYmd(t.occurred_on) < startOf(today));
  const days = new Set(spent.map((t) => t.occurred_on));
  const first = txs.filter((t) => t.kind === 'expense').map((t) => t.occurred_on).sort()[0];
  const span = first ? Math.min(28, dayDiff(parseYmd(first), today)) : 0;
  if (span < 14 || days.size < 7) return { value: Number(estimate), source: 'estimate', span };
  return { value: Math.round(spent.reduce((s, t) => s + Number(t.amount), 0) / span), source: 'actual', span };
}

// Monthly picture: what comes in, what must go out, what is left for extra debt payments.
export function monthlyPicture({ settings, bills, debts, txs, goals, today }) {
  const income = monthlyIncome(settings, debts);
  const billTotal = bills.filter((b) => b.active).reduce((s, b) => s + billAmount(b, txs), 0);
  const active = debts.filter((d) => d.status === 'active' && Number(d.balance) > 0);
  const minimums = active.reduce((s, d) => s + scheduleMonthly(d, settings), 0);
  const daily = dailyAverage(txs, today, settings.daily_budget);
  const living = Math.round(daily.value * 30.4);
  const family = Number(settings.family_limit);
  const left = income - billTotal - minimums - living - family;
  const em = goals.find((g) => g.kind === 'emergency' && !g.done_at);
  const bufferNeed = em ? Math.max(0, Number(em.target_amount || 0) - Number(em.current_amount || 0)) : 0;
  const buffer = left > 0 && bufferNeed > 0 ? Math.min(bufferNeed, Math.round(left * 0.2)) : 0;
  const extra = Math.max(0, left - buffer);
  return { income, billTotal, minimums, living, daily, family, buffer, extra, left,
    shortfall: left < 0 ? -left : 0,
    // What is really available for debts: when income is short, less than the minimums.
    debtBudget: Math.max(0, minimums + Math.min(0, left) + extra) };
}

// A payment moved by renewal, an extension or a promise to pay later.
export const isDeferred = (x, due) => !!x.deferred_until && due < parseYmd(x.deferred_until);

// The plan for one payday: every peso gets a job until nothing is left unassigned.
export function paydayPlan({ settings, bills, debts, txs, goals, today, period, plan, payments=[], asOf=today }) {
  const lines = [];
  const salary = salaryFor(settings, debts, period.start);
  const pay = salary.takeHome;
  const endEx = period.next;
  for (const b of bills.filter((x) => x.active)) {
    const due = dueInPeriod(b.due_day, period.start, endEx);
    if (due && isDeferred(b, due)) continue;
    if (due) lines.push({ kind: 'bill', ref: b.id, label: b.title, due, amount: billAmount(b, txs), priority: b.priority, rank: b.rank });
  }
  for (const d of debts.filter((x) => x.status === 'active' && Number(x.balance) > 0 && !isSalary(x))) {
    if(hasSchedule(d)){for(const x of debtSchedule(d,settings,period.start,addDays(endEx,-1),payments,asOf))lines.push({kind:'debt',ref:d.id,label:d.title,due:x.due,amount:x.amount,priority:d.priority,rank:d.rank});continue;}
    const due = d.due_day ? dueInPeriod(d.due_day, period.start, endEx) : null;
    const amt = minPayment(d);
    if (due && isDeferred(d, due)) continue;
    if (due && amt > 0) lines.push({ kind: 'debt', ref: d.id, label: d.title, due, amount: Math.round(amt * 100) / 100, priority: d.priority, rank: d.rank });
  }
  lines.sort((a, b) => byPriority(a, b) || a.due - b.due);
  const daily = dailyAverage(txs, today, settings.daily_budget).value;
  const living = Math.round(daily * period.length);
  const family = Math.round(Number(settings.family_limit) / (settings.pay_days?.length || 2));
  const fixed = lines.reduce((s, l) => s + l.amount, 0);
  let left = pay - fixed - living - family;
  const out = [...lines];
  out.push({ kind: 'daily', label: `Daily spending (${period.length} days × ₱${daily})`, amount: living });
  if (family > 0) out.push({ kind: 'family', label: 'Family (limit)', amount: family });
  const em = goals.find((g) => g.kind === 'emergency' && !g.done_at);
  const need = em ? Math.max(0, Number(em.target_amount || 0) - Number(em.current_amount || 0)) : 0;
  if (left > 0 && need > 0) { const b = Math.min(need, Math.round(left * 0.2)); out.push({ kind: 'buffer', label: 'Emergency buffer', amount: b }); left -= b; }
  if (left > 0) {
    const target = plan?.chosen?.order?.find((id) => debts.find((d) => d.id === id && d.status === 'active' && Number(d.balance) > 0));
    const d = debts.find((x) => x.id === target);
    if (d) out.push({ kind: 'extra', ref: d.id, label: `Extra → ${d.title}`, amount: Math.round(left) });
    else out.push({ kind: 'buffer', label: 'Savings', amount: Math.round(left) });
  }
  return { pay, salary, lines: out, shortfall: left < 0 ? Math.round(-left) : 0,
    // what can wait when money is short: lowest priority first
    canWait: left < 0 ? lines.filter((l) => l.priority === 'low' || l.priority === 'normal').sort((a, b) => byPriority(b, a)) : [] };
}

// ---------- Tracker ----------
export function streak(txs, today) {
  const days = new Set(txs.map((t) => t.occurred_on));
  let n = 0, d = startOf(today);
  if (!days.has(ymd(d))) d = addDays(d, -1);
  while (days.has(ymd(d))) { n++; d = addDays(d, -1); }
  return n;
}

export function badges({ debts, payments, txs, goals, today }) {
  const paidTotal = payments.reduce((s, p) => s + Number(p.amount), 0);
  const cleared = debts.filter((d) => d.status === 'paid').length;
  const em = goals.find((g) => g.kind === 'emergency');
  const s = streak(txs, today);
  return [
    { id: 'first-pay', name: 'First strike', note: 'Record a debt payment', got: payments.length > 0 },
    { id: 'logger', name: 'Eyes open', note: 'Log spending 7 days in a row', got: s >= 7 },
    { id: 'month-log', name: 'Field agent', note: 'Log 30 days in a row', got: s >= 30 },
    { id: 'ten-k', name: '₱10k down', note: 'Pay ₱10,000 in total', got: paidTotal >= 10000 },
    { id: 'fifty-k', name: '₱50k down', note: 'Pay ₱50,000 in total', got: paidTotal >= 50000 },
    { id: 'cleared', name: 'Target down', note: 'Clear your first debt', got: cleared >= 1 },
    { id: 'three', name: 'Hat trick', note: 'Clear three debts', got: cleared >= 3 },
    { id: 'buffer', name: 'Safety net', note: 'Fill the emergency buffer', got: !!em && Number(em.current_amount) >= Number(em.target_amount || Infinity) },
    { id: 'free', name: 'Mission complete', note: 'No active debt left', got: debts.length > 0 && !debts.some((d) => d.status === 'active') },
  ];
}

// ---------- Notifications ----------
export function buildNotices({ settings, bills, debts, txs, today, period, payments=[] }) {
  const out = [];
  const t = startOf(today);
  const ahead = Math.max(1, Number(settings.notify_days_before ?? 1)) + 1;
  const fmt = (d) => d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
  for (const b of bills.filter((x) => x.active)) {
    const due = nextDue(b.due_day, t), n = dayDiff(t, due);
    if (isDeferred(b, due)) continue;
    if (n <= ahead) out.push({ key: `due:${b.id}:${ymd(due)}`, kind: 'due', due_on: ymd(due),
      title: `${b.title} due ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : fmt(due)}`, body: `About ₱${billAmount(b, txs).toLocaleString('en-PH')}` });
  }
  for (const d of debts.filter((x) => x.status === 'active' && (x.due_day||hasSchedule(x)) && Number(x.balance) > 0 && !isSalary(x))) {
    const next=nextDebtPayment(d,settings,t,payments);if(!next)continue;
    const due=next.due,n=dayDiff(t,due);
    if (isDeferred(d, due)) continue;
    if (n <= ahead) out.push({ key: `due:${d.id}:${ymd(due)}`, kind: 'due', due_on: ymd(due),
      title: `${d.title} payment due ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : fmt(due)}`, body: `₱${next.amount.toLocaleString('en-PH')}` });
  }
  if (dayDiff(t, period.next) <= 1) out.push({ key: `payday:${ymd(period.next)}`, kind: 'payday', due_on: ymd(period.next),
    title: dayDiff(t, period.next) === 0 ? 'Payday today' : 'Payday tomorrow', body: 'Open the plan to give every peso a job.' });
  for (const e of salaryLoanEnds(debts, settings, t).filter((x) => x.left <= 2 && x.last)) {
    out.push({ key: `ending:${e.id}:${ymd(e.last)}`, kind: 'win', due_on: ymd(e.last), title: `${e.title} ends after the ${fmt(e.last)} payday`,
      body: `From then you take home ₱${e.perCutoff.toLocaleString('en-PH')} more each payday. Try not to borrow again.` });
  }
  for (const d of debts.filter((x) => x.status === 'on_hold' && x.review_on && parseYmd(x.review_on) <= t)) {
    out.push({ key: `review:${d.id}:${d.review_on}`, kind: 'review', due_on: d.review_on,
      title: `Time to look at ${d.title} again`, body: 'It has been on hold. Can you start paying it now?' });
  }
  for (const d of debts.filter((x) => x.status === 'paid' && x.paid_at)) {
    out.push({ key: `win:${d.id}`, kind: 'win', due_on: d.paid_at, title: `${d.title} is paid off`, body: 'One target down. Its monthly payment now goes to the next debt.' });
  }
  const spentToday = txs.filter((x) => x.kind === 'expense' && x.occurred_on === ymd(t)).reduce((s, x) => s + Number(x.amount), 0);
  if (spentToday > Number(settings.daily_budget) && Number(settings.daily_budget) > 0)
    out.push({ key: `budget:${ymd(t)}`, kind: 'budget', due_on: ymd(t), title: 'Over today\'s budget',
      body: `Spent ₱${spentToday.toLocaleString('en-PH')} of ₱${Number(settings.daily_budget).toLocaleString('en-PH')}. The rest of the days until payday will adjust.` });
  return out;
}

// ---------- Cutoff suggestions ----------
// Concrete ways to cover what is due before the next payday, cheapest first.
// Each: { id, title, body, saves, cost, tone: 'good' | 'ok' | 'careful', action? }
export function cutoffSuggestions({ settings, bills, debts, txs, goals, today, period, payday, plan }) {
  const out = [];
  const gap = payday.shortfall;
  const peso = (v) => `₱${Math.round(v).toLocaleString('en-PH')}`;
  const daysLeft = Math.max(1, period.daysLeft);
  const debtLines = payday.lines.filter((l) => l.kind === 'debt');
  const fam = payday.lines.find((l) => l.kind === 'family');
  const em = goals.find((g) => g.kind === 'emergency');
  const buffer = Number(em?.current_amount || 0);

  if (gap > 0) {
    if (fam?.amount) out.push({ id: 'family', tone: 'good', saves: fam.amount, cost: 0,
      title: `Skip family giving this cutoff (${peso(fam.amount)})`,
      body: 'If someone asks, say you can help next payday. This covers part of the gap at no cost.' });
    const perDay = Math.ceil(Math.min(gap, payday.lines.find((l) => l.kind === 'daily')?.amount || 0) / daysLeft);
    const daily = Number(settings.daily_budget) || 0;
    if (perDay > 0 && daily > 0 && perDay <= daily * 0.3) out.push({ id: 'daily', tone: 'good', saves: perDay * daysLeft, cost: 0,
      title: `Spend ${peso(perDay)} less a day until ${period.next.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}`,
      body: `${peso(daily - perDay)} a day instead of ${peso(daily)}: home-cooked meals, fewer rides.` });
    if (buffer > 0) out.push({ id: 'buffer', tone: 'ok', saves: Math.min(buffer, gap), cost: 0,
      title: `Use ${peso(Math.min(buffer, gap))} from your emergency buffer`,
      body: 'This is what the buffer is for. Refill it from the next payday.' });
    for (const l of debtLines) {
      const d = debts.find((x) => x.id === l.ref);
      if (!d?.can_renew) continue;
      const fee = Number(d.renew_fee) || 0;
      if (l.amount - fee <= 0) continue;
      out.push({ id: `renew:${d.id}`, ref: d.id, tone: 'careful', saves: l.amount - fee, cost: fee,
        title: `Renew ${d.title}: pay ${peso(fee)} instead of ${peso(l.amount)}`,
        body: `Moves the due date${d.renew_days ? ` by ${d.renew_days} days` : ''} and frees ${peso(l.amount - fee)} now. The ${peso(fee)} fee is lost money and the debt stays, so renew only to avoid a Critical late fee or disconnection.`,
        action: 'renew-debt' });
    }
    for (const l of debtLines) {
      const d = debts.find((x) => x.id === l.ref);
      if (!d || d.kind !== 'revolving' || Number(d.monthly_payment) <= 0) continue;
      const min = Math.min(Number(d.balance), Math.max(500, Number(d.balance) * 0.03));
      if (min < l.amount - 1) out.push({ id: `min:${d.id}`, tone: 'ok', saves: l.amount - min, cost: Math.round(Number(d.balance) * (rateInfo(d).rate || CARD_RATE_ASSUMED) * 0.5),
        title: `Pay only the minimum on ${d.title} (${peso(min)})`,
        body: 'Avoids the late fee and protects your credit record. Interest keeps running on the rest.' });
    }
    for (const l of debtLines) {
      const d = debts.find((x) => x.id === l.ref);
      if (!d || d.priority === 'critical' || d.can_renew) continue;
      if (d.kind === 'personal') out.push({ id: `ask:${d.id}`, tone: 'good', saves: l.amount, cost: 0,
        title: `Ask ${d.title} to move this payment to next payday`,
        body: 'People are usually fine with a heads-up before the date. Tell them the new date and keep it.', ref: d.id, action: 'defer-debt' });
      else if (d.kind === 'installment') out.push({ id: `ext:${d.id}`, tone: 'ok', saves: l.amount, cost: Number(d.late_fee) || 0,
        title: `Ask ${d.title} for an extension or payment arrangement`,
        body: `Call or message before the due date. Many lenders allow a few days' grace or a restructure.${Number(d.late_fee) ? ` If not, the late fee is ${peso(d.late_fee)}.` : ''}`, ref: d.id, action: 'defer-debt' });
    }
    for (const l of payday.canWait.filter((x) => x.kind === 'bill')) {
      const b = bills.find((x) => x.id === l.ref);
      if (!b || b.has_cutoff) continue;
      out.push({ id: `wait:${b.id}`, tone: Number(b.late_fee) ? 'ok' : 'good', saves: l.amount, cost: Number(b.late_fee) || 0,
        title: `Pay ${b.title} next payday`, body: Number(b.late_fee) ? `Late fee about ${peso(b.late_fee)}.` : 'No penalty is set for it.', ref: b.id, action: 'defer-bill' });
    }
    out.sort((a, b) => a.cost - b.cost || b.saves - a.saves);
    let covered = 0;
    for (const sgg of out) { sgg.covers = covered < gap; covered += sgg.saves; }
    return { gap, list: out, covered: Math.min(covered, gap) };
  }

  // No gap: how to use what is left over.
  const extra = payday.lines.find((l) => l.kind === 'extra');
  if (extra) out.push({ id: 'extra', tone: 'good', saves: 0, cost: 0, title: `Pay ${peso(extra.amount)} extra on ${extra.label.replace('Extra → ', '')}`,
    body: 'It is first in your best order. Every extra peso there saves the most interest.' });
  const disc = debts.filter((d) => d.status === 'active' && d.kind === 'installment' && d.early_discount === true && Number(d.balance) > 0);
  for (const d of disc.slice(0, 2)) out.push({ id: `early:${d.id}`, tone: 'ok', saves: 0, cost: 0,
    title: `Ask ${d.title} for the early payoff amount`, body: 'It gives a discount for paying early. If the payoff amount is low, clearing it frees its monthly payment.' });
  return { gap: 0, list: out, covered: 0 };
}

// ---------- Small cash spending ----------
export const SMALL = 50; // spending at or under this counts as "small"
const CAT_WORDS = {
  fare: ['jeep', 'jeepney', 'tric', 'trike', 'tricycle', 'bus', 'mrt', 'lrt', 'grab', 'angkas', 'joyride', 'taxi', 'fare', 'pamasahe', 'uv', 'fx', 'pedicab', 'parking', 'gas', 'toll'],
  load: ['load', 'data', 'promo', 'regular load', 'giga', 'unli'],
  food: ['food', 'kain', 'lunch', 'dinner', 'breakfast', 'almusal', 'tanghalian', 'hapunan', 'merienda', 'meryenda', 'snack', 'snacks', 'candy', 'kendi', 'tubig', 'water',
    'kape', 'coffee', 'softdrinks', 'soda', 'coke', 'juice', 'tinapay', 'bread', 'pandesal', 'rice', 'kanin', 'ulam', 'fishball', 'kwek', 'chichirya', 'biscuit', 'ice', 'milk tea', 'yakult', 'gum'],
  household: ['sabon', 'soap', 'shampoo', 'toothpaste', 'detergent', 'grocery', 'groceries', 'tissue', 'plastic', 'kandila', 'yelo'],
  health: ['gamot', 'medicine', 'biogesic', 'vitamins', 'mask', 'alcohol'],
  fees: ['fee', 'charge', 'cash out', 'cashout', 'withdraw', 'atm', 'tip', 'xerox', 'print', 'photocopy'],
};
// Guess the category from a note like "jeep pauwi" or "candy".
export function guessCat(note) {
  const t = ` ${String(note || '').toLowerCase().replace(/[^a-z0-9ñ ]+/g, ' ')} `;
  if (!t.trim()) return null;
  for (const [cat, words] of Object.entries(CAT_WORDS)) if (words.some((w) => t.includes(` ${w} `) || t.includes(` ${w}s `))) return cat;
  return null;
}

// Most-used notes on small expenses, newest first among ties.
export function commonNotes(txs, limit = 8) {
  const seen = new Map();
  for (const t of [...txs].sort((a, b) => (b.occurred_on > a.occurred_on ? 1 : -1))) {
    if (t.kind !== 'expense' || !t.note || Number(t.amount) > SMALL) continue;
    const key = t.note.trim().toLowerCase();
    const cur = seen.get(key) || { note: t.note.trim(), category: t.category, amount: Number(t.amount), n: 0 };
    cur.n += 1; seen.set(key, cur);
  }
  return [...seen.values()].sort((a, b) => b.n - a.n).slice(0, limit);
}

// Totals of small expenses for a day and a month.
export function smallSpend(txs, today) {
  const day = ymd(today), month = day.slice(0, 7);
  const small = txs.filter((t) => t.kind === 'expense' && Number(t.amount) <= SMALL);
  const pick = (list) => ({ count: list.length, total: Math.round(list.reduce((a, t) => a + Number(t.amount), 0) * 100) / 100 });
  const m = small.filter((t) => t.occurred_on.startsWith(month));
  const top = {};
  for (const t of m) { const k = (t.note || 'No note').trim(); top[k] = (top[k] || 0) + Number(t.amount); }
  return { today: pick(small.filter((t) => t.occurred_on === day)), month: pick(m),
    top: Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([note, total]) => ({ note, total: Math.round(total * 100) / 100 })) };
}

// Counted cash vs the app's balance: what entry fixes the gap.
export function cashGap(balance, counted) {
  const diff = Math.round((Number(counted) - Number(balance)) * 100) / 100;
  if (Math.abs(diff) < 0.01) return null;
  return diff < 0 ? { kind: 'expense', amount: -diff } : { kind: 'income', amount: diff };
}

export const SCHEDULE_FREQ=[['legacy','Existing monthly'],['once','One-time'],['daily','Daily'],['weekly','Weekly'],['biweekly','Every two weeks'],['cutoff','Every payday'],['twice_monthly','Twice monthly (custom days)'],['monthly','Monthly'],['bimonthly','Every two months'],['custom','Every N days'],['dates','Specific dates and amounts'],['flexible','No fixed schedule']];
export const hasSchedule=d=>!!d.payment_schedule?.frequency&&!isSalary(d);
export const scheduleLabel=d=>SCHEDULE_FREQ.find(([v])=>v===d.payment_schedule?.frequency)?.[1]||'Monthly';
const sr=n=>Math.round(n*100)/100;
export function scheduleMonthly(d,settings={}){
 const q=d.payment_schedule;if(!hasSchedule(d))return minPayment(d);
 const a=Number(q.amount)||0,f={daily:365.25/12,weekly:365.25/84,biweekly:365.25/168,cutoff:settings.pay_days?.length||2,twice_monthly:2,monthly:1,bimonthly:.5,custom:365.25/12/Math.max(1,Number(q.interval)||1)};
 if(q.frequency==='once')return Math.min(Number(d.balance),a||Number(d.balance));
 if(q.frequency==='dates')return Math.min(Number(d.balance),(q.dates||[]).reduce((s,x)=>s+Number(x.amount||0),0));
 return Math.min(Number(d.balance),sr(a*(f[q.frequency]||0)));
}
// Actual payments since the first date cover scheduled amounts oldest first.
export function debtSchedule(d,settings,from,to,payments=[],asOf=from){
 if(!hasSchedule(d)||d.status!=='active'||!(Number(d.balance)>0)||to<from)return [];
 const q=d.payment_schedule,start=q.start?parseYmd(q.start):startOf(from),end=startOf(to),a=Number(q.amount)||0,all=[];
 if(!Number.isFinite(+start)||q.frequency==='flexible')return [];
 const add=(dt,amount=a)=>{
   if(dt<start||dt>end||!Number.isFinite(+dt))return;
   if(q.move_date===ymd(dt)&&q.move_to)dt=parseYmd(q.move_to);
   if(dt>end||isDeferred(d,dt))return;
   if(q.change_date&&ymd(dt)>=q.change_date&&q.change_amount!=null&&!['dates','once'].includes(q.frequency))amount=Number(q.change_amount);
   if(amount>0)all.push({due:dt,amount:sr(amount)});
 };
 if(q.frequency==='once')add(start,a||Number(d.balance));
 else if(q.frequency==='dates')for(const x of q.dates||[])add(parseYmd(x.date),Number(x.amount));
 else if(q.frequency==='cutoff'){
   // Every payday follows configured days; the first agreed date itself is not moved.
   add(start);for(const dt of paydaysBetween(addDays(start,1),end,settings.pay_days||[15,31],settings.weekend_rule||'before'))add(dt);
 }else if(['monthly','bimonthly','twice_monthly'].includes(q.frequency)){
   for(let i=0;i<1200;i+=q.frequency==='bimonthly'?2:1){
     const m=new Date(start.getFullYear(),start.getMonth()+i,1);if(m>end)break;
     const days=q.frequency==='twice_monthly'?[...new Set(q.days||[15,31])]:[start.getDate()];
     const unique=new Set(days.map(day=>ymd(dateIn(m.getFullYear(),m.getMonth(),Number(day)))));
     for(const k of unique)add(parseYmd(k));
   }
 }else{
   const step={daily:1,weekly:7,biweekly:14,custom:Math.max(1,Math.min(365,Number(q.interval)||1))}[q.frequency];
   if(step)for(let dt=start,i=0;dt<=end&&i<50000;dt=addDays(dt,step),i++)add(dt);
 }
 all.sort((x,y)=>x.due-y.due);
 let credit=payments.filter(p=>p.debt_id===d.id&&!p.auto&&p.paid_on>=ymd(start)&&p.paid_on<=ymd(asOf)).reduce((s,p)=>s+Number(p.amount),0),balance=Number(d.balance);
 const out=[];
 for(const x of all){
   const used=Math.min(credit,x.amount);credit=sr(credit-used);
   const amount=sr(Math.min(balance,x.amount-used));if(amount<=0)continue;
   const due=x.due<asOf?startOf(asOf):x.due;balance=sr(balance-amount);
   if(due>=from&&due<=to)out.push({due,amount});
   if(balance<=0)break;
 }
 return out;
}
export function nextDebtPayment(d,settings,today,payments=[]){
 if(hasSchedule(d))return debtSchedule(d,settings,today,addDays(today,730),payments,today)[0]||null;
 if(!d.due_day||isSalary(d))return null;
 let due=nextDue(d.due_day,today);if(d.deferred_until&&due<parseYmd(d.deferred_until))due=nextDue(d.due_day,parseYmd(d.deferred_until));
 return {due,amount:minPayment(d)};
}
export const isThirteenth=p=>/13(?:th)?[\s-]*(?:month|mo\b)|thirteenth[\s-]*month/i.test(String(p.note||p.label||''));
export function estimateAnnualBonus(data){
 const prior=(data.payslips||[]).filter(p=>p.kind==='bonus'&&isThirteenth(p)&&Number(p.net)>0).sort((a,b)=>b.pay_date.localeCompare(a.pay_date))[0];
 return prior?Number(prior.net):0;
}
