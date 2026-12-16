// Money Coach view: scenario controls stay in memory, not the database.
import { esc, money, monthYear, longDate } from './ui.js';
import * as P from './plan.js';
import { forecast, applyRecoveryPlan, cutoffForecast } from './coach.js';

const amountInput = (key, title, value, step = '1') =>
  '<label class="coach-field"><span>' + esc(title) + '</span><input type="number" min="0" step="' + step + '" data-coach="' + key + '" value="' + esc(value ?? 0) + '"></label>';
const cls = n => n < 0 ? 'coach-negative' : 'coach-positive';
const cash = n => '<span class="' + cls(n) + '">' + money(n) + '</span>';
const row = (label, value) => '<div class="coach-line"><span>' + esc(label) + '</span><b>' + value + '</b></div>';
export function coachView(st, opt = {}) {
  const options = st.data.debts.filter(d => d.status === 'active' && !P.isSalary(d) && Number(d.balance) > 0)
    .map(d => '<option value="' + esc(d.id) + '"' + (d.id===opt.debtId?' selected':'') + '>' + esc(d.title) + '</option>').join('');
  return '<div class="coach"><section class="card coach-intro"><h1>Money Coach</h1><p class="muted">Look ahead before you spend. A private, rule-based forecast using your current wallets, salary, bills and debts.</p></section>' +
    '<section class="card"><h2>Expected income</h2><p class="muted">Include annual 13th-month pay and other dated income in your forecast.</p><button class="btn sm" data-action="forecast-income">Edit expected income</button></section>' +
    '<section class="card"><h2>Cash flow options</h2><div class="coach-fields"><label class="coach-field"><span>Expense view</span><select data-coach="debtsOnly"><option value="yes"'+(opt.debtsOnly!=='no'?' selected':'')+'>Debts only</option><option value="no"'+(opt.debtsOnly==='no'?' selected':'')+'>Full budget</option></select></label><label class="coach-field"><span>Saved plan</span><select data-coach="usePlan"><option value="yes"'+(opt.usePlan!=='no'?' selected':'')+'>Include hypothetical changes</option><option value="no"'+(opt.usePlan==='no'?' selected':'')+'>Actual records only</option></select></label></div><button class="btn sm" data-action="recovery-plan">Edit saved recovery plan</button><p class="hint">Expected refunds and loan changes are forecasts, not actual transactions.</p></section>' +
    '<section class="card"><h2>Recovery simulator</h2><p class="muted">Try changes without saving them. Additional income arrives at month-end; spending cuts start today.</p><div class="coach-fields">' +
    amountInput('sideIncome','Additional income / month (₱)',opt.sideIncome) +
    amountInput('dailyCut','Reduce daily spending by (₱)',opt.dailyCut) +
    '<label class="coach-field"><span>Negotiate a lower payment</span><select data-coach="debtId"><option value="">Choose a debt</option>' + options + '</select></label>' +
    amountInput('reduction','Monthly payment reduction (₱)',opt.reduction) +
    '</div><p class="hint">Only simulate negotiated changes; confirm terms and fees with your lender. Any unpaid principal remains owed.</p></section>' +
    '<section class="card"><h2>What if I buy or borrow?</h2><p class="muted">One-time purchase or loan today; new loan repayments start next month. Enter total repayment terms from your lender.</p><div class="coach-fields">' +
    amountInput('purchase','Purchase price (₱)',opt.purchase) + amountInput('loan','Loan proceeds (₱)',opt.loan) +
    amountInput('loanPayment','New monthly payment (₱)',opt.loanPayment,'0.01') + amountInput('loanMonths','Loan term (months)',opt.loanMonths ?? 1) +
    '</div><button class="btn sm" data-action="coach-reset">Reset scenarios</button></section>' +
    '<div id="coach-results">' + coachResults(st,opt) + '</div></div>';
}
export function coachResults(st,opt = {}) {
  const debtsOnly=opt.debtsOnly!=='no';
  const plan=applyRecoveryPlan(st.data,st.today,opt.usePlan!=='no');
  const base=forecast(st.data,st.today,{debtsOnly}),sim=forecast(plan.data,st.today,{...opt,debtsOnly});
  const cutoffs=cutoffForecast(sim,st.today);
  const short = sim.firstShort;
  const table = sim.rows.map((r,i) => '<tr><td>' + esc(monthYear(r.month)) + '</td><td>' + money(r.income) + '</td><td>' + money(r.debts) + '</td><td>' + money(r.outflow-r.debts) + '</td><td>' + cash(r.low) + '</td><td>' + cash(r.end) + '</td><td>' + cash(base.rows[i].end) + '</td></tr>').join('');
  const cutoffTable=cutoffs.map(r=>'<tr><td><details><summary>'+esc(longDate(r.date))+'</summary>'+r.items.map(e=>'<div class="coach-line"><small>'+esc(longDate(e.date)+' · '+e.title)+'</small><b>'+money(e.amount)+'</b></div>').join('')+'</details></td><td>'+money(r.salary)+'</td><td>'+money(r.other)+'</td><td>'+money(r.debts)+'</td><td>'+money(r.bills+r.living+r.family+r.scenario)+'</td><td>'+cash(r.net)+'</td><td>'+cash(r.end)+'</td></tr>').join('');
  const ranks = sim.ranking.map(r => '<li><div class="coach-line"><b>' + esc(r.title) + '</b><b>' + (r.rate===null?'Unknown':(r.rate*100).toFixed(2)+'% / mo') + '</b></div><small class="muted">' + esc(r.source) + ' · ' + money(r.payment) + '/mo scheduled · ' + money(r.balance) + ' balance</small></li>').join('');
  const salary = P.salaryLoanEnds(st.data.debts,st.settings,st.today).map(r => row(r.title + ' · ' + (r.last?longDate(r.last):'Date unknown'), '+' + money(r.perCutoff) + ' / payday')).join('');
  const due = sim.events.filter(e=>['bills','debts','scenario'].includes(e.type) && e.date <= P.ymd(P.addDays(st.today,14))).slice(0,12)
    .map(e=>row(longDate(e.date) + ' · ' + e.title,money(e.amount))).join('');
  return '<section class="card coach-summary"><h2>Financial outlook</h2><div class="coach-metrics">' +
    '<div><small>Actual wallet cash</small><strong>' + cash(sim.opening) + '</strong></div><div><small>Lowest projected balance</small><strong>' + cash(sim.lowest.low) + '</strong></div>' +
    '<div><small>End of 24-month forecast</small><strong>' + cash(sim.rows.at(-1).end) + '</strong></div></div>' +
    '<p class="muted">'+(debtsOnly?'Debts only: excludes bills and living costs.':'Full budget: includes bills and living costs.')+' Expected refund (conditional): '+money(plan.refund)+'. Wallet plus expected refund: '+money(sim.opening+plan.refund)+'.</p>' + (plan.notes.length?'<ul class="coach-rank">'+plan.notes.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'')+
    '<p role="status" class="' + (short?'coach-negative':'coach-positive') + '">' + (short?'First shortfall: '+esc(longDate(short.lowDate))+' · up to '+money(-short.low)+' short that month':'No shortfall within the recorded assumptions.') + '</p>' +
    '<p class="muted">Daily spending estimate: ' + money(sim.daily) + ' (scenario: ' + money(sim.daily-sim.dailyCut) + '). Negative balances show unfunded commitments, not available credit. Forecast assumes all planned payments are made, even during a shortfall.</p></section>' +
    '<section class="card"><h2>24-month cash forecast</h2><p class="muted">Current partial month plus 23 months. Income is net of payroll loans. Lowest includes timing within the month.</p>' +
    '<div class="coach-table"><table><thead><tr><th>Month</th><th>Cash in</th><th>Debts</th><th>Other out</th><th>Lowest</th><th>End (scenario)</th><th>End (baseline)</th></tr></thead><tbody>' + table + '</tbody></table></div></section>' +
    '<section class="card"><h2>Per-cutoff cash flow</h2><p class="muted">Calendar cutoffs (1–15, 16–month end). Tap a date for individual scheduled debts and other receipts. Cash carries forward; negative amounts indicate funding gaps.</p><div class="coach-table"><table><thead><tr><th>Cutoff</th><th>Net salary</th><th>Other cash in</th><th>Debts</th><th>Other out</th><th>Net change</th><th>Running cash</th></tr></thead><tbody>'+cutoffTable+'</tbody></table></div></section>'+
    '<section class="card"><h2>Salary recovery</h2><p class="muted">Estimated last payroll deduction and increase after it, based on recorded balances.</p>' + (salary||'<p class="muted">No active salary loans.</p>') + '</section>' +
    '<section class="card"><h2>Upcoming obligations · next 14 days</h2>' + (due||'<p class="muted">No scheduled payments in this period.</p>') + '</section>' +
    '<section class="card"><h2>Debt cost ranking</h2><p class="muted">Estimated effective monthly rates, not flat add-on rates or early settlement quotes. Unknown rates appear last.</p><ul class="coach-rank">' + (ranks||'<li>No active debts.</li>') + '</ul></section>' +
    '<section class="card"><h2>Forecast assumptions & warnings</h2><ul class="coach-rank">' +
    ['Only recorded active debts and bills are included; add unrecorded obligations separately.','Current-month unrecorded past due items are assumed payable today. Earlier arrears, penalties and unrecorded one-off expenses are not inferred. Expected income is estimated; reconcile actual receipts.','Daily spending includes logged spending today; wallet cash already includes recorded payments. No extra debt payments or new interest on fixed installments are assumed.',...sim.warnings].map(w=>'<li>'+esc(w)+'</li>').join('') +
    '</ul><p class="muted">This is a planning estimate, not a guarantee or a change to your records.</p></section>';
}
