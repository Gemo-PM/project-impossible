// Money Coach view: scenario controls stay in memory, not the database.
import { esc, money, monthYear, longDate } from './ui.js';
import * as P from './plan.js';
import { forecast } from './coach.js';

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
  const base = forecast(st.data,st.today), sim = forecast(st.data,st.today,opt);
  const short = sim.firstShort;
  const table = sim.rows.map((r,i) => '<tr><td>' + esc(monthYear(r.month)) + '</td><td>' + money(r.income) + '</td><td>' + money(r.outflow) + '</td><td>' + cash(r.low) + '</td><td>' + cash(r.end) + '</td><td>' + cash(base.rows[i].end) + '</td></tr>').join('');
  const ranks = sim.ranking.map(r => '<li><div class="coach-line"><b>' + esc(r.title) + '</b><b>' + (r.rate===null?'Unknown':(r.rate*100).toFixed(2)+'% / mo') + '</b></div><small class="muted">' + esc(r.source) + ' · ' + money(r.payment) + '/mo scheduled · ' + money(r.balance) + ' balance</small></li>').join('');
  const salary = P.salaryLoanEnds(st.data.debts,st.settings,st.today).map(r => row(r.title + ' · ' + (r.last?longDate(r.last):'Date unknown'), '+' + money(r.perCutoff) + ' / payday')).join('');
  const due = sim.events.filter(e=>['bills','debts','scenario'].includes(e.type) && e.date <= P.ymd(P.addDays(st.today,14))).slice(0,12)
    .map(e=>row(longDate(e.date) + ' · ' + e.title,money(e.amount))).join('');
  return '<section class="card coach-summary"><h2>Financial outlook</h2><div class="coach-metrics">' +
    '<div><small>Cash today</small><strong>' + cash(sim.opening) + '</strong></div><div><small>Lowest projected balance</small><strong>' + cash(sim.lowest.low) + '</strong></div>' +
    '<div><small>End of 24-month forecast</small><strong>' + cash(sim.rows.at(-1).end) + '</strong></div></div>' +
    '<p role="status" class="' + (short?'coach-negative':'coach-positive') + '">' + (short?'First shortfall: '+esc(longDate(short.lowDate))+' · up to '+money(-short.low)+' short that month':'No shortfall within the recorded assumptions.') + '</p>' +
    '<p class="muted">Daily spending estimate: ' + money(sim.daily) + ' (scenario: ' + money(sim.daily-sim.dailyCut) + '). Negative balances show unfunded commitments, not available credit. Forecast assumes all planned payments are made, even during a shortfall.</p></section>' +
    '<section class="card"><h2>24-month cash forecast</h2><p class="muted">Current partial month plus 23 months. Income is net of payroll loans. Lowest includes timing within the month.</p>' +
    '<div class="coach-table"><table><thead><tr><th>Month</th><th>Cash in</th><th>Cash out</th><th>Lowest</th><th>End (scenario)</th><th>End (baseline)</th></tr></thead><tbody>' + table + '</tbody></table></div></section>' +
    '<section class="card"><h2>Salary recovery</h2><p class="muted">Estimated last payroll deduction and increase after it, based on recorded balances.</p>' + (salary||'<p class="muted">No active salary loans.</p>') + '</section>' +
    '<section class="card"><h2>Upcoming obligations · next 14 days</h2>' + (due||'<p class="muted">No scheduled payments in this period.</p>') + '</section>' +
    '<section class="card"><h2>Debt cost ranking</h2><p class="muted">Estimated effective monthly rates, not flat add-on rates or early settlement quotes. Unknown rates appear last.</p><ul class="coach-rank">' + (ranks||'<li>No active debts.</li>') + '</ul></section>' +
    '<section class="card"><h2>Forecast assumptions & warnings</h2><ul class="coach-rank">' +
    ['Only recorded active debts and bills are included; add unrecorded obligations separately.','Current-month unrecorded past due items are assumed payable today. Earlier arrears, penalties and unrecorded one-off expenses are not inferred. Expected income is estimated; reconcile actual receipts.','Daily spending includes logged spending today; wallet cash already includes recorded payments. No extra debt payments or new interest on fixed installments are assumed.',...sim.warnings].map(w=>'<li>'+esc(w)+'</li>').join('') +
    '</ul><p class="muted">This is a planning estimate, not a guarantee or a change to your records.</p></section>';
}
