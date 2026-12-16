// Screens. Each returns HTML; every value from the database goes through esc().
import { esc, peso, money, shortDate, longDate, monthYear, pct, icon } from './ui.js';

let ringN = 0;
// Progress ring (SVG): works on any background.
export function ring(p, top, bottom, size = 100) {
  const id = `rg${++ringN}`, c = 2 * Math.PI * 42;
  return `<svg class="ringsvg" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="${esc(top)} ${esc(bottom)}">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#34e3a4"/><stop offset=".55" stop-color="#5cc8ff"/><stop offset="1" stop-color="#b3a8ff"/></linearGradient></defs>
    <circle class="bg" cx="50" cy="50" r="42" fill="none" stroke-width="10"/>
    <circle cx="50" cy="50" r="42" fill="none" stroke="url(#${id})" stroke-width="10" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - Math.max(0, Math.min(100, p)) / 100)).toFixed(1)}" transform="rotate(-90 50 50)"/>
    <text x="50" y="50" text-anchor="middle" font-size="20" font-weight="800">${esc(top)}</text>
    <text x="50" y="66" text-anchor="middle" font-size="9" opacity=".8">${esc(bottom)}</text></svg>`;
}
import * as P from './plan.js';
import { APP_VERSION } from './config.js';
import { platform } from './updater.js';

const PRI_LABEL = { critical: 'Critical', high: 'High', normal: 'Normal', low: 'Low' };
const priChip = (p) => `<span class="pri pri-${esc(p)}">${PRI_LABEL[p] || 'Normal'}</span>`;
export const CATS = [['food', 'Food'], ['fare', 'Fare'], ['load', 'Load'], ['household', 'Household'], ['health', 'Health'],
  ['shopping', 'Shopping'], ['fun', 'Fun'], ['fees', 'Fees'], ['other', 'Other']];
export const catName = (c) => (CATS.find(([v]) => v === c) || [c, c.charAt(0).toUpperCase() + c.slice(1)])[1];
const KIND_LABEL = { expense: 'Expense', income: 'Income', family_in: 'From family', family_out: 'To family', bill: 'Bill' };
const payeeName = (st, id) => st.data.payees.find((p) => p.id === id)?.name || '';
const monthStart = (d) => new Date(d.getFullYear(), d.getMonth(), 1);

const sumBy = (arr, f) => arr.reduce((s, x) => s + Number(f(x) || 0), 0);
const inRange = (dstr, a, bEx) => { const d = P.parseYmd(dstr); return d >= a && d < bEx; };

export function derive(data) {
  const today = P.startOf(new Date());
  const settings = data.settings || { pay_amount: 0, pay_days: [15, 31], weekend_rule: 'before', daily_budget: 250, family_limit: 0, buffer_goal: 5000, target_date: '2027-12-31', strategy: 'auto', notify_days_before: 1 };
  const period = P.currentPeriod(today, settings);
  const picture = P.monthlyPicture({ settings, bills: data.bills, debts: data.debts, txs: data.txs, goals: data.goals, today });
  const plan = P.bestPlan(data.debts, picture.debtBudget, settings.strategy);
  const payday = P.paydayPlan({ settings, bills: data.bills, debts: data.debts, txs: data.txs, goals: data.goals, today, period, plan, payments:data.payments, asOf:today });
  const active = data.debts.filter((d) => d.status === 'active');
  const onHold = data.debts.filter((d) => d.status === 'on_hold');
  const totalDebt = sumBy(active, (d) => d.balance);
  const holdDebt = sumBy(onHold, (d) => d.balance);
  const freeDate = plan.chosen.done ? new Date(today.getFullYear(), today.getMonth() + plan.chosen.months, 1) : null;
  const target = P.parseYmd(settings.target_date);
  const monthsVsTarget = freeDate ? (target.getFullYear() - freeDate.getFullYear()) * 12 + target.getMonth() - freeDate.getMonth() : null;
  // Spending allowance for this pay period
  const periodSpent = sumBy(data.txs.filter((t) => t.kind === 'expense' && inRange(t.occurred_on, period.start, period.next)), (t) => t.amount);
  const spentBeforeToday = sumBy(data.txs.filter((t) => t.kind === 'expense' && inRange(t.occurred_on, period.start, today)), (t) => t.amount);
  const spentToday = sumBy(data.txs.filter((t) => t.kind === 'expense' && t.occurred_on === P.ymd(today)), (t) => t.amount);
  const daily = picture.daily.value;
  const allowance = Math.round(daily * period.length);
  const todayAllowance = Math.max(0, Math.round((allowance - spentBeforeToday) / Math.max(1, period.daysLeft)));
  // Look one cutoff ahead so a short payday is seen early.
  const nextPeriod = P.currentPeriod(period.next, settings);
  const nextPayday = P.paydayPlan({ settings, bills: data.bills, debts: data.debts, txs: data.txs, goals: data.goals, today: period.next, period: nextPeriod, plan, payments:data.payments, asOf:today });
  // If the next cutoff is short, this cutoff's leftover is set aside for it instead of going to extra debt payments.
  const ex = payday.lines.find((l) => l.kind === 'extra' || (l.kind === 'buffer' && l.label === 'Savings'));
  if (ex && nextPayday.shortfall > 0) {
    const keep = Math.min(ex.amount, nextPayday.shortfall);
    ex.amount -= keep;
    payday.lines.splice(payday.lines.indexOf(ex), 0, { kind: 'buffer', label: `Set aside for the ${P.parseYmd(P.ymd(period.next)).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })} cutoff`, amount: keep });
    if (ex.amount <= 0) payday.lines.splice(payday.lines.indexOf(ex), 1);
    nextPayday.shortfall -= keep;
  }
  const suggestions = P.cutoffSuggestions({ settings, bills: data.bills, debts: data.debts, txs: data.txs, goals: data.goals, today, period, payday, plan });
  return { data, today, settings, period, picture, plan, payday, suggestions, nextPeriod, nextPayday, active, onHold, totalDebt, holdDebt, freeDate, target,
    monthsVsTarget, periodSpent, spentToday, allowance, todayAllowance, daily };
}

// ---------- Shared pieces ----------
function bar(value, max, cls = '') {
  return `<div class="bar ${cls}" role="img" aria-label="${pct(value, max)}%"><span style="width:${pct(value, max)}%"></span></div>`;
}
function emptyState(title, body, action) {
  return `<div class="empty"><h3>${esc(title)}</h3><p>${esc(body)}</p>${action || ''}</div>`;
}
const debtAction = (d) => `<div class="row-actions">
  <button class="btn sm primary" data-action="pay-debt" data-id="${esc(d.id)}">Pay</button>
  <button class="icon-btn" data-action="edit-debt" data-id="${esc(d.id)}" aria-label="Edit ${esc(d.title)}">${icon('edit', 18)}</button></div>`;

function freeLine(st) {
  if (!st.active.length) return st.data.debts.length ? 'No active debt' : 'Add your debts to see your date';
  if (!st.freeDate) return st.plan.chosen.shortfall > 0 ? `Short ${peso(st.plan.chosen.shortfall)} a month for the minimums` : 'Not reachable at this budget';
  return `Debt-free by ${monthYear(st.freeDate)}`;
}
function targetChip(st) {
  if (st.monthsVsTarget == null || !st.active.length) return '';
  const m = st.monthsVsTarget;
  if (m >= 0) return `<span class="chip-status good">${m === 0 ? 'Right on target' : `${m} month${m === 1 ? '' : 's'} early`}</span>`;
  return `<span class="chip-status bad">${-m} month${m === -1 ? '' : 's'} late</span>`;
}

// ---------- Setup ----------
function setupCard(st) {
  const s = st.data.settings;
  const steps = [
    { done: s?.onboarded && (Number(s.pay_amount) > 0 || Number(s.gross_pay) > 0), label: 'Set your pay and daily budget', action: 'edit-pay' },
    { done: st.data.debts.length > 0, label: 'Add your debts (who you owe)', action: 'add-debt' },
    { done: st.data.bills.length > 0, label: 'Add your bills', action: 'add-bill' },
    { done: st.data.txs.length > 0, label: 'Log your first expense', action: 'add-tx' },
  ];
  if (steps.every((x) => x.done)) return '';
  return `<section class="card setup span-2"><h2>Set up your mission</h2><ol class="steps">${steps.map((x) =>
    `<li class="${x.done ? 'done' : ''}"><span class="dot">${x.done ? icon('check', 16) : ''}</span>
      <span class="grow">${x.label}</span>${x.done ? '' : `<button class="btn sm" data-action="${x.action}">Start</button>`}</li>`).join('')}</ol></section>`;
}

// ---------- Dashboard ----------
// This payday's lines with what has been paid on each so far.
export function cutoffLines(st) {
  const d = st.data;
  const paidFor = (l) => {
    if (l.kind === 'bill') return sumBy(d.txs.filter((t) => t.bill_id === l.ref && inRange(t.occurred_on, st.period.start, st.period.next)), (t) => t.amount);
    if (l.kind === 'debt' || l.kind === 'extra') return sumBy(d.payments.filter((p) => p.debt_id === l.ref && !p.auto && inRange(p.paid_on, st.period.start, st.period.next)), (p) => p.amount);
    if (l.kind === 'daily') return st.periodSpent;
    if (l.kind === 'family') return sumBy(d.txs.filter((t) => t.kind === 'family_out' && inRange(t.occurred_on, st.period.start, st.period.next)), (t) => t.amount);
    return 0;
  };
  // Debt lines: the minimum and the extra for the same debt share payments.
  const debtPaid = {};
  return st.payday.lines.map((l) => {
    let paid = paidFor(l);
    if (l.kind === 'debt' || l.kind === 'extra') { const used = debtPaid[l.ref] || 0; paid = Math.max(0, paid - used); debtPaid[l.ref] = used + Math.min(paid, l.amount); }
    return { ...l, paid: Math.min(paid, l.kind === 'daily' || l.kind === 'family' ? paid : l.amount) };
  });
}

const greeting = (h) => (h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening');
const W_IC = { bank: ['bank', 'g-sky'], ewallet: ['phone', 'g-mint'], cash: ['cash', 'g-amber'], other: ['wallet', 'g-violet'] };

export function dashboard(st) {
  const d = st.data;
  const now = st.today;
  const mStart = monthStart(now), mNext = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const paidThisMonth = sumBy(d.payments.filter((p) => inRange(p.paid_on, mStart, mNext)), (p) => p.amount);
  const orig = sumBy(d.debts.filter((x) => x.status !== 'on_hold'), (x) => x.original_amount || x.balance);
  const left = st.totalDebt;
  const monthTx = d.txs.filter((t) => inRange(t.occurred_on, mStart, mNext));
  const byCat = {};
  for (const t of monthTx.filter((t) => t.kind === 'expense')) byCat[t.category] = (byCat[t.category] || 0) + Number(t.amount);
  const famOut = sumBy(monthTx.filter((t) => t.kind === 'family_out'), (t) => t.amount);
  const famIn = sumBy(monthTx.filter((t) => t.kind === 'family_in'), (t) => t.amount);
  if (famOut) byCat.family = famOut;
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const catMax = cats[0]?.[1] || 1;
  const week = upcoming(st, 7);
  const recent = d.debts.filter((x) => x.status === 'paid' && x.paid_at && P.dayDiff(P.parseYmd(x.paid_at), now) <= 45);
  const streak = P.streak(d.txs, now);
  const spentPct = pct(st.periodSpent, st.allowance);
  const done = pct(orig - left, orig);

  return `
  <div class="greet"><b>${greeting(new Date().getHours())}</b><span class="muted">${esc(now.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' }))}</span></div>
  <section class="band hero2">
    ${ring(done, `${done}%`, 'paid off')}
    <div class="hero-txt">
      <p class="eyebrow">Debt left</p>
      <p class="big">${peso(left)}</p>
      <p class="sub">${esc(freeLine(st))} ${targetChip(st)}</p>
      <p class="sub">${paidThisMonth ? `↓ ${peso(paidThisMonth)} paid this month` : 'No payments yet this month'}${st.holdDebt ? ` · ${peso(st.holdDebt)} on hold` : ''}</p>
    </div>
    ${st.picture.shortfall ? `<p class="gap-note">Income is short ${peso(st.picture.shortfall)} a month. The plan shows how to cover it.</p>` : ''}
    <div class="actions"><button class="btn on-dark sm" data-nav="plan">Open this payday's plan</button></div>
  </section>
  <nav class="quick" aria-label="Quick actions">
    <button data-action="add-income"><span class="qi g-mint">${icon('income', 26)}</span>Income</button>
    <button data-action="add-tx"><span class="qi g-rose">${icon('minus', 26)}</span>Expense</button>
    <button data-action="pay-picker"><span class="qi g-violet">${icon('check', 26)}</span>Pay debt</button>
    <button data-action="quick-cash"><span class="qi g-amber">${icon('cash', 24)}</span>Cash</button>
    <button data-action="wallets"><span class="qi g-sky">${icon('bank', 24)}</span>Bank</button>
  </nav>
  ${updateCard(st)}
  <div class="grid">
    ${setupCard(st)}
    ${salaryCard(st)}
    <section class="card">
      <header class="card-head"><h2>Where your money is</h2><b>${peso(sumBy(d.wallets.filter((w) => !w.archived), (w) => w.balance))}</b></header>
      <div class="wallets">${d.wallets.filter((w) => !w.archived).map((w) => { const [ic, g] = W_IC[w.kind] || W_IC.other; return `<button class="wt" data-action="edit-wallet" data-id="${esc(w.id)}">
        <span class="wic ${g}">${icon(ic, 16)}</span><small>${esc(w.name)}</small><b>${money(w.balance)}</b></button>`; }).join('')}
        <button class="wt add" data-action="add-wallet">${icon('plus', 20)}Add bank</button></div>
    </section>
    ${st.suggestions.gap || st.nextPayday.shortfall || st.picture.shortfall ? suggestionsCard(st, true) : ''}
    ${loansCard(st)}
    ${recent.length && st.onHold.length ? resumeCard(st, recent[0]) : ''}
    <section class="card">
      <header class="card-head"><h2>This cutoff</h2><span class="muted">${shortDate(st.period.start)} – ${shortDate(st.period.end)}</span></header>
      ${cutoffBars(st)}
      <p class="kpi" style="margin-top:14px">${peso(st.todayAllowance)}<small> you can spend today</small></p>
      ${bar(st.periodSpent, st.allowance, spentPct > 100 ? 'over' : spentPct > 85 ? 'warn' : '')}
      <p class="muted">Spent ${peso(st.periodSpent)} of ${peso(st.allowance)} · ${st.period.daysLeft} day${st.period.daysLeft === 1 ? '' : 's'} to payday</p>
    </section>
    <section class="card">
      <header class="card-head"><h2>Next 7 days</h2><button class="link" data-nav="plan">Plan</button></header>
      ${week.length ? `<ul class="list">${week.map((w) => `<li class="${w.priority === 'critical' ? 'crit' : ''}">
        <span class="date">${shortDate(w.due)}</span><span class="grow">${esc(w.label)}</span>${priChip(w.priority)}<b>${money(w.amount)}</b></li>`).join('')}</ul>`
        : '<p class="muted">Nothing due in the next 7 days.</p>'}
    </section>
    ${d.debts.length ? `<section class="card span-2 chart-card">
      <header class="card-head"><h2>Total debt over time</h2><span class="muted">solid: actual · dotted: plan</span></header>
      <svg id="debt-chart" class="chart" role="img" aria-label="Total debt over time"></svg>
    </section>` : ''}
    <section class="card">
      <header class="card-head"><h2>Spending this month</h2><button class="link" data-nav="spending">All</button></header>
      ${cats.length ? `<ul class="bars">${cats.map(([c, v]) => `<li><span class="lbl">${esc(c === 'family' ? 'Family' : catName(c))}</span>
        ${bar(v, catMax, c === 'family' && st.settings.family_limit > 0 && v > st.settings.family_limit ? 'over' : '')}<b>${money(v)}</b></li>`).join('')}</ul>`
        : '<p class="muted">Nothing logged this month yet.</p>'}
    </section>
    <section class="card">
      <header class="card-head"><h2>Plan vs actual</h2><span class="muted">last paydays</span></header>
      ${planVsActual(st)}
    </section>
    <section class="card span-2">
      <header class="card-head"><h2>Debts by who you owe</h2><button class="link" data-nav="debts">Manage</button></header>
      ${byPayee(st)}
    </section>
    <section class="card strip span-2">
      <div><p class="eyebrow">Family this month</p><p class="mid">${peso(famIn)} in · ${peso(famOut)} out</p>
        ${st.settings.family_limit > 0 ? `<p class="muted">Limit ${peso(st.settings.family_limit)} · ${peso(Math.max(0, st.settings.family_limit - famOut))} left to give</p>` : ''}</div>
      <div><p class="eyebrow">Logging streak</p><p class="mid">${streak} day${streak === 1 ? '' : 's'}</p></div>
    </section>
  </div>`;
}

// Next salary: when, how much really comes home, and what payroll takes first.
function salaryCard(st) {
  const s = st.settings;
  if (!(Number(s.gross_pay) > 0 || Number(s.pay_amount) > 0)) return '';
  const recorded = st.data.paydays.some((p) => p.pay_date === P.ymd(st.period.start));
  const todayIsPay = P.ymd(st.period.start) === P.ymd(st.today);
  const date = recorded || !todayIsPay ? st.period.next : st.period.start;
  const sal = recorded || !todayIsPay ? P.salaryFor(s, st.data.debts, st.period.next) : st.payday.salary;
  const bank = st.data.wallets.find((w) => w.kind === 'bank' && !w.archived);
  const unrecorded = !recorded && P.dayDiff(st.period.start, st.today) <= 5;
  return `<section class="card">
    <header class="card-head"><h2>${unrecorded ? 'Salary this payday' : 'Next salary'}</h2><button class="link" data-action="edit-pay">Edit pay</button></header>
    <div class="payday-row"><div class="dbox">${unrecorded ? st.period.start.getDate() : date.getDate()}<small>${esc((unrecorded ? st.period.start : date).toLocaleDateString('en-PH', { month: 'short' }).toUpperCase())}</small></div>
      <div class="t"><b>${money(unrecorded ? st.payday.salary.takeHome : sal.takeHome)}</b><span>take-home${bank ? ` · goes to ${esc(bank.name)}` : ''}${unrecorded ? '' : ` · in ${P.dayDiff(st.today, date)} day${P.dayDiff(st.today, date) === 1 ? '' : 's'}`}</span></div>
      ${unrecorded ? '<button class="btn primary sm" data-action="receive-pay">I got paid</button>' : ''}</div>
    ${(unrecorded ? st.payday.salary : sal).loans.length || sal.mode === 'gross' ? deductList(unrecorded ? st.payday.salary : sal) : ''}
  </section>`;
}
function deductList(sal) {
  return `<div class="deduct">${sal.mode === 'gross' ? `<div><span>Gross pay</span><b>${money(sal.gross)}</b></div><div><span>Tax and government</span><span>− ${money(sal.gov)}</span></div>` : ''}
    ${sal.loans.map((l) => `<div><span>${esc(l.label)} <small class="muted">from salary</small></span><span>− ${money(l.amount)}</span></div>`).join('')}
    <div class="tot"><span>Take-home</span><span>${money(sal.takeHome)}</span></div></div>`;
}

// When salary loans end and take-home goes up.
function loansCard(st) {
  const ends = P.salaryLoanEnds(st.data.debts, st.settings, st.today);
  if (!ends.length) return '';
  let up = 0;
  const base = P.salaryFor(st.settings, st.data.debts, st.period.next).takeHome;
  return `<section class="card">
    <header class="card-head"><h2>Taken from your salary</h2><span class="muted">${money(ends.reduce((a, e) => a + e.perCutoff, 0))} each payday</span></header>
    <ul class="loans">${ends.map((e) => { up += e.perCutoff; return `<li class="${e.left <= 3 ? 'soon' : ''}"><b>${esc(e.title)}</b><span class="up">+${money(e.perCutoff)}</span>
      <small>${e.left} payday${e.left === 1 ? '' : 's'} left · last ${e.last ? shortDate(e.last) + ', ' + e.last.getFullYear() : '—'}</small><small style="text-align:right">take-home ~${money(base + up)}</small>
      ${e.left <= 3 ? `<small style="grid-column:1/-1">Almost done. Not borrowing again gives you ${money(e.perCutoff)} more every payday.</small>` : ''}</li>`; }).join('')}</ul>
  </section>`;
}

function cutoffBars(st) {
  const lines = cutoffLines(st);
  const g = (kinds) => { const ls = lines.filter((l) => kinds.includes(l.kind)); return [sumBy(ls, (l) => l.paid), sumBy(ls, (l) => l.amount)]; };
  const rows = [['Bills', g(['bill']), 'c-bill'], ['Debts', g(['debt', 'extra']), 'c-debt'], ['Daily spending', g(['daily']), 'c-daily']].filter(([, [, t]]) => t > 0);
  if (!rows.length) return '<p class="muted">Nothing planned for this cutoff yet.</p>';
  return `<ul class="cut">${rows.map(([l, [p, t], c]) => `<li><div>${l} <span>${money(p)} / ${money(t)}</span></div>${bar(p, t, c)}</li>`).join('')}</ul>`;
}

function resumeCard(st, paid) {
  const h = [...st.onHold].sort(P.byPriority)[0];
  const freed = Number(paid.monthly_payment) || 0;
  const amt = Math.min(freed || 1000, Number(h.balance));
  const months = amt > 0 ? Math.ceil(Number(h.balance) / amt) : null;
  const when = months ? monthYear(new Date(st.today.getFullYear(), st.today.getMonth() + months, 1)) : '';
  return `<section class="card resume span-2"><h2>${esc(paid.title)} is paid off</h2>
    <p>${freed ? `You now have <b>${money(freed)} free each month</b>. ` : ''}Start paying <b>${esc(h.title)}</b> again?
    At ${money(amt)} a month it would be paid by <b>${esc(when)}</b>.</p>
    <div class="row-actions"><button class="btn primary sm" data-action="resume-debt" data-id="${esc(h.id)}">Yes, resume</button>
    <button class="btn sm" data-action="edit-debt" data-id="${esc(h.id)}">Pick an amount</button></div></section>`;
}

function upcoming(st, days) {
  const out = [];
  const end = P.addDays(st.today, days);
  for (const b of st.data.bills.filter((x) => x.active)) {
    const due = P.nextDue(b.due_day, st.today);
    if (due <= end) out.push({ due, label: b.title, amount: P.billAmount(b, st.data.txs), priority: b.priority, rank: b.rank });
  }
  for (const d of st.active) {
    if(Number(d.balance)<=0||P.isSalary(d))continue;
    const dates=P.hasSchedule(d)?P.debtSchedule(d,st.settings,st.today,end,st.data.payments,st.today):[P.nextDebtPayment(d,st.settings,st.today,st.data.payments)].filter(Boolean);
    for(const x of dates)if(x.due<=end)out.push({due:x.due,label:d.title,amount:x.amount,priority:d.priority,rank:d.rank});
  }
  return out.sort((a, b) => P.byPriority(a, b) || a.due - b.due);
}

function planVsActual(st) {
  const rows = st.data.paydays.slice(0, 6).map((pd) => {
    const al = st.data.allocations.filter((a) => a.payday_id === pd.id && ['bill', 'debt', 'extra'].includes(a.kind));
    const planned = sumBy(al, (a) => a.planned), actual = sumBy(al, (a) => a.actual);
    return { pd, planned, actual, diff: actual - planned };
  });
  if (!rows.length) return '<p class="muted">Record a payday on the Plan screen to start tracking.</p>';
  return `<ul class="list">${rows.map((r) => `<li><span class="date">${shortDate(r.pd.pay_date)}</span>
    <span class="grow">${money(r.actual)} of ${money(r.planned)}</span>
    ${r.planned === 0 ? '' : r.diff >= -0.5 ? `<span class="chip-status good">${r.diff > 0.5 ? `+${money(r.diff)}` : 'On plan'}</span>` : `<span class="chip-status bad">${money(-r.diff)} short</span>`}</li>`).join('')}</ul>`;
}

function byPayee(st) {
  const groups = {};
  for (const d of st.active) {
    const k = payeeName(st, d.payee_id) || 'Other';
    (groups[k] ||= []).push(d);
  }
  const list = Object.entries(groups).map(([k, ds]) => ({ k, ds, bal: sumBy(ds, (x) => x.balance), orig: sumBy(ds, (x) => x.original_amount || x.balance) }))
    .sort((a, b) => b.bal - a.bal);
  if (!list.length) return emptyState('No active debts', 'Add who you owe so the app can plan the payoff.', '<button class="btn primary" data-action="add-debt">Add a debt</button>');
  return `<ul class="payees">${list.map((g) => `<li><div class="payee-top"><b>${esc(g.k)}</b><span class="muted">${g.ds.length} item${g.ds.length === 1 ? '' : 's'}</span><b class="amt">${money(g.bal)}</b></div>
    ${bar(g.orig - g.bal, g.orig)}</li>`).join('')}</ul>`;
}

// Debt chart: snapshots (actual) then the plan (dotted).
export function drawDebtChart(svg, st) {
  if (!svg) return;
  const w = svg.clientWidth || 600, h = svg.clientHeight || 220;
  const pad = { l: 56, r: 12, t: 12, b: 26 };
  const hist = st.data.snapshots.map((s) => ({ d: P.parseYmd(s.month), v: Number(s.total_debt) }));
  const nowM = monthStart(st.today);
  if (!hist.length || +hist[hist.length - 1].d !== +nowM) hist.push({ d: nowM, v: st.totalDebt });
  else hist[hist.length - 1].v = st.totalDebt;
  const tl = st.plan.chosen.timeline;
  const proj = tl.slice(0, 61).map((v, i) => ({ d: new Date(nowM.getFullYear(), nowM.getMonth() + i, 1), v }));
  const pts = [...hist, ...proj];
  const target = monthStart(st.target);
  const t0 = Math.min(...pts.map((p) => +p.d)), t1 = Math.max(+target, ...pts.map((p) => +p.d));
  const vmax = Math.max(1, ...pts.map((p) => p.v)) * 1.08;
  const x = (d) => pad.l + ((+d - t0) / Math.max(1, t1 - t0)) * (w - pad.l - pad.r);
  const y = (v) => pad.t + (1 - v / vmax) * (h - pad.t - pad.b);
  const path = (arr) => arr.map((p, i) => `${i ? 'L' : 'M'}${x(p.d).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const ticks = [0, 0.5, 1].map((f) => vmax / 1.08 * f);
  const years = [];
  for (let yr = new Date(t0).getFullYear() + 1; yr <= new Date(t1).getFullYear(); yr++) years.push(new Date(yr, 0, 1));
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.innerHTML = `
    ${ticks.map((v) => `<line class="grid-l" x1="${pad.l}" x2="${w - pad.r}" y1="${y(v)}" y2="${y(v)}"/>
      <text class="axis" x="${pad.l - 8}" y="${y(v) + 4}" text-anchor="end">${v >= 1000 ? `₱${Math.round(v / 1000)}k` : `₱${Math.round(v)}`}</text>`).join('')}
    ${years.map((d) => `<text class="axis" x="${x(d)}" y="${h - 6}" text-anchor="middle">${d.getFullYear()}</text>`).join('')}
    <line class="target-l" x1="${x(target)}" x2="${x(target)}" y1="${pad.t}" y2="${h - pad.b}"/>
    <text class="axis target-t" x="${Math.min(x(target), w - pad.r) - 4}" y="${pad.t + 12}" text-anchor="end">Target</text>
    <path class="proj" d="${path(proj)}"/>
    <path class="act" d="${path(hist)}"/>
    <circle class="now" cx="${x(nowM)}" cy="${y(st.totalDebt)}" r="5"/>`;
}

// ---------- Tracker ----------
export function tracker(st) {
  const d = st.data;
  const orig = sumBy(d.debts.filter((x) => x.status !== 'on_hold'), (x) => x.original_amount || x.balance);
  const destroyed = orig - st.totalDebt;
  const route = missionRoute(st);
  const marks = P.badges({ debts: d.debts, payments: d.payments, txs: d.txs, goals: d.goals, today: st.today });
  return `
  <section class="band mission">
    <div class="mission-top">
      <div><p class="eyebrow">Mission: debt-free by ${longDate(st.settings.target_date)}</p>
        <p class="big">${pct(destroyed, orig)}%<small> destroyed</small></p>
        <p class="sub">${peso(destroyed)} down · ${peso(st.totalDebt)} to go ${targetChip(st)}</p></div>
      <div class="mission-ring">${ring(pct(destroyed, orig), `${d.debts.filter((x) => x.status === 'paid').length}/${d.debts.filter((x) => x.status !== 'on_hold').length}`, 'targets down', 132)}</div>
    </div>
  </section>
  <div class="grid">
    <section class="card span-2"><header class="card-head"><h2>Mission route</h2><span class="muted">${esc(P.STRATEGIES[st.plan.chosen.strategy].name)}</span></header>
      ${route}</section>
    <section class="card span-2"><header class="card-head"><h2>Targets</h2><span class="muted">each payment is a hit</span></header>
      ${targets(st)}</section>
    <section class="card span-2"><header class="card-head"><h2>Spending calendar</h2><span class="muted">last 12 weeks vs ${peso(st.daily)}/day</span></header>
      ${heatmap(st)}</section>
    <section class="card span-2"><header class="card-head"><h2>Badges</h2><span class="muted">${marks.filter((b) => b.got).length} of ${marks.length}</span></header>
      <ul class="badges">${marks.map((b) => `<li class="${b.got ? 'got' : ''}"><span class="medal" aria-hidden="true">${b.got ? icon('check', 20) : ''}</span>
        <b>${esc(b.name)}</b><small>${esc(b.note)}</small></li>`).join('')}</ul></section>
    <section class="card span-2"><header class="card-head"><h2>Monthly history</h2><span class="muted">saved every night</span></header>
      ${history(st)}</section>
  </div>`;
}

function missionRoute(st) {
  const ch = st.plan.chosen;
  if (!st.active.length) return emptyState('No active targets', 'Add a debt to draw your route.', '<button class="btn primary" data-action="add-debt">Add a debt</button>');
  const now = monthStart(st.today);
  const stops = [{ d: st.today, title: 'You are here', note: `${peso(st.totalDebt)} active debt`, cls: 'here' }];
  const byMonth = {};
  for (const [id, m] of Object.entries(ch.payoff)) (byMonth[m] ||= []).push(st.data.debts.find((x) => x.id === id));
  for (const m of Object.keys(byMonth).map(Number).sort((a, b) => a - b)) {
    const ds = byMonth[m].filter(Boolean);
    stops.push({ d: new Date(now.getFullYear(), now.getMonth() + m, 1), title: ds.map((x) => x.title).join(', ') + ' cleared',
      note: ds.map((x) => payeeName(st, x.payee_id)).filter(Boolean).join(', '), cls: 'stop' });
  }
  if (st.freeDate) stops[stops.length - 1] = { ...stops[stops.length - 1], cls: 'free', title: 'Debt-free · ' + stops[stops.length - 1].title };
  stops.push({ d: st.target, title: 'Target date', note: st.freeDate ? (st.monthsVsTarget >= 0 ? `${st.monthsVsTarget} months to spare` : `${-st.monthsVsTarget} months short`) : 'Plan does not reach it yet', cls: st.monthsVsTarget >= 0 ? 'flag' : 'flag late' });
  stops.sort((a, b) => a.d - b.d);
  return `<ol class="route">${stops.map((s) => `<li class="${s.cls}"><span class="node" aria-hidden="true"></span>
    <span class="when">${s.cls === 'here' ? 'Today' : monthYear(s.d)}</span><b>${esc(s.title)}</b>${s.note ? `<small>${esc(s.note)}</small>` : ''}</li>`).join('')}</ol>`;
}

function targets(st) {
  const ds = [...st.active].sort(P.byPriority);
  if (!ds.length) return '<p class="muted">No active targets.</p>';
  return `<ul class="targets">${ds.map((d) => {
    const orig = Number(d.original_amount) || Number(d.balance);
    const hp = pct(Number(d.balance), orig);
    const hits = st.data.payments.filter((p) => p.debt_id === d.id).length;
    const m = st.plan.chosen.payoff[d.id];
    return `<li><div class="t-head"><b>${esc(d.title)}</b><span class="muted">${esc(payeeName(st, d.payee_id))}</span>${priChip(d.priority)}</div>
      <div class="hp" role="img" aria-label="${hp}% left"><span style="width:${hp}%"></span></div>
      <div class="t-foot"><span>${money(d.balance)} left · ${hits} hit${hits === 1 ? '' : 's'}</span>
      <span>${m ? `down by ${monthYear(new Date(st.today.getFullYear(), st.today.getMonth() + m, 1))}` : ''}</span></div></li>`;
  }).join('')}</ul>`;
}

function heatmap(st) {
  const end = st.today;
  const start = P.addDays(end, -(7 * 12 - 1) - ((end.getDay() + 6) % 7 === 6 ? 0 : 0));
  const first = P.addDays(start, -((start.getDay() + 6) % 7)); // Monday
  const spent = {};
  const logged = new Set(st.data.txs.map((t) => t.occurred_on));
  for (const t of st.data.txs.filter((t) => t.kind === 'expense')) spent[t.occurred_on] = (spent[t.occurred_on] || 0) + Number(t.amount);
  const cells = [];
  for (let d = first; d <= end; d = P.addDays(d, 1)) {
    const k = P.ymd(d), v = spent[k] || 0;
    let cls = 'none';
    if (logged.has(k)) cls = v <= st.daily * 0.7 ? 'l1' : v <= st.daily ? 'l2' : v <= st.daily * 1.5 ? 'l3' : 'l4';
    cells.push(`<span class="cell ${cls}" title="${shortDate(d)}: ${logged.has(k) ? peso(v) : 'no log'}"></span>`);
  }
  return `<div class="heat-wrap"><div class="heat-days" aria-hidden="true"><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span><span>Sun</span></div>
    <div class="heat" role="img" aria-label="Daily spending for the last 12 weeks">${cells.join('')}</div></div>
    <div class="heat-key"><span><i class="cell none"></i>No log</span><span><i class="cell l1"></i>Well under</span><span><i class="cell l2"></i>Within</span>
    <span><i class="cell l3"></i>Over</span><span><i class="cell l4"></i>Way over</span></div>`;
}

function history(st) {
  const rows = [...st.data.snapshots].reverse();
  if (!rows.length) return '<p class="muted">The first month is saved tonight at 11:50 PM. Each month keeps its own numbers, even if you edit old entries later.</p>';
  return `<div class="scroll"><table class="table stack"><thead><tr><th>Month</th><th>Debt left</th><th>Paid</th><th>Spending</th><th>Bills</th><th>Family in/out</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${monthYear(r.month)}</td><td>${money(r.total_debt)}</td><td>${money(r.debt_paid)}</td><td>${money(r.spending)}</td>
    <td>${money(r.bills_paid)}</td><td>${money(r.family_in)} / ${money(r.family_out)}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---------- Cutoff suggestions ----------
export function suggestionsCard(st, compact = false) {
  const sg = st.suggestions;
  const next = st.nextPayday;
  const list = compact ? sg.list.filter((x) => x.covers).slice(0, 3) : sg.list;
  if (!sg.gap && !list.length && !next.shortfall && !st.picture.shortfall) return '';
  const head = sg.gap
    ? `<h2>Short by ${peso(sg.gap)} this cutoff</h2><span class="muted">${sg.covered >= sg.gap ? 'these cover it' : `these cover ${peso(sg.covered)}`}</span>`
    : '<h2>Suggestions for this cutoff</h2><span class="muted">money is enough</span>';
  return `<section class="card span-2 suggest-card ${sg.gap ? 'is-short' : ''}"><header class="card-head">${head}</header>
    ${list.length ? `<ol class="sugg">${list.map((x) => `<li class="t-${x.tone}">
      <div class="grow"><b>${esc(x.title)}</b><p>${esc(x.body)}</p>
        <small>${x.saves ? `Frees ${money(x.saves)}` : ''}${x.saves && x.cost ? ' · ' : ''}${x.cost ? `<span class="bad-t">costs ${money(x.cost)}</span>` : x.saves ? ' · no cost' : ''}</small></div>
      ${x.action ? `<button class="btn sm" data-action="${esc(x.action)}" data-id="${esc(x.ref)}">${x.action === 'renew-debt' ? 'Renew' : 'Move to next payday'}</button>` : ''}</li>`).join('')}</ol>` : ''}
    ${next.shortfall ? `<p class="warn-box">Next cutoff (${shortDate(st.period.next)}) looks short by <b>${peso(next.shortfall)}</b>. ${st.period.daysLeft > 1
      ? `Setting aside ${peso(Math.ceil(next.shortfall / st.period.daysLeft))} a day until then covers it.` : 'Use the suggestions on the Plan screen once it starts.'}</p>` : ''}
    ${!sg.gap && st.picture.shortfall ? `<p class="warn-box">Across a full month, income is short by <b>${peso(st.picture.shortfall)}</b>. Some cutoffs will need these suggestions.</p>` : ''}
    ${compact && sg.list.length > list.length ? '<button class="link" data-nav="plan">See all suggestions</button>' : ''}</section>`;
}

// ---------- Plan ----------
export function planView(st) {
  const d = st.data;
  const pd = d.paydays.find((x) => x.pay_date === P.ymd(st.period.start));
  const pp = st.payday;
  const lines = cutoffLines(st);
  const ch = st.plan.chosen;
  const results = st.plan.results.filter((r) => r.strategy !== 'custom' || d.debts.some((x) => x.pinned || x.rank));
  const maxM = Math.max(1, ...results.map((r) => r.months || 0));
  return `
  <section class="band plan-head">
    <div><p class="eyebrow">Payday ${longDate(st.period.start)} → next ${longDate(st.period.next)}</p>
      <p class="big">${peso(pp.pay)}<small> take-home to assign</small></p>
      <p class="sub">${pp.shortfall ? `Short by ${peso(pp.shortfall)}. See what can wait below.` : 'Every peso has a job. ₱0 left unassigned.'}</p></div>
    <div class="plan-cta">${pd ? `<p class="sub">Received ${money(pd.received)} on ${shortDate(pd.pay_date)}</p>`
      : `<button class="btn on-dark" data-action="receive-pay">Record salary received</button>`}</div>
  </section>
  <div class="grid">
    ${suggestionsCard(st)}
    ${pp.salary.loans.length || pp.salary.mode === 'gross' ? `<section class="card span-2"><header class="card-head"><h2>Your pay this payday</h2><button class="link" data-action="edit-pay">Edit</button></header>
      ${deductList(pp.salary)}${pp.salary.loans.length ? '<p class="hint" style="margin-top:8px">Loans taken from salary are paid by payroll. They are recorded on their own every payday.</p>' : ''}</section>` : ''}
    <section class="card span-2"><header class="card-head"><h2>Where this payday goes</h2><span class="muted">sorted by priority, then due date</span></header>
      <ul class="alloc">${lines.map((l) => {
        const done = (l.kind === 'bill' || l.kind === 'debt' || l.kind === 'extra') && l.paid >= l.amount - 0.5;
        const btn = l.kind === 'bill' ? `<button class="btn sm ${done ? '' : 'primary'}" data-action="pay-bill" data-id="${esc(l.ref)}" data-amount="${l.amount}">${done ? 'Paid' : 'Pay'}</button>`
          : (l.kind === 'debt' || l.kind === 'extra') ? `<button class="btn sm ${done ? '' : 'primary'}" data-action="pay-debt" data-id="${esc(l.ref)}" data-amount="${l.amount}">${done ? 'Paid' : 'Pay'}</button>`
          : l.kind === 'daily' ? '<button class="btn sm" data-action="add-tx">Log</button>' : '';
        return `<li class="${done ? 'done' : ''} k-${l.kind}">
          <span class="a-main"><span class="kind">${{ bill: 'Bill', debt: 'Debt', daily: 'Daily', family: 'Family', buffer: 'Save', extra: 'Extra' }[l.kind]}${l.due ? ` · due ${shortDate(l.due)}` : ''}</span>
            <span class="a-title"><b>${esc(l.label)}</b>${l.priority ? priChip(l.priority) : ''}</span></span>
          <span class="nums"><b>${money(l.amount)}</b>${l.paid ? `<small>${money(l.paid)} ${l.kind === 'daily' || l.kind === 'family' ? 'used' : 'paid'}</small>` : ''}</span>
          <span class="a-btn">${btn}</span></li>`;
      }).join('')}</ul>
      ${pp.shortfall && pp.canWait.length ? `<div class="warn-box"><b>Money is short by ${peso(pp.shortfall)}.</b> Lowest priority first, these can wait:
        <ul>${pp.canWait.map((l) => `<li>${esc(l.label)} · ${money(l.amount)} · late cost ${money(lateFee(st, l))}</li>`).join('')}</ul></div>` : ''}
    </section>
    <section class="card span-2"><header class="card-head"><h2>Best way to pay everything</h2>
      <span class="muted">${st.settings.strategy === 'auto' ? 'picked automatically' : 'your choice'}</span></header>
      ${!st.active.length ? '<p class="muted">Add your debts to compare plans.</p>' : `
      <ul class="compare">${results.map((r) => `<li class="${r.strategy === ch.strategy ? 'chosen' : ''}">
        <span class="lbl">${esc(P.STRATEGIES[r.strategy].name)}${r.strategy === st.plan.best.strategy ? ' <span class="chip-status good">best</span>' : ''}</span>
        ${bar(r.months || maxM, maxM)}<span class="nums"><b>${r.months ? `${r.months} mo` : 'never'}</b><small>${peso(r.interest)} interest</small></span></li>`).join('')}</ul>
      <p class="why">${whyText(st)}</p>
      ${st.plan.pinCost ? `<p class="why">Pinning costs <b>${st.plan.pinCost.months} month${st.plan.pinCost.months === 1 ? '' : 's'}</b> and <b>${peso(st.plan.pinCost.interest)}</b> more interest. You can keep it if it matters to you.</p>` : ''}
      ${st.plan.unknownRates.length ? `<p class="why">Interest unknown for ${st.plan.unknownRates.map((x) => `<b>${esc(x.title)}</b>`).join(', ')}. Add how much you received and the term to get the real rate.</p>` : ''}
      <div class="row-actions"><label class="field inline"><span class="lbl">Order</span>
        <select id="strategy-select" data-action="set-strategy">${[['auto', 'Best (automatic)'], ...Object.entries(P.STRATEGIES).map(([k, v]) => [k, v.name])]
          .map(([k, v]) => `<option value="${k}" ${st.settings.strategy === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label></div>`}
    </section>
    <section class="card span-2"><header class="card-head"><h2>Month by month</h2><span class="muted">${peso(st.picture.debtBudget)}/month for debts</span></header>
      ${schedule(st)}</section>
    <section class="card span-2"><header class="card-head"><h2>Monthly picture</h2><button class="link" data-action="edit-pay">Edit</button></header>
      ${picture(st)}</section>
  </div>`;
}

function lateFee(st, l) {
  const x = l.kind === 'bill' ? st.data.bills.find((b) => b.id === l.ref) : st.data.debts.find((b) => b.id === l.ref);
  return Number(x?.late_fee || 0);
}

function whyText(st) {
  const ch = st.plan.chosen;
  const first = st.data.debts.find((x) => x.id === ch.order[0]);
  if (!first) return '';
  const r = P.rateInfo(first);
  const reasons = {
    avalanche: `Extra money goes to <b>${esc(first.title)}</b> first because it has the highest real interest (${(r.rate * 100).toFixed(1)}% a month). That keeps the total interest lowest.`,
    snowball: `Extra money goes to <b>${esc(first.title)}</b> first because it is the smallest. Each debt you clear frees its payment for the next.`,
    cashflow: `Extra money goes to <b>${esc(first.title)}</b> first because it can be cleared fastest, which frees up its monthly payment sooner.`,
    custom: `Extra money follows your own priority order, starting with <b>${esc(first.title)}</b>.`,
  };
  const saved = st.plan.minimumOnly.interest - ch.interest;
  const fast = (st.plan.minimumOnly.months || 0) - (ch.months || 0);
  const vs = saved >= 1 || fast > 0 ? ` Compared with paying only the minimums, you ${saved >= 1 ? `save <b>${peso(saved)}</b> in interest` : ''}${saved >= 1 && fast > 0 ? ' and ' : ''}${fast > 0 ? `finish <b>${fast} month${fast === 1 ? '' : 's'} sooner</b>` : ''}.` : '';
  return reasons[ch.strategy] + vs;
}

function schedule(st) {
  const sch = st.plan.chosen.schedule.slice(0, 18);
  if (!sch.length) return '<p class="muted">Nothing to schedule.</p>';
  const name = (id) => esc(st.data.debts.find((x) => x.id === id)?.title || '');
  const start = monthStart(st.today);
  return `<ol class="months">${sch.map((m) => `<li><b class="m">${monthYear(new Date(start.getFullYear(), start.getMonth() + m.month - 1, 1))}</b>
    <ul>${Object.entries(m.pays).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]).map(([id, v]) =>
      `<li><span class="grow">${name(id)}${m.extra[id] ? ' <span class="tag">+extra</span>' : ''}</span><b>${money(Math.round(v))}</b></li>`).join('')}</ul>
    ${m.cleared.length ? `<p class="cleared">${icon('check', 16)} ${m.cleared.map(name).join(', ')} done</p>` : ''}</li>`).join('')}</ol>`;
}

function picture(st) {
  const p = st.picture;
  const rows = [['Salary (per month)', p.income, ''], ['Bills', -p.billTotal, ''], ['Debt minimums', -p.minimums, ''],
    [`Daily spending (${p.daily.source === 'actual' ? 'your real average' : 'estimate'} ${peso(p.daily.value)}/day)`, -p.living, ''],
    ['Family limit', -p.family, ''], ['Emergency buffer', -p.buffer, ''], ['Extra for debts', -p.extra, 'hl']];
  return `<ul class="ledger">${rows.filter((r) => r[1] !== 0 || r[2]).map(([l, v, c]) => `<li class="${c}"><span>${esc(l)}</span><b>${peso(v)}</b></li>`).join('')}
    <li class="total"><span>Left unassigned</span><b>${peso(Math.min(0, p.left))}</b></li></ul>
    ${p.shortfall ? `<div class="warn-box"><b>Your income does not cover everything.</b> You are short ${peso(p.shortfall)} a month. Look at the low-priority items on the Debts and Bills screens, or put an old debt on hold.</div>` : ''}`;
}

// ---------- Debts ----------
export function debtsView(st) {
  const d = st.data;
  const groups = { active: st.active, on_hold: st.onHold, paid: d.debts.filter((x) => x.status === 'paid') };
  const row = (x) => {
    const r = P.rateInfo(x);
    const rateTxt = { given: `${(r.rate * 100).toFixed(2)}%/mo`, computed: `~${(r.rate * 100).toFixed(1)}%/mo real`, assumed: '~3%/mo (assumed)', unknown: 'interest unknown', none: 'no interest' }[r.source];
    const ml = P.monthsLeft(x);
    const m = st.plan.chosen.payoff[x.id];
    const salEnd = P.isSalary(x) && x.status === 'active' ? P.salaryLoanEnds([x], st.settings, st.today)[0] : null;
    return `<li class="debt ${x.pinned ? 'pinned' : ''}" data-debt-search-row data-debt-name="${esc(x.title+' '+(payeeName(st,x.payee_id)||''))}" data-debt-status="${esc(x.status)}" data-debt-balance="${Number(x.balance)||0}">
      <div class="d-main"><div class="d-title"><b>${esc(x.title)}</b>${x.pinned ? `<span class="tag">${icon('pin', 14)} first</span>` : ''}${priChip(x.priority)}</div>
        <small class="muted">${esc(payeeName(st, x.payee_id) || 'No payee')} · ${P.isSalary(x) ? 'Taken from salary' : { installment: 'Installment', revolving: 'Credit card', personal: 'Personal' }[x.kind]} · ${esc(rateTxt)}${x.due_day && !P.isSalary(x) ? ` · due ${x.due_day}${['st', 'nd', 'rd'][((x.due_day + 90) % 100 - 10) % 10 - 1] || 'th'}` : ''}</small>
        ${P.hasSchedule(x) ? `<small class="muted">${esc(P.scheduleLabel(x))} · ${money(x.payment_schedule.amount||0)} per payment${P.nextDebtPayment(x,st.settings,st.today,st.data.payments)?' · next '+shortDate(P.nextDebtPayment(x,st.settings,st.today,st.data.payments).due):''}</small>` : ''}
        ${salEnd ? `<small class="muted">${money(x.per_cutoff)} each payday · ${salEnd.left} left · last ${salEnd.last ? shortDate(salEnd.last) + ', ' + salEnd.last.getFullYear() : '—'}</small>` : ''}
        ${x.deferred_until && P.parseYmd(x.deferred_until) > st.today ? `<small class="muted">Payment moved to ${shortDate(x.deferred_until)}</small>` : ''}
        ${x.status === 'on_hold' ? `<small class="muted">On hold${x.hold_reason ? `: ${esc(x.hold_reason)}` : ''}${x.review_on ? ` · look again ${shortDate(x.review_on)}` : x.review_rule === 'after_active' ? ' · after the active debts' : ''}</small>` : ''}
        ${bar((Number(x.original_amount) || Number(x.balance)) - Number(x.balance), Number(x.original_amount) || Number(x.balance))}</div>
      <div class="d-nums"><b>${money(x.balance)}</b><small>${x.status === 'paid' ? `paid ${shortDate(x.paid_at)}` : P.hasSchedule(x) ? esc(P.scheduleLabel(x)) : Number(x.monthly_payment) ? `${money(x.monthly_payment)}/mo${ml && x.kind === 'installment' && !P.isSalary(x) ? ` × ${ml}` : ''}` : ''}</small>
        ${m && x.status === 'active' ? `<small>done ${monthYear(new Date(st.today.getFullYear(), st.today.getMonth() + m, 1))}</small>` : ''}</div>
      <div class="d-act">${x.status === 'active' ? `<button class="btn sm ${P.isSalary(x) ? '' : 'primary'}" data-action="pay-debt" data-id="${esc(x.id)}">${P.isSalary(x) ? 'Pay extra' : 'Pay'}</button>` : ''}
        ${x.status === 'active' ? `<button class="icon-btn" data-action="rank-up" data-id="${esc(x.id)}" aria-label="Move up">${icon('up', 18)}</button>
          <button class="icon-btn" data-action="rank-down" data-id="${esc(x.id)}" aria-label="Move down">${icon('down', 18)}</button>
          <button class="icon-btn ${x.pinned ? 'on' : ''}" data-action="pin-debt" data-id="${esc(x.id)}" aria-label="${x.pinned ? 'Unpin' : 'Pay this first'}" title="${x.pinned ? 'Unpin' : 'Pay this first'}">${icon('pin', 18)}</button>
          <button class="icon-btn" data-action="hold-debt" data-id="${esc(x.id)}" aria-label="Put on hold" title="Put on hold">${icon('pause', 18)}</button>` : ''}
        ${x.status === 'on_hold' ? `<button class="btn sm" data-action="resume-debt" data-id="${esc(x.id)}">${icon('play', 16)} Resume</button>` : ''}
        ${!P.isSalary(x)&&x.status!=='paid'?`<button class="btn sm" data-action="debt-schedule" data-id="${esc(x.id)}">Schedule</button>`:''}
        <button class="icon-btn" data-action="edit-debt" data-id="${esc(x.id)}" aria-label="Edit">${icon('edit', 18)}</button>
        <button class="icon-btn" data-action="debt-history" data-id="${esc(x.id)}" aria-label="Payment history" title="Payment history">${icon('history', 18)}</button></div>
    </li>`;
  };
  return `
  <header class="page-head"><div><h1>Debts</h1><p class="muted">${peso(st.totalDebt)} active${st.holdDebt ? ` · ${peso(st.holdDebt)} on hold` : ''} · ${esc(freeLine(st))}</p></div>
    <button class="btn primary" data-action="add-debt">${icon('plus', 18)} Add debt</button></header>
  <section class="card"><div class="two"><label class="field"><span class="lbl">Search debts</span><input type="search" id="debt-search" placeholder="Debt name or lender" autocomplete="off"></label><label class="field"><span class="lbl">Status</span><select id="debt-status"><option value="all">All</option><option value="active">Active</option><option value="on_hold">On hold</option><option value="paid">Paid</option></select></label></div><p class="muted" id="debt-search-count" role="status"></p></section>
  ${!d.debts.length ? emptyState('No debts yet', 'Add each one with who you owe: Atome, SPayLater, a credit card, a person.', '<button class="btn primary" data-action="add-debt">Add your first debt</button>') : ''}
  ${groups.active.length ? `<section class="card"><header class="card-head"><h2>Active</h2><span class="muted">by priority · use the arrows to reorder</span></header>
    <ul class="debts">${[...groups.active].sort(P.byPriority).map(row).join('')}</ul></section>` : ''}
  ${groups.on_hold.length ? `<section class="card"><header class="card-head"><h2>On hold</h2><span class="muted">not in the plan, not forgotten</span></header>
    <ul class="debts">${groups.on_hold.map(row).join('')}</ul></section>` : ''}
  ${groups.paid.length ? `<section class="card"><header class="card-head"><h2>Paid off</h2><span class="muted">${groups.paid.length} down</span></header>
    <ul class="debts">${groups.paid.map(row).join('')}</ul></section>` : ''}`;
}

// ---------- Bills ----------
export function billsView(st) {
  const d = st.data;
  const bills = [...d.bills].sort((a, b) => (b.active - a.active) || P.byPriority(a, b) || a.due_day - b.due_day);
  const total = sumBy(d.bills.filter((b) => b.active), (b) => P.billAmount(b, d.txs));
  return `
  <header class="page-head"><div><h1>Bills</h1><p class="muted">${peso(total)} a month</p></div>
    <button class="btn primary" data-action="add-bill">${icon('plus', 18)} Add bill</button></header>
  ${!bills.length ? emptyState('No bills yet', 'Add electricity, water, internet, rent, load and the rest.', '<button class="btn primary" data-action="add-bill">Add your first bill</button>') : `
  <section class="card"><ul class="debts">${bills.map((b) => {
    const due = P.nextDue(b.due_day, st.today);
    const last = d.txs.find((t) => t.bill_id === b.id);
    return `<li class="debt ${b.active ? '' : 'inactive'}"><div class="d-main"><div class="d-title"><b>${esc(b.title)}</b>${priChip(b.priority)}${b.active ? '' : '<span class="tag">stopped</span>'}</div>
      <small class="muted">${esc(payeeName(st, b.payee_id) || b.category)} · due ${shortDate(due)}${b.variable ? ' · changes monthly' : ''}${last ? ` · last paid ${shortDate(last.occurred_on)}` : ''}</small></div>
      <div class="d-nums"><b>${money(P.billAmount(b, d.txs))}</b><small>${b.variable ? 'avg of last 3' : 'monthly'}</small></div>
      <div class="d-act">${b.active ? `<button class="btn sm primary" data-action="pay-bill" data-id="${esc(b.id)}">Pay</button>` : ''}
        <button class="icon-btn" data-action="edit-bill" data-id="${esc(b.id)}" aria-label="Edit">${icon('edit', 18)}</button></div></li>`;
  }).join('')}</ul></section>`}`;
}

// ---------- Spending ----------
export function spendingView(st, f) {
  const d = st.data;
  const months = [...new Set(d.txs.map((t) => t.occurred_on.slice(0, 7)))].sort().reverse();
  const cur = P.ymd(st.today).slice(0, 7);
  if (!months.includes(cur)) months.unshift(cur);
  const m = f.month || cur;
  const q = (f.q || '').toLowerCase();
  const list = d.txs.filter((t) => t.occurred_on.startsWith(m) && (f.kind === 'all' || !f.kind || t.kind === f.kind)
    && (!q || `${t.note || ''} ${catName(t.category)} ${KIND_LABEL[t.kind]}`.toLowerCase().includes(q)));
  const days = {};
  for (const t of list) (days[t.occurred_on] ||= []).push(t);
  const wallet = (id) => d.wallets.find((w) => w.id === id)?.name || '';
  const spent = sumBy(list.filter((t) => t.kind === 'expense'), (t) => t.amount);
  return `
  <header class="page-head"><div><h1>Spending</h1><p class="muted">${peso(spent)} spent in ${monthYear(m + '-01')}</p></div>
    <div class="row-actions"><button class="btn" data-action="quick-cash">${icon('cash', 18)} Quick cash</button>
    <button class="btn primary" data-action="add-tx">${icon('plus', 18)} Add</button></div></header>
  ${m === cur ? smallCard(st) : ''}
  <section class="card filters">
    <label class="field inline"><span class="lbl">Month</span><select id="f-month" data-filter="month">${months.map((x) =>
      `<option value="${x}" ${x === m ? 'selected' : ''}>${monthYear(x + '-01')}</option>`).join('')}</select></label>
    <label class="field inline grow"><span class="lbl">Search</span><input id="f-q" type="search" data-filter="q" value="${esc(f.q || '')}" placeholder="Note or category"></label>
    <div class="chips" role="radiogroup" aria-label="Type">${[['all', 'All'], ['expense', 'Expenses'], ['bill', 'Bills'], ['family_out', 'To family'], ['family_in', 'From family'], ['income', 'Income']]
      .map(([v, l]) => `<label class="chip"><input type="radio" name="kindf" data-filter="kind" value="${v}" ${(f.kind || 'all') === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
  </section>
  ${!list.length ? emptyState('Nothing here', 'Log every peso you spend. The app learns your real daily average from it.', '<button class="btn primary" data-action="add-tx">Log an expense</button>') :
    Object.entries(days).map(([day, ts]) => {
      const dayExp = sumBy(ts.filter((t) => t.kind === 'expense'), (t) => t.amount);
      return `<section class="card day"><header class="card-head"><h2>${longDate(day)}</h2>
        <span class="${dayExp > st.daily ? 'bad-t' : 'muted'}">${peso(dayExp)} spent${dayExp > st.daily ? ` · ${peso(dayExp - st.daily)} over` : ''}</span></header>
        <ul class="tx">${ts.map((t) => `<li><span class="cat c-${esc(t.kind)}">${esc(t.kind === 'expense' ? catName(t.category) : KIND_LABEL[t.kind])}</span>
          <span class="grow">${esc(t.note || (t.kind === 'bill' ? d.bills.find((b) => b.id === t.bill_id)?.title || 'Bill' : ''))}<small class="muted">${esc(wallet(t.wallet_id))}</small></span>
          <b class="${['income', 'family_in'].includes(t.kind) ? 'in' : ''}">${['income', 'family_in'].includes(t.kind) ? '+' : '−'}${money(t.amount)}</b>
          <button class="icon-btn" data-action="edit-tx" data-id="${esc(t.id)}" aria-label="Edit">${icon('edit', 18)}</button></li>`).join('')}</ul></section>`;
    }).join('')}`;
}

// ---------- Settings ----------
export function settingsView(st, email) {
  const s = st.settings, d = st.data;
  const em = d.goals.find((g) => g.kind === 'emergency');
  const perm = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
  return `
  <header class="page-head"><div><h1>Settings</h1><p class="muted">${esc(email || '')}</p></div>
    <button class="btn" data-action="sign-out">${icon('out', 18)} Sign out</button></header>
  <div class="grid">
    <section class="card"><header class="card-head"><h2>Pay</h2><button class="link" data-action="edit-pay">Edit</button></header>
      <ul class="ledger">${Number(s.gross_pay) > 0 ? `<li><span>Gross each payday</span><b>${money(s.gross_pay)}</b></li>
      <li><span>Tax + government</span><b>${money(s.deduct_first)} / ${money(s.deduct_second)}</b></li>
      <li><span>Take-home next payday</span><b>${money(P.salaryFor(s, d.debts, st.period.next).takeHome)}</b></li>` : `<li><span>Take-home each payday</span><b>${money(s.pay_amount)}</b></li>`}
      <li><span>Paydays</span><b>${(s.pay_days || []).map((x) => (x >= 31 ? 'end of month' : x)).join(' and ')}</b></li>
      <li><span>On a weekend</span><b>${{ before: 'Friday before', after: 'Monday after', none: 'same day' }[s.weekend_rule]}</b></li></ul></section>
    <section class="card"><header class="card-head"><h2>Budget and goals</h2><button class="link" data-action="edit-pay">Edit</button></header>
      <ul class="ledger"><li><span>Daily spending</span><b>${money(s.daily_budget)}${st.picture.daily.source === 'actual' ? ` (real: ${money(st.picture.daily.value)})` : ''}</b></li>
      <li><span>Family limit / month</span><b>${money(s.family_limit)}</b></li>
      <li><span>Emergency buffer</span><b>${money(em?.current_amount || 0)} of ${money(em?.target_amount || s.buffer_goal)}</b></li>
      <li><span>Debt-free target</span><b>${longDate(s.target_date)}</b></li></ul>
      ${em ? `<button class="btn sm" data-action="edit-goal" data-id="${esc(em.id)}">Update buffer saved</button>` : ''}</section>
    <section class="card"><header class="card-head"><h2>Notifications</h2></header>
      <ul class="ledger"><li><span>Remind me</span><b>${s.notify_days_before} day${s.notify_days_before == 1 ? '' : 's'} before due</b></li>
      <li><span>On this device</span><b>${{ granted: 'On', denied: 'Blocked', default: 'Off', unsupported: 'Not supported' }[perm]}</b></li></ul>
      ${perm === 'default' ? '<button class="btn sm primary" data-action="enable-notify">Turn on device notifications</button>' : ''}</section>
    <section class="card"><header class="card-head"><h2>Banks and e-wallets</h2><button class="link" data-action="add-wallet">Add</button></header>
      <ul class="list">${d.wallets.map((w) => `<li class="${w.archived ? 'muted' : ''}">${icon('wallet', 18)}<span class="grow">${esc(w.name)}${w.archived ? ' (hidden)' : ''}</span><b>${money(w.balance)}</b>
        <button class="icon-btn" data-action="edit-wallet" data-id="${esc(w.id)}" aria-label="Edit ${esc(w.name)}">${icon('edit', 18)}</button></li>`).join('')}</ul></section>
    <section class="card"><header class="card-head"><h2>Who you pay</h2><span class="muted">${d.payees.length}</span></header>
      ${d.payees.length ? `<ul class="list">${d.payees.map((p) => `<li><span class="grow">${esc(p.name)}</span><span class="muted">${esc({ bnpl: 'Pay later', credit_card: 'Credit card', lender: 'Lender', person: 'Person', provider: 'Bill provider', other: 'Other' }[p.kind])}</span>
        <button class="icon-btn" data-action="edit-payee" data-id="${esc(p.id)}" aria-label="Edit ${esc(p.name)}">${icon('edit', 18)}</button></li>`).join('')}</ul>` : '<p class="muted">Added when you create debts and bills.</p>'}</section>
    <section class="card"><header class="card-head"><h2>App</h2><span class="muted">v${esc(APP_VERSION)}</span></header>
      ${st.update ? `<p>Version <b>${esc(st.update.version)}</b> is out.</p><button class="btn sm primary" data-action="install-update">Update now</button>`
        : platform() === 'web' ? '<p class="muted">The web version updates by itself when you reload.</p>'
        : '<button class="btn sm" data-action="check-update">Check for updates</button>'}
      <button class="btn sm ghost" data-action="whats-new">What's new</button></section>
    <section class="card"><header class="card-head"><h2>Change history</h2><button class="link" data-action="load-audit">Show</button></header>
      <div id="audit"><p class="muted">Every add, edit and delete is recorded.</p></div></section>
  </div>`;
}

// ---------- Payslips ----------
export function payslipsView(st) {
  const ps = st.data.payslips;
  const years = [...new Set(ps.map((p) => p.pay_date.slice(0, 4)))].sort().reverse();
  const avg = P.payslipAverages(ps, st.settings);
  const sum = (arr, k) => sumBy(arr, (p) => p[k]);
  const yearCard = (y) => {
    const rows = ps.filter((p) => p.pay_date.startsWith(y));
    const reg = rows.filter((p) => p.kind !== 'bonus');
    const gross = sum(rows, 'gross'), loans = sum(rows, 'loans');
    return `<section class="card span-2"><header class="card-head"><h2>${y}</h2><span class="muted">${reg.length} payslip${reg.length === 1 ? '' : 's'}${rows.length > reg.length ? ` + ${rows.length - reg.length} bonus` : ''}</span></header>
      <div class="year"><div><small>Gross</small><b>${peso(gross)}</b></div><div><small>Tax + government</small><b>${peso(sum(rows, 'tax_gov'))}</b></div>
        <div class="${loans > 0 ? 'hot' : ''}"><small>Loans taken from pay</small><b>${peso(loans)}</b><small>${gross ? `${Math.round((loans / gross) * 100)}% of gross` : ''}</small></div>
        <div><small>Late, undertime, absences</small><b>${peso(sum(rows, 'late'))}</b></div><div><small>Net you received</small><b>${peso(sum(rows, 'net'))}</b></div></div>
      <ul class="list" style="margin-top:12px">${rows.map((p) => `<li><span class="date">${shortDate(p.pay_date)}</span>
        <span class="grow">${p.kind === 'bonus' ? '<b>13th month / bonus</b> · ' : ''}gross ${money(p.gross)}${Number(p.loans) ? ` · loans ${money(p.loans)}` : ''}</span><b>${money(p.net)}</b>
        <button class="icon-btn" data-action="edit-payslip" data-id="${esc(p.id)}" aria-label="Edit payslip">${icon('edit', 18)}</button></li>`).join('')}</ul></section>`;
  };
  return `
  <header class="page-head"><div><h1>Payslips</h1><p class="muted">Numbers only. Payslip files are never uploaded.</p></div>
    <button class="btn primary" data-action="add-payslip">${icon('plus', 18)} Add payslip</button></header>
  ${!ps.length ? emptyState('No payslips yet', 'Log gross pay, tax and government, loans and net from each payslip. The app learns your real pay per cutoff and shows a yearly summary.', '<button class="btn primary" data-action="add-payslip">Add your first payslip</button>') : `
  <div class="grid">
    ${avg ? `<section class="card span-2"><header class="card-head"><h2>Your real pay per cutoff</h2><span class="muted">last ${avg.count} payslips</span></header>
      <ul class="ledger"><li><span>Gross pay</span><b>${money(avg.gross)}</b></li>
        <li><span>1st payday, before loans</span><b>${money(avg.before[0])}</b></li><li><span>2nd payday, before loans</span><b>${money(avg.before[1])}</b></li></ul>
      ${Math.abs(avg.gross - Number(st.settings.gross_pay)) > 1 || Math.abs(avg.deduct[0] - Number(st.settings.deduct_first)) > 1 || Math.abs(avg.deduct[1] - Number(st.settings.deduct_second)) > 1
        ? '<button class="btn primary sm" style="margin-top:12px" data-action="use-payslips">Use these for my pay</button>' : '<p class="muted" style="margin-top:8px">Your pay setup already matches.</p>'}</section>` : ''}
    ${years.map(yearCard).join('')}
  </div>`}`;
}

// ---------- Notifications panel ----------
export function noticesPanel(st) {
  const list = st.data.notices.slice(0, 40);
  return `<div class="panel-head"><h2>Notifications</h2>${list.some((x) => !x.read_at) ? '<button class="link" data-action="read-all">Mark all read</button>' : ''}</div>
    ${list.length ? `<ul class="notices">${list.map((x) => `<li class="${x.read_at ? '' : 'unread'} n-${esc(x.kind)}">
      <b>${esc(x.title)}</b>${x.body ? `<span>${esc(x.body)}</span>` : ''}<small class="muted">${x.due_on ? shortDate(x.due_on) : ''}</small></li>`).join('')}</ul>`
      : '<p class="muted pad">You are all caught up.</p>'}`;
}

// ---------- Auth ----------
export function authView(mode, msg) {
  const signup = mode === 'signup', reset = mode === 'reset';
  return `<main class="auth">
    <section class="auth-art band" aria-hidden="true">
      <svg viewBox="0 0 400 300" class="mountain"><path class="m3" d="M0 300 L90 150 L150 210 L230 90 L310 190 L360 140 L400 180 V300Z"/>
        <path class="m2" d="M0 300 L70 210 L140 250 L220 160 L300 240 L400 200 V300Z"/>
        <path class="trail" d="M30 290 C 90 270, 120 250, 160 240 S 230 200, 230 120 S 225 100, 230 92"/>
        <path class="flagpole" d="M230 92 V48"/><path class="flag" d="M230 48 L262 58 L230 68Z"/></svg>
      <h1>Project Impossible</h1><p>Debt-free by the end of 2027. One payday at a time.</p></section>
    <section class="auth-form"><form id="auth-form" novalidate>
      <h2>${reset ? 'Reset password' : signup ? 'Create your account' : 'Sign in'}</h2>
      ${field2('Email', '<input id="a-email" name="email" type="email" autocomplete="email" required>')}
      ${reset ? '' : field2('Password', `<input id="a-pass" name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="8" required>`)}
      ${msg ? `<p class="${msg.ok ? 'ok-msg' : 'form-error'}" role="alert">${esc(msg.text)}</p>` : ''}
      <button class="btn primary block" type="submit">${reset ? 'Send reset link' : signup ? 'Create account' : 'Sign in'}</button>
      <p class="auth-switch">${signup ? 'Have an account? <button type="button" class="link" data-auth="signin">Sign in</button>'
        : reset ? '<button type="button" class="link" data-auth="signin">Back to sign in</button>'
        : 'New here? <button type="button" class="link" data-auth="signup">Create an account</button> · <button type="button" class="link" data-auth="reset">Forgot password</button>'}</p>
    </form></section></main>`;
}
const field2 = (l, i) => `<label class="field"><span class="lbl">${l}</span>${i}</label>`;

// ---------- Updates and small cash ----------
function updateCard(st) {
  const u = st.update;
  if (!u) return '';
  return `<section class="band update-band" role="status">
    <span class="wic g-mint">${icon('gift', 20)}</span>
    <div class="grow"><b>Update available: v${esc(u.version)}</b><small>${esc(u.notes[0] || 'A new version of Project Impossible is ready.')}</small></div>
    <button class="btn sm primary" data-action="install-update">Update now</button></section>`;
}

function smallCard(st) {
  const sm = P.smallSpend(st.data.txs, st.today);
  return `<section class="card small-card">
    <header class="card-head"><h2>Small cash spending</h2><span class="muted">₱${P.SMALL} and under</span></header>
    <div class="small-grid">
      <div><small>Today</small><b>${money(sm.today.total)}</b><span class="muted">${sm.today.count} item${sm.today.count === 1 ? '' : 's'}</span></div>
      <div><small>This month</small><b>${money(sm.month.total)}</b><span class="muted">${sm.month.count} item${sm.month.count === 1 ? '' : 's'}</span></div>
    </div>
    ${sm.top.length ? `<p class="muted">Adds up most: ${sm.top.map((t) => `${esc(t.note)} ${money(t.total)}`).join(' · ')}</p>` : '<p class="muted">Jeep, tubig, candy: log them with Quick cash. Small amounts add up.</p>'}
    <div class="row-actions"><button class="btn sm primary" data-action="quick-cash">${icon('cash', 16)} Quick cash</button>
      <button class="btn sm" data-action="count-cash">Count my cash</button></div></section>`;
}
