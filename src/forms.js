// Add and edit forms (modals). Each saves to Supabase and then reloads.
import { esc, money, peso, openModal, field, num, text, dateInput, select, chips, toggle, n, s, toast, icon } from './ui.js';
import { ins, upd, del, insMany } from './db.js';
import * as P from './plan.js';
import { CATS } from './views.js';

export const PAYEE_PRESETS = {
  bnpl: ['Atome', 'SPayLater', 'GGives', 'BillEase', 'Maya Credit', 'Home Credit', 'Tala', 'JuanHand'],
  provider: {
    electricity: ['Meralco', 'Electric cooperative'], water: ['Maynilad', 'Manila Water', 'Water district'],
    internet: ['PLDT', 'Globe', 'Converge', 'Smart', 'DITO'], phone: ['Globe', 'Smart', 'DITO', 'TNT', 'TM'],
    streaming: ['Netflix', 'Spotify', 'YouTube Premium', 'Disney+'], rent: ['Landlord'], insurance: [], other: [],
  },
};
const BILL_CATS = [['electricity', 'Electricity'], ['water', 'Water'], ['internet', 'Internet'], ['rent', 'Rent'],
  ['phone', 'Phone / load'], ['streaming', 'Streaming'], ['insurance', 'Insurance'], ['other', 'Other']];
const PRI_OPTS = [['critical', 'Critical'], ['high', 'High'], ['normal', 'Normal'], ['low', 'Low']];

let ctx; // { st, reload, userId }
export const setFormContext = (c) => { ctx = c; };
const today = () => P.ymd(new Date());
const walletOpts = (all = false) => [['', 'No wallet'], ...ctx.st.data.wallets.filter((w) => all || !w.archived).map((w) => [w.id, `${w.name} (${money(w.balance)})`])];
const defaultWallet = () => ctx.st.data.wallets.find((w) => !w.archived && w.kind === 'ewallet')?.id || '';

// Find or create the payee by name.
async function payeeId(name, kind) {
  if (!name) return null;
  const found = ctx.st.data.payees.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (found) return found.id;
  const row = await ins('payees', { name, kind });
  ctx.st.data.payees.push(row);
  return row.id;
}

const priorityBlock = (x, kind) => `
  <fieldset class="group"><legend>Priority</legend>
    <div class="two">${field('Late fee', num('late_fee', x.late_fee || ''), 'If you pay late')}
    <div class="toggles">${toggle('has_cutoff', kind === 'bill' ? 'Disconnection or eviction if late' : 'Something gets cut off', x.has_cutoff)}
      ${kind === 'bill' ? '' : toggle('has_collection', 'Collection calls or harassment', x.has_collection)}
      ${kind === 'bill' ? '' : toggle('affects_credit', 'Affects credit score', x.affects_credit)}</div></div>
    <p class="suggest" id="pri-suggest"></p>
    ${chips('priority', PRI_OPTS, x.priority || 'normal')}
  </fieldset>`;

function wirePriority(form, kindOf) {
  const out = form.querySelector('#pri-suggest');
  let touched = false;
  form.querySelectorAll('input[name=priority]').forEach((r) => r.addEventListener('change', () => { touched = true; }));
  const run = () => {
    const fd = new FormData(form);
    const sug = P.suggestPriority({ has_cutoff: fd.has('has_cutoff'), has_collection: fd.has('has_collection'),
      late_fee: fd.get('late_fee'), affects_credit: fd.has('affects_credit'), kind: kindOf() });
    out.innerHTML = `Suggested: <b>${sug.charAt(0).toUpperCase() + sug.slice(1)}</b>`;
    if (!touched) form.querySelector(`input[name=priority][value=${sug}]`).checked = true;
  };
  form.addEventListener('input', run); form.addEventListener('change', (e) => { if (e.target.name !== 'priority') run(); });
  run();
}

// ---------- Debt ----------
const TINTS = ['#ff5c7a', '#ff7a2e', '#2e8fff', '#12b981', '#8b7bff', '#f59e0b', '#06b6d4', '#ec4899'];
const tint = (name) => TINTS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % TINTS.length];
const PAYEE_KINDS = [['bnpl', 'Pay later / lending app'], ['credit_card', 'Credit card'], ['lender', 'Bank, salary loan or lender'], ['person', 'Person'], ['other', 'Other']];
const perMonth = () => ctx.st.settings.pay_days?.length || 2;

export function debtForm(id) {
  const x = ctx.st.data.debts.find((d) => d.id === id) || { kind: 'installment', priority: 'normal' };
  const payee = ctx.st.data.payees.find((p) => p.id === x.payee_id);
  const known = ctx.st.data.payees.filter((p) => p.kind !== 'provider').map((p) => p.name);
  const quick = [...new Set([...(payee ? [payee.name] : []), ...known, ...PAYEE_PRESETS.bnpl])].slice(0, 11);
  const ml = P.monthsLeft(x);
  const sal = !!x.salary_deducted;
  const body = `
    <fieldset class="group"><legend>Who do you owe?</legend>
      <div class="tiles" id="payee-tiles">${quick.map((q) => `<button type="button" class="tile ${payee?.name === q ? 'on' : ''}" data-payee="${esc(q)}">
        <span class="tl" style="background:${tint(q)}">${esc(q.charAt(0).toUpperCase())}</span>${esc(q)}</button>`).join('')}
        <button type="button" class="tile new" data-payee-new><span class="tl">+</span>Someone else</button></div>
      <div class="two" id="payee-new" hidden>${field('Name', text('payee', payee?.name || '', 'autocomplete="off" placeholder="BPI card, Uploan, Tita Lorna"'))}
        ${field('Type', select('payee_kind', PAYEE_KINDS, payee?.kind || 'bnpl'))}</div>
    </fieldset>
    <fieldset class="group"><legend>What kind?</legend>${chips('kind', [['installment', 'Monthly / installment'], ['revolving', 'Credit card'], ['personal', 'Personal / no interest']], x.kind)}</fieldset>
    ${field('What for? (optional)', text('title', x.title || '', 'placeholder="Phone, salary loan, cash loan"'))}
    <div class="k k-installment">
      ${toggle('salary_deducted', 'Taken from my salary every payday (payroll deduction)', sal)}
      <div id="sal-fields" class="two">${field('Amount each payday', num('per_cutoff', x.per_cutoff || ''))}
        ${field('Balance now', num('s_balance', sal ? x.balance : ''), "As shown in the lender's app")}</div>
      <p class="calc" id="sal-calc"></p>
      <div id="mo-fields"><div class="two">${field('Monthly payment', num('i_monthly', sal ? '' : x.monthly_payment || ''))}${field('Months left', num('i_months', sal ? '' : ml || '', 'step="1"'))}</div>
      <p class="hint" id="i-total"></p></div>
      <fieldset class="group"><legend>Real interest (optional)</legend>
        <p class="hint">Don't know the interest? Enter what you actually received and the full term. The app works out the real rate.</p>
        <div class="two">${field('Amount received', num('amount_received', x.amount_received || ''))}${field('Full term (months)', num('term_months', x.term_months || '', 'step="1"'))}</div>
        <p class="suggest" id="i-rate"></p>
        <span class="lbl">Discount if you pay early?</span>
        ${chips('early_discount', [['yes', 'Yes'], ['no', 'No'], ['unknown', "Don't know"]], x.early_discount === true ? 'yes' : x.early_discount === false ? 'no' : 'unknown')}
      </fieldset>
    </div>
    <div class="k k-revolving k-personal">
      <div class="two">${field('Balance owed', num('balance', x.balance || ''))}${field('Monthly payment / minimum', num('monthly', x.monthly_payment || ''), 'Leave empty if none')}</div>
      ${field('Interest per year (%)', num('apr', x.apr ?? ''), 'Leave empty if unknown. Cards are assumed 3% a month.')}
    </div>
    <div id="due-box">${field('Due day of the month', num('due_day', x.due_day || '', 'step="1" min="1" max="31"'))}</div>
    <fieldset class="group" id="renew-box"><legend>Renewal</legend>
      ${toggle('can_renew', 'The lender lets me renew or extend (pay a fee, move the due date)', x.can_renew)}
      <div class="two" id="renew-fields">${field('Renewal fee', num('renew_fee', x.renew_fee || ''))}${field('Moves the due date by (days)', num('renew_days', x.renew_days || 30, 'step="1" min="1" max="365"'))}</div>
    </fieldset>
    ${priorityBlock(x, 'debt')}`;
  const form = openModal(id ? 'Edit debt' : 'New debt', body, async (fd) => {
    const kind = fd.get('kind');
    const payeeName = s(fd, 'payee');
    if (!payeeName) throw new Error('Pick who you owe, or tap "Someone else" and type the name.');
    const salary = kind === 'installment' && fd.has('salary_deducted');
    const row = { title: s(fd, 'title') || payeeName, kind, due_day: salary ? null : n(fd, 'due_day'), priority: fd.get('priority'),
      late_fee: n(fd, 'late_fee') || 0, has_cutoff: fd.has('has_cutoff'), has_collection: fd.has('has_collection'), affects_credit: fd.has('affects_credit'),
      can_renew: !salary && fd.has('can_renew'), renew_fee: 0, renew_days: null, salary_deducted: salary, per_cutoff: null };
    if (row.title.length > 80) throw new Error('Keep "What for?" under 80 characters.');
    if (row.can_renew) {
      const days = Math.round(n(fd, 'renew_days') ?? 30);
      if (!(days >= 1 && days <= 365)) throw new Error('Renewal moves the due date by 1 to 365 days. Most lenders give 15 or 30.');
      Object.assign(row, { renew_days: days, renew_fee: n(fd, 'renew_fee') || 0 });
    }
    if (row.due_day != null && !(Number.isInteger(row.due_day) && row.due_day >= 1 && row.due_day <= 31)) throw new Error('Due day is a day of the month, 1 to 31.');
    const terms = { amount_received: n(fd, 'amount_received'), term_months: n(fd, 'term_months') != null ? Math.round(n(fd, 'term_months')) : null,
      apr: null, early_discount: { yes: true, no: false }[fd.get('early_discount')] ?? null };
    if (terms.term_months != null && !(terms.term_months >= 1 && terms.term_months <= 600)) throw new Error('Full term is 1 to 600 months.');
    if (salary) {
      const pc = n(fd, 'per_cutoff'), bal = n(fd, 's_balance');
      if (!(pc > 0)) throw new Error('Enter the amount taken from each payday.');
      if (!(bal > 0)) throw new Error("Enter the balance now, as shown in the lender's app.");
      Object.assign(row, terms, { per_cutoff: pc, monthly_payment: Math.round(pc * perMonth() * 100) / 100, balance: bal });
      if (!id || !x.salary_deducted || Number(x.balance) !== bal) row.deducted_through = today();
    } else if (kind === 'installment') {
      const m = n(fd, 'i_monthly'), k = n(fd, 'i_months');
      if (!(m > 0 && k > 0)) throw new Error('Enter the monthly payment and how many months are left.');
      Object.assign(row, terms, { monthly_payment: m, balance: Math.round(m * k * 100) / 100 });
    } else {
      const b = n(fd, 'balance');
      if (!(b > 0)) throw new Error('Enter the balance owed.');
      Object.assign(row, { balance: b, monthly_payment: n(fd, 'monthly') || 0, apr: n(fd, 'apr'), amount_received: null, term_months: null, early_discount: null });
    }
    if(salary&&P.hasSchedule(x))row.payment_schedule=null;
    if(id&&P.hasSchedule(x)&&!salary){row.balance=Number(x.balance);row.monthly_payment=Number(x.monthly_payment);}
    row.payee_id = await payeeId(payeeName, fd.get('payee_kind'));
    if (id) {
      if (Number(x.original_amount) < row.balance) row.original_amount = row.balance;
      if (x.status === 'paid' && row.balance > 0) { row.status = 'active'; row.paid_at = null; }
      await upd('debts', id, row);
    } else {
      row.original_amount = row.balance;
      row.rank = ctx.st.data.debts.length;
      await ins('debts', row);
    }
    await ctx.reload(); toast(id ? 'Debt saved' : 'Debt added');
  }, id ? { danger: { label: 'Delete', run: () => confirmDelete('debts', id, x.title) } } : {});

  const q = (sel) => form.querySelector(sel);
  const kindNow = () => q('input[name=kind]:checked').value;
  const salaryOn = () => kindNow() === 'installment' && q('[name=salary_deducted]').checked;
  const sync = () => {
    const k = kindNow();
    form.querySelectorAll('.k').forEach((el) => { el.hidden = !el.classList.contains(`k-${k}`); });
    const sOn = salaryOn();
    q('#sal-fields').hidden = !sOn; q('#sal-calc').hidden = !sOn; q('#mo-fields').hidden = sOn;
    q('#due-box').hidden = sOn; q('#renew-box').hidden = sOn;
    q('#renew-fields').hidden = !q('[name=can_renew]').checked;
  };
  const calc = () => {
    const fd = new FormData(form);
    const sOn = salaryOn();
    const pc = n(fd, 'per_cutoff'), bal = n(fd, 's_balance');
    const m = sOn ? (pc || 0) * perMonth() : n(fd, 'i_monthly');
    const k = n(fd, 'i_months'), r = n(fd, 'amount_received'), t = n(fd, 'term_months');
    q('#i-total').textContent = !sOn && m && k ? `Balance: ${money(m * k)} (${money(m)} × ${k})` : '';
    if (sOn && pc > 0 && bal > 0) {
      const e = P.salaryLoanEnds([{ id: 'x', title: '', status: 'active', salary_deducted: true, per_cutoff: pc, balance: bal, deducted_through: today() }], ctx.st.settings, new Date())[0];
      q('#sal-calc').innerHTML = `<span><b>${e.left} paydays left</b> · ${money(m)} a month</span>
        <span>Last deduction about <b>${e.last ? esc(e.last.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })) : '—'}</b>. After that you take home ${money(pc)} more each payday.</span>`;
    } else q('#sal-calc').innerHTML = '';
    const rate = P.impliedMonthlyRate(r, m, t);
    const flat = P.flatMonthlyRate(r, m, t);
    q('#i-rate').innerHTML = rate == null ? '' : rate === 0 ? 'No interest: you pay back what you received.'
      : `Total to pay ${money(m * t)} for ${money(r)} received. Real interest <b>~${(rate * 100).toFixed(1)}% a month</b> (~${Math.round(((1 + rate) ** 12 - 1) * 100)}% a year). Lenders would quote it as ${(flat * 100).toFixed(2)}% a month.`;
  };
  form.addEventListener('change', () => { sync(); calc(); }); form.addEventListener('input', calc);
  // Payee tiles: tap one, or "Someone else" to type a name. No dropdown list, so nothing covers the form.
  const box = q('#payee-new'), nameIn = q('[name=payee]');
  form.querySelectorAll('[data-payee]').forEach((b) => b.addEventListener('click', () => {
    nameIn.value = b.dataset.payee;
    const p = ctx.st.data.payees.find((x) => x.name === b.dataset.payee);
    q('[name=payee_kind]').value = p?.kind && p.kind !== 'provider' ? p.kind : PAYEE_PRESETS.bnpl.includes(b.dataset.payee) ? 'bnpl' : 'other';
    form.querySelectorAll('.tile').forEach((o) => o.classList.toggle('on', o === b));
    box.hidden = true;
  }));
  q('[data-payee-new]').addEventListener('click', (e) => {
    form.querySelectorAll('.tile').forEach((o) => o.classList.toggle('on', o === e.currentTarget));
    if (quick.includes(nameIn.value)) nameIn.value = '';
    q('[name=payee_kind]').value = 'lender';
    box.hidden = false; nameIn.focus();
  });
  sync(); calc();
  wirePriority(form, () => kindNow());
}

async function confirmDelete(table, id, label) {
  const row = ctx.st.data[{ debts: 'debts', bills: 'bills', transactions: 'txs', wallets: 'wallets', payees: 'payees' }[table]].find((x) => x.id === id);
  await del(table, id);
  await ctx.reload();
  toast(`${label} deleted`, { label: 'Undo', run: async () => {
    const { id: _i, user_id: _u, created_at: _c, updated_at: _up, ...rest } = row;
    await ins(table, { ...rest, id }); await ctx.reload(); toast('Restored');
  } });
}

// ---------- Debt payment ----------
export function payDebtForm(id, amount) {
  const d = ctx.st.data.debts.find((x) => x.id === id);
  const amt=amount||(P.isSalary(d)?'':P.nextDebtPayment(d,ctx.st.settings,ctx.st.today,ctx.st.data.payments)?.amount||P.minPayment(d))||'';
  openModal(`Pay ${d.title}`, `
    <p class="muted">Balance ${money(d.balance)}${Number(d.monthly_payment) ? ` · monthly ${money(d.monthly_payment)}` : ''}</p>
    <div class="two">${field('Amount', num('amount', Math.round(Number(amt) * 100) / 100, 'required'))}${field('Date', dateInput('paid_on', today()))}</div>
    ${field('Paid from', select('wallet_id', walletOpts(), defaultWallet()))}
    ${field('Note', text('note', ''))}`, async (fd) => {
    const amount = n(fd, 'amount');
    if (!(amount > 0)) throw new Error('Enter the amount paid.');
    const pd = ctx.st.data.paydays.find((p) => p.pay_date === P.ymd(ctx.st.period.start));
    await ins('debt_payments', { debt_id: id, amount, paid_on: fd.get('paid_on') || today(), wallet_id: s(fd, 'wallet_id'), note: s(fd, 'note'), payday_id: pd?.id || null });
    if (pd) await bumpAllocation(pd.id, id, amount);
    await ctx.reload();
    const after = ctx.st.data.debts.find((x) => x.id === id);
    toast(after?.status === 'paid' ? `${d.title} is paid off!` : `Paid ${money(amount)} to ${d.title}`);
  }, { submitLabel: 'Record payment' });
}

async function bumpAllocation(paydayId, refId, amount) {
  let left = amount;
  for (const a of ctx.st.data.allocations.filter((x) => x.payday_id === paydayId && x.ref_id === refId)) {
    if (left <= 0) break;
    const room = Math.max(0, Number(a.planned) - Number(a.actual));
    const add = Math.min(room, left) || (a.kind === 'extra' ? left : 0);
    if (add > 0) { await upd('payday_allocations', a.id, { actual: Number(a.actual) + add }); left -= add; }
  }
}

export function debtHistory(id) {
  const d = ctx.st.data.debts.find((x) => x.id === id);
  const pays = ctx.st.data.payments.filter((p) => p.debt_id === id);
  const total = pays.reduce((a, p) => a + Number(p.amount), 0);
  openModal(`${d.title}: payments`, pays.length ? `<p class="muted">${money(total)} paid in ${pays.length} payment${pays.length === 1 ? '' : 's'} · ${money(d.balance)} left of ${money(d.original_amount)}</p>
    <ul class="list">${pays.map((p) => `<li><span class="date">${esc(P.parseYmd(p.paid_on).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }))}</span>
      <span class="grow">${esc(p.note || '')}</span><b>${money(p.amount)}</b>
      <button type="button" class="icon-btn" data-del-pay="${esc(p.id)}" aria-label="Delete payment">✕</button></li>`).join('')}</ul>`
    : '<p class="muted">No payments yet.</p>', null);
  document.querySelectorAll('[data-del-pay]').forEach((b) => (b.onclick = async () => {
    const p = pays.find((x) => x.id === b.dataset.delPay);
    await del('debt_payments', p.id); await ctx.reload(); debtHistory(id);
    toast('Payment deleted. Balance restored.', { label: 'Undo', run: async () => {
      await ins('debt_payments', { debt_id: p.debt_id, amount: p.amount, paid_on: p.paid_on, wallet_id: p.wallet_id, note: p.note, payday_id: p.payday_id });
      await ctx.reload();
    } });
  }));
}

// ---------- Renew or move this cutoff's payment ----------
export function renewForm(id) {
  const d = ctx.st.data.debts.find((x) => x.id === id);
  const due = P.nextDue(d.due_day || 1, new Date());
  const until = P.ymd(P.addDays(due, Number(d.renew_days) || 30));
  openModal(`Renew ${d.title}`, `
    <p>You pay the renewal fee now. The ${money(P.minPayment(d))} payment moves to about <b>${esc(P.parseYmd(until).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }))}</b>.</p>
    <p class="warn-box">The fee doesn't lower what you owe. Renew only to avoid a bigger penalty, then go back to the plan next payday.</p>
    <div class="two">${field('Fee paid', num('fee', d.renew_fee || '', 'required'))}${field('New due date', dateInput('until', until))}</div>
    ${field('Paid from', select('wallet_id', walletOpts(), defaultWallet()))}`, async (fd) => {
    const fee = n(fd, 'fee') || 0;
    if (fee > 0) await ins('transactions', { kind: 'expense', category: 'fees', amount: fee, wallet_id: s(fd, 'wallet_id'), note: `Renewal fee: ${d.title}` });
    await upd('debts', id, { deferred_until: fd.get('until') || until });
    await ctx.reload(); toast(`${d.title} renewed`);
  }, { submitLabel: 'Renew' });
}

export function deferForm(id, table = 'debts') {
  const x = ctx.st.data[table].find((r) => r.id === id);
  const next = P.ymd(ctx.st.period.next);
  openModal(`Move ${x.title} to next payday`, `
    <p>Only do this after the ${table === 'bills' ? 'provider' : 'person or lender'} agrees, or if there is no penalty.</p>
    ${field('Pay it by', dateInput('until', next))}`, async (fd) => {
    await upd(table, id, { deferred_until: P.ymd(P.addDays(P.parseYmd(fd.get('until') || next), 1)) });
    await ctx.reload(); toast(`${x.title} moved to ${fd.get('until') || next}`);
  }, { submitLabel: 'Move it' });
}

// ---------- Hold / resume ----------
export function holdForm(id) {
  const d = ctx.st.data.debts.find((x) => x.id === id);
  const form = openModal(`Put ${d.title} on hold`, `
    <p class="muted">It leaves the payment plan but stays visible, so it isn't forgotten.</p>
    ${field('Why? (optional)', text('hold_reason', d.hold_reason || '', 'placeholder="Old debt, can\'t pay yet"'))}
    <fieldset class="group"><legend>Check again</legend>${chips('review_rule', [['three_months', 'In 3 months'], ['after_active', 'After the active debts are paid'], ['date', 'Pick a date']], d.review_rule || 'after_active')}
    <div id="hold-date" hidden>${field('Date', dateInput('review_on', d.review_on || ''))}</div></fieldset>`, async (fd) => {
    const rule = fd.get('review_rule');
    const on = rule === 'three_months' ? P.ymd(P.addDays(new Date(), 91)) : rule === 'date' ? s(fd, 'review_on') : null;
    if (rule === 'date' && !on) throw new Error('Pick a date.');
    await upd('debts', id, { status: 'on_hold', hold_reason: s(fd, 'hold_reason'), review_rule: rule, review_on: on, pinned: false });
    await ctx.reload(); toast(`${d.title} is on hold`);
  }, { submitLabel: 'Put on hold' });
  const sync = () => { form.querySelector('#hold-date').hidden = form.querySelector('input[name=review_rule]:checked')?.value !== 'date'; };
  form.addEventListener('change', sync); sync();
}

// ---------- Bill ----------
export function billForm(id) {
  const x = ctx.st.data.bills.find((b) => b.id === id) || { category: 'electricity', priority: 'normal', due_day: 20, active: true };
  const payee = ctx.st.data.payees.find((p) => p.id === x.payee_id);
  const body = `
    <div class="two">${field('Category', select('category', BILL_CATS, x.category))}
    ${field('Provider', text('payee', payee?.name || '', 'autocomplete="off" placeholder="Meralco, PLDT…"'))}</div>
    <div class="chips" id="prov-list"></div>
    ${field('Name', text('title', x.title || '', 'required placeholder="Electricity"'))}
    <div class="two">${field('Usual amount', num('amount', x.amount || '', 'required'))}${field('Due day of the month', num('due_day', x.due_day, 'step="1" min="1" max="31" required'))}</div>
    ${toggle('variable', 'Changes every month (the plan uses the average of the last 3)', x.variable)}
    ${id ? toggle('active', 'Active', x.active) : '<input type="hidden" name="active" value="on">'}
    ${priorityBlock(x, 'bill')}`;
  const form = openModal(id ? 'Edit bill' : 'New bill', body, async (fd) => {
    const row = { category: fd.get('category'), title: s(fd, 'title'), amount: n(fd, 'amount') || 0, due_day: n(fd, 'due_day'),
      variable: fd.has('variable'), active: fd.has('active'), priority: fd.get('priority'), late_fee: n(fd, 'late_fee') || 0, has_cutoff: fd.has('has_cutoff') };
    if (!row.title) throw new Error('Add a name for the bill.');
    if (!(row.due_day >= 1 && row.due_day <= 31)) throw new Error('Due day must be 1 to 31.');
    row.payee_id = await payeeId(s(fd, 'payee'), 'provider');
    if (id) await upd('bills', id, row); else await ins('bills', { ...row, rank: ctx.st.data.bills.length });
    await ctx.reload(); toast(id ? 'Bill saved' : 'Bill added');
  }, id ? { danger: { label: 'Delete', run: () => confirmDelete('bills', id, x.title) } } : {});
  const cat = form.querySelector('[name=category]');
  const provChips = () => {
    const box = form.querySelector('#prov-list');
    box.innerHTML = (PAYEE_PRESETS.provider[cat.value] || []).map((p) => `<button type="button" class="chip-btn" data-prov="${esc(p)}">${esc(p)}</button>`).join('');
    box.querySelectorAll('[data-prov]').forEach((b) => (b.onclick = () => {
      form.querySelector('[name=payee]').value = b.dataset.prov;
      box.querySelectorAll('.chip-btn').forEach((o) => o.classList.toggle('on', o === b));
    }));
  };
  const sync = () => {
    provChips();
    const t = form.querySelector('[name=title]');
    if (!t.value || BILL_CATS.some(([, l]) => l === t.value)) t.value = BILL_CATS.find(([v]) => v === cat.value)[1];
    if (!id && ['electricity', 'water'].includes(cat.value)) form.querySelector('[name=variable]').checked = true;
  };
  cat.addEventListener('change', sync); if (!id) sync(); else provChips();
  wirePriority(form, () => 'bill');
}

export function payBillForm(id, amount) {
  const b = ctx.st.data.bills.find((x) => x.id === id);
  openModal(`Pay ${b.title}`, `
    ${b.variable ? '<p class="muted">This bill changes monthly. Enter the real amount on the bill.</p>' : ''}
    <div class="two">${field('Amount', num('amount', amount || P.billAmount(b, ctx.st.data.txs), 'required'))}${field('Date', dateInput('occurred_on', today()))}</div>
    ${field('Paid from', select('wallet_id', walletOpts(), defaultWallet()))}`, async (fd) => {
    const amt = n(fd, 'amount');
    if (!(amt > 0)) throw new Error('Enter the amount paid.');
    const pd = ctx.st.data.paydays.find((p) => p.pay_date === P.ymd(ctx.st.period.start));
    await ins('transactions', { kind: 'bill', amount: amt, category: b.category, bill_id: id, wallet_id: s(fd, 'wallet_id'),
      occurred_on: fd.get('occurred_on') || today(), note: b.title, payday_id: pd?.id || null });
    if (pd) await bumpAllocation(pd.id, id, amt);
    await ctx.reload(); toast(`${b.title} paid`);
  }, { submitLabel: 'Record payment' });
}

// ---------- Transactions ----------
const INCOME_CATS = [['sideline', 'Sideline'], ['bonus', '13th month / bonus'], ['refund', 'Refund'], ['income', 'Other']];
export function txForm(id, preset = 'expense') {
  const x = ctx.st.data.txs.find((t) => t.id === id) || { kind: preset, category: preset === 'expense' ? 'food' : preset, occurred_on: today(), wallet_id: defaultWallet() };
  if (x.kind === 'bill') return payBillEdit(x);
  const st = ctx.st;
  const monthGiven = st.data.txs.filter((t) => t.kind === 'family_out' && t.occurred_on.slice(0, 7) === today().slice(0, 7) && t.id !== id)
    .reduce((a, t) => a + Number(t.amount), 0);
  const body = `
    ${chips('kind', [['expense', 'Expense'], ['family_out', 'Gave to family'], ['family_in', 'Help received'], ['income', 'Other income']], x.kind)}
    ${field('Amount', num('amount', x.amount || '', 'required class="big-input" placeholder="0"'))}
    <div class="k k-expense">${chips('category', CATS, x.kind === 'expense' ? x.category : 'food')}</div>
    <div class="k k-income">${chips('icat', INCOME_CATS, x.kind === 'income' ? x.category : 'sideline')}</div>
    <div class="k k-family_out"><p class="suggest" id="fam-room"></p></div>
    <div class="k k-family_in"><p class="hint">Help is never counted ahead of time. After you save, the app suggests where it should go.</p></div>
    <div class="two">${field('Wallet', select('wallet_id', walletOpts(), x.wallet_id || ''))}${field('Date', dateInput('occurred_on', x.occurred_on))}</div>
    ${field('Note (optional)', text('note', x.note || '', 'placeholder="Lunch, jeep, gift for Nanay"'))}`;
  const form = openModal(id ? 'Edit entry' : 'Add', body, async (fd) => {
    const kind = fd.get('kind');
    const row = { kind, amount: n(fd, 'amount'), category: kind === 'expense' ? fd.get('category') || 'other' : kind === 'income' ? fd.get('icat') || 'income' : kind,
      wallet_id: s(fd, 'wallet_id'), occurred_on: fd.get('occurred_on') || today(), note: s(fd, 'note') };
    if (!(row.amount > 0)) throw new Error('Enter an amount.');
    if (id) await upd('transactions', id, row); else await ins('transactions', row);
    await ctx.reload();
    if (!id && kind === 'family_in') return suggestHelp(row.amount);
    if (!id && kind === 'income' && row.category === 'bonus') return bonusSuggest(row.amount);
    toast(id ? 'Saved' : `${money(row.amount)} logged`);
  }, id ? { danger: { label: 'Delete', run: () => confirmDelete('transactions', id, 'Entry') } } : {});
  const sync = () => {
    const k = form.querySelector('input[name=kind]:checked').value;
    form.querySelectorAll('.k').forEach((el) => { el.hidden = !el.classList.contains(`k-${k}`); });
    const lim = Number(st.settings.family_limit);
    const spare = Math.max(0, Math.round(st.allowance - st.periodSpent - st.todayAllowance * 0)) ;
    form.querySelector('#fam-room').innerHTML = lim > 0
      ? `You can give up to <b>${money(Math.max(0, lim - monthGiven))}</b> this month without touching bills or debt payments.`
      : `No family limit set. Giving more than <b>${money(Math.max(0, spare - st.daily * st.period.daysLeft))}</b> now cuts into bills or debt payments.`;
  };
  form.addEventListener('change', sync); sync();
}

function payBillEdit(t) {
  openModal('Edit bill payment', `<div class="two">${field('Amount', num('amount', t.amount, 'required'))}${field('Date', dateInput('occurred_on', t.occurred_on))}</div>
    ${field('Paid from', select('wallet_id', walletOpts(true), t.wallet_id || ''))}`, async (fd) => {
    await upd('transactions', t.id, { amount: n(fd, 'amount'), occurred_on: fd.get('occurred_on'), wallet_id: s(fd, 'wallet_id') });
    await ctx.reload(); toast('Saved');
  }, { danger: { label: 'Delete', run: () => confirmDelete('transactions', t.id, 'Bill payment') } });
}

function suggestHelp(amount) {
  const st = ctx.st;
  const em = st.data.goals.find((g) => g.kind === 'emergency' && !g.done_at);
  const need = em ? Math.max(0, Number(em.target_amount) - Number(em.current_amount)) : 0;
  const target = st.data.debts.find((d) => d.id === st.plan.chosen.order.find((i) => st.active.some((a) => a.id === i)));
  const shortNow = st.payday.shortfall;
  const tip = shortNow > 0 ? `Cover this payday's shortfall of <b>${peso(shortNow)}</b> first.`
    : need > 0 && need >= 1000 ? `Put <b>${money(Math.min(amount, need))}</b> into your emergency buffer: it is still ${money(need)} short.`
    : target ? `Put it toward <b>${esc(target.title)}</b>. It's first in your payoff order, so it saves you the most.` : 'Keep it as savings.';
  openModal('Help received', `<p>${money(amount)} logged. Best use right now:</p><p class="suggest">${tip}</p>`,
    target && !shortNow && !(need >= 1000) ? async () => { payDebtForm(target.id, Math.min(amount, Number(target.balance))); return false; } : null,
    { submitLabel: target ? `Pay ${target.title}` : 'OK' });
}

// A 13th month or bonus: emergency fund first, then the most expensive debt.
function bonusSuggest(amount) {
  const st = ctx.st;
  const sp = P.bonusSplit(amount, { goals: st.data.goals, debts: st.data.debts });
  const em = st.data.goals.find((g) => g.kind === 'emergency' && !g.done_at);
  const t = sp.target;
  const early = t && t.kind === 'installment' && t.early_discount !== true;
  const form = openModal('Bonus received', `
    <p>${money(amount)} logged. A good split:</p>
    <ul class="pick-list">
      ${sp.save > 0 ? `<li><button type="button" data-b="save"><span class="oic g-mint" style="width:36px;height:36px;border-radius:12px;display:grid;place-items:center;color:#fff">${'₱'}</span>
        <span class="grow"><b>${money(sp.save)} to your emergency fund</b><small>So the next short payday doesn't need a new loan.</small></span></button></li>` : ''}
      ${t && sp.debt > 0 ? `<li><button type="button" data-b="pay"><span class="oic g-violet" style="width:36px;height:36px;border-radius:12px;display:grid;place-items:center;color:#fff">✓</span>
        <span class="grow"><b>${money(sp.debt)} to ${esc(t.title)}</b><small>Your most expensive debt (~${(sp.rate * 100).toFixed(1)}% a month).${early ? ` Ask ${esc(t.title)} for the early payoff amount first: paying early only saves money if they lower the interest.` : ''}</small></span></button></li>` : ''}
      ${sp.keep > 0 ? `<li><button type="button" disabled><span class="grow"><b>Keep ${money(sp.keep)}</b><small>Everything else is covered.</small></span></button></li>` : ''}
    </ul>`, null);
  form.querySelector('[data-b=save]')?.addEventListener('click', async () => {
    await upd('goals', em.id, { current_amount: Number(em.current_amount) + sp.save }); await ctx.reload(); toast(`${money(sp.save)} added to the emergency fund`);
    form.querySelector('[data-b=save]').disabled = true;
  });
  form.querySelector('[data-b=pay]')?.addEventListener('click', () => payDebtForm(t.id, sp.debt));
}

// ---------- Payday received ----------
export function receivePayForm() {
  const st = ctx.st;
  const when = esc(P.parseYmd(P.ymd(st.period.start)).toLocaleDateString('en-PH', { month: 'long', day: 'numeric' }));
  const done = st.data.paydays.find((p) => p.pay_date === P.ymd(st.period.start));
  const sal = st.payday.salary;
  if (done) {
    return openModal(`Salary for ${when}`, `<p class="muted">Already recorded. Fix the amount if it was different.</p>
      ${field('Amount received', num('received', done.received, 'required'))}`, async (fd) => {
      const received = n(fd, 'received');
      if (!(received >= 0)) throw new Error('Enter the amount received.');
      await upd('paydays', done.id, { received }); await ctx.reload(); toast('Saved');
    });
  }
  openModal('Salary received', `
    <p class="muted">Payday ${when}. Saving this locks in the plan so you can compare it with what you actually pay.</p>
    ${sal.loans.length || sal.gov ? `<div class="calc">${sal.mode === 'gross' ? `<span>Gross ${money(sal.gross)} − tax and government ${money(sal.gov)}</span>` : ''}
      ${sal.loans.map((l) => `<span>− ${esc(l.label)} ${money(l.amount)} (taken from salary)</span>`).join('')}
      <span><b>Take-home ${money(sal.takeHome)}</b></span></div>` : ''}
    <div class="two">${field('Amount received', num('received', Math.round(sal.takeHome * 100) / 100, 'required'))}${field('Into', select('wallet_id', walletOpts(), st.data.wallets.find((w) => w.kind === 'bank' && !w.archived)?.id || ''))}</div>`, async (fd) => {
    const received = n(fd, 'received');
    if (!(received >= 0)) throw new Error('Enter the amount received.');
    const pd = await ins('paydays', { pay_date: P.ymd(st.period.start), expected: Math.max(0, Math.round(sal.takeHome * 100) / 100), received, wallet_id: s(fd, 'wallet_id') });
    await insMany('payday_allocations', st.payday.lines.map((l) => ({ payday_id: pd.id, kind: l.kind, ref_id: l.ref || null, label: l.label, planned: l.amount })));
    await ctx.reload(); toast('Payday recorded. Every peso has a job.');
  });
}

// ---------- Settings ----------
export function payForm() {
  const s0 = ctx.st.settings;
  const em = ctx.st.data.goals.find((g) => g.kind === 'emergency');
  const days = s0.pay_days || [15, 31];
  const loans = ctx.st.data.debts.filter((d) => d.status === 'active' && P.isSalary(d) && Number(d.balance) > 0);
  const form = openModal('Pay and budget', `
    <fieldset class="group"><legend>Your pay</legend>
      ${field('Gross pay each payday', num('gross_pay', Number(s0.gross_pay) || ''), '"Gross Pay" on your payslip, before tax, government and loans')}
      <div class="two">${field('Tax + government, 1st payday', num('deduct_first', Number(s0.deduct_first) || ''), 'Tax, SSS, PhilHealth, Pag-IBIG, provident')}
        ${field('Tax + government, 2nd payday', num('deduct_second', Number(s0.deduct_second) || ''), 'Often smaller: some only come out once a month')}</div>
      ${loans.length ? `<p class="hint">Loans taken from salary (from your debts): ${loans.map((d) => `${esc(d.title)} ${money(d.per_cutoff)}`).join(', ')}.</p>` : '<p class="hint">Loans taken from your salary: add them as debts and tick "Taken from my salary".</p>'}
      <div class="calc" id="pay-calc"></div>
      <details ${Number(s0.gross_pay) > 0 ? '' : 'open'}><summary class="hint">Don't know your gross pay?</summary>
        ${field('Take-home each payday', num('pay_amount', s0.pay_amount || ''), 'Only used when gross pay is empty')}</details>
    </fieldset>
    <div class="two">${field('First payday', num('pd1', days[0] ?? 15, 'step="1" min="1" max="31"'))}${field('Second payday', num('pd2', days[1] ?? 31, 'step="1" min="1" max="31"'), '31 = last day of the month')}</div>
    ${field('If payday is on a weekend', select('weekend_rule', [['before', 'Paid the Friday before'], ['after', 'Paid the Monday after'], ['none', 'Same day']], s0.weekend_rule))}
    <div class="two">${field('Daily spending estimate', num('daily_budget', s0.daily_budget), 'Food, fare, everyday. After 2 weeks of logs the app uses your real average.')}
    ${field('Family limit per month', num('family_limit', s0.family_limit), 'Most you plan to give')}</div>
    <div class="two">${field('Emergency fund goal', num('buffer', em?.target_amount ?? s0.buffer_goal))}${field('Debt-free target', dateInput('target_date', s0.target_date))}</div>
    ${field('Remind me before due dates', select('notify_days_before', [[0, 'On the day'], [1, '1 day before'], [2, '2 days before'], [3, '3 days before']], s0.notify_days_before))}`, async (fd) => {
    const pd = [n(fd, 'pd1'), n(fd, 'pd2')].filter((x) => Number.isInteger(x) && x >= 1 && x <= 31);
    if (!pd.length) throw new Error('Enter at least one payday (1 to 31).');
    const gross = n(fd, 'gross_pay') || 0, d1 = n(fd, 'deduct_first') || 0, d2 = n(fd, 'deduct_second') || 0;
    if (gross > 0 && (d1 > gross || d2 > gross)) throw new Error('Tax and government deductions are more than the gross pay. Check the numbers.');
    if (!(gross > 0) && !(n(fd, 'pay_amount') > 0)) throw new Error('Enter your gross pay, or your take-home pay.');
    await upd('settings', ctx.userId, { gross_pay: gross, deduct_first: d1, deduct_second: d2, pay_amount: n(fd, 'pay_amount') || 0,
      pay_days: [...new Set(pd)].sort((a, b) => a - b), weekend_rule: fd.get('weekend_rule'),
      daily_budget: n(fd, 'daily_budget') || 0, family_limit: n(fd, 'family_limit') || 0, buffer_goal: n(fd, 'buffer') || 0,
      target_date: fd.get('target_date') || '2027-12-31', notify_days_before: n(fd, 'notify_days_before') ?? 1, onboarded: true }, 'user_id');
    if (em) await upd('goals', em.id, { target_amount: n(fd, 'buffer') || 0 });
    const df = ctx.st.data.goals.find((g) => g.kind === 'debt_free');
    if (df) await upd('goals', df.id, { target_date: fd.get('target_date') || '2027-12-31' });
    await ctx.reload(); toast('Saved');
  });
  const calc = () => {
    const fd = new FormData(form);
    const set = { ...s0, gross_pay: n(fd, 'gross_pay') || 0, deduct_first: n(fd, 'deduct_first') || 0, deduct_second: n(fd, 'deduct_second') || 0, pay_amount: n(fd, 'pay_amount') || 0 };
    if (!(set.gross_pay > 0)) { form.querySelector('#pay-calc').innerHTML = ''; return; }
    const y = new Date().getFullYear(), m = new Date().getMonth();
    const rows = [P.dateIn(y, m, days[0] ?? 15), P.dateIn(y, m, days[1] ?? 31)].slice(0, days.length).map((d, i) => {
      const sal = P.salaryFor(set, ctx.st.data.debts, d);
      return `<span>${i ? '2nd' : '1st'} payday: ${money(sal.before)} before loans${sal.loanTotal ? ` − ${money(sal.loanTotal)} loans` : ''} = <b>${money(sal.takeHome)} take-home</b></span>`;
    });
    form.querySelector('#pay-calc').innerHTML = rows.join('');
  };
  form.addEventListener('input', calc); calc();
}

export function goalForm(id) {
  const g = ctx.st.data.goals.find((x) => x.id === id);
  openModal(g.title, `${field('Saved so far', num('current_amount', g.current_amount))}${field('Goal', num('target_amount', g.target_amount || ''))}`, async (fd) => {
    const cur = n(fd, 'current_amount') || 0, tgt = n(fd, 'target_amount');
    await upd('goals', id, { current_amount: cur, target_amount: tgt, done_at: tgt && cur >= tgt ? today() : null });
    await ctx.reload(); toast('Saved');
  });
}

const WALLET_PRESETS = [['BPI', 'bank'], ['BDO', 'bank'], ['Metrobank', 'bank'], ['UnionBank', 'bank'], ['Landbank', 'bank'], ['Security Bank', 'bank'],
  ['GoTyme', 'bank'], ['SeaBank', 'bank'], ['GCash', 'ewallet'], ['Maya', 'ewallet'], ['ShopeePay', 'ewallet'], ['Cash', 'cash']];
export function walletForm(id) {
  const w = ctx.st.data.wallets.find((x) => x.id === id) || { kind: 'bank', balance: 0 };
  const form = openModal(id ? 'Edit bank or wallet' : 'Add a bank or e-wallet', `
    ${id ? '' : `<div class="chips">${WALLET_PRESETS.filter(([nm]) => !ctx.st.data.wallets.some((x) => x.name.toLowerCase() === nm.toLowerCase()))
      .map(([nm, k]) => `<button type="button" class="chip-btn" data-w="${esc(nm)}" data-k="${k}">${esc(nm)}</button>`).join('')}</div>`}
    <div class="two">${field('Name', text('name', w.name || '', 'required placeholder="GCash"'))}${field('Type', select('kind', [['cash', 'Cash'], ['ewallet', 'E-wallet'], ['bank', 'Bank'], ['other', 'Other']], w.kind))}</div>
    ${field('Current balance', num('balance', w.balance, 'min=""'), 'Set it to what the app shows. Payments and expenses update it after that.')}
    ${id ? toggle('archived', 'Hide this wallet', w.archived) : ''}`, async (fd) => {
    const row = { name: s(fd, 'name'), kind: fd.get('kind'), balance: n(fd, 'balance') || 0, archived: fd.has('archived') };
    if (!row.name) throw new Error('Add a name.');
    if (id) await upd('wallets', id, row); else await ins('wallets', row);
    await ctx.reload(); toast('Saved');
  });
  form.querySelectorAll('[data-w]').forEach((b) => (b.onclick = () => {
    form.querySelector('[name=name]').value = b.dataset.w; form.querySelector('[name=kind]').value = b.dataset.k;
    form.querySelectorAll('[data-w]').forEach((o) => o.classList.toggle('on', o === b));
  }));
}

// ---------- Banks and e-wallets ----------
export function walletsModal() {
  const ws = ctx.st.data.wallets.filter((w) => !w.archived);
  const total = ws.reduce((a, w) => a + Number(w.balance), 0);
  const ic = { bank: 'bank', ewallet: 'phone', cash: 'cash', other: 'wallet' };
  const form = openModal('Banks and e-wallets', `
    <p class="muted">${money(total)} in total. Payments, salary and expenses update these balances.</p>
    <ul class="pick-list">${ws.map((w) => `<li><button type="button" data-ew="${esc(w.id)}">${icon(ic[w.kind] || 'wallet', 20)}
      <span class="grow"><b>${esc(w.name)}</b><small>${esc({ bank: 'Bank', ewallet: 'E-wallet', cash: 'Cash', other: 'Other' }[w.kind])}</small></span><b>${money(w.balance)}</b></button></li>`).join('')}</ul>
    <div class="row-actions"><button type="button" class="btn primary sm" data-add>${icon('plus', 16)} Add bank or e-wallet</button>
      ${ws.length > 1 ? `<button type="button" class="btn sm" data-move>${icon('swap', 16)} Move money</button>` : ''}</div>`, null);
  form.querySelectorAll('[data-ew]').forEach((b) => (b.onclick = () => walletForm(b.dataset.ew)));
  form.querySelector('[data-add]').onclick = () => walletForm();
  form.querySelector('[data-move]')?.addEventListener('click', () => transferForm());
}

export function transferForm() {
  const ws = ctx.st.data.wallets.filter((w) => !w.archived);
  const opts = ws.map((w) => [w.id, `${w.name} (${money(w.balance)})`]);
  openModal('Move money', `
    <div class="two">${field('From', select('from', opts, ws.find((w) => w.kind === 'bank')?.id || ws[0]?.id))}${field('To', select('to', opts, ws.find((w) => w.kind === 'ewallet')?.id || ws[1]?.id))}</div>
    ${field('Amount', num('amount', '', 'required class="big-input" placeholder="0"'))}
    ${field('Fee (optional)', num('fee', ''), 'Bank transfer fee, logged as an expense')}`, async (fd) => {
    const amt = n(fd, 'amount'), fee = n(fd, 'fee') || 0, from = fd.get('from'), to = fd.get('to');
    if (from === to) throw new Error('Pick two different accounts.');
    if (!(amt > 0)) throw new Error('Enter the amount to move.');
    const a = ws.find((w) => w.id === from), b = ws.find((w) => w.id === to);
    await upd('wallets', from, { balance: Math.round((Number(a.balance) - amt) * 100) / 100 });
    await upd('wallets', to, { balance: Math.round((Number(b.balance) + amt) * 100) / 100 });
    if (fee > 0) await ins('transactions', { kind: 'expense', category: 'fees', amount: fee, wallet_id: from, note: `Transfer fee to ${b.name}` });
    await ctx.reload(); toast(`Moved ${money(amt)} to ${b.name}`);
  }, { submitLabel: 'Move' });
}

// ---------- Pay a debt or bill ----------
export function payPicker() {
  const st = ctx.st;
  const debts = [...st.active].sort(P.byPriority);
  const bills = st.data.bills.filter((b) => b.active);
  const row = (k, x, title, note, amt) => `<li><button type="button" data-k="${k}" data-id="${esc(x.id)}" data-amt="${amt}"><span class="grow"><b>${esc(title)}</b><small>${note}</small></span><b>${money(amt)}</b></button></li>`;
  const form = openModal('Pay a debt or bill', `
    ${debts.filter((d) => !P.isSalary(d)).length ? `<p class="lbl">Debts</p><ul class="pick-list">${debts.filter((d) => !P.isSalary(d)).map((d) => row('debt', d, d.title, `${money(d.balance)} left${d.due_day ? ` · due ${P.nextDue(d.due_day, st.today).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}` : ''}`, P.minPayment(d))).join('')}</ul>` : ''}
    ${bills.length ? `<p class="lbl">Bills</p><ul class="pick-list">${bills.map((b) => row('bill', b, b.title, `due ${P.nextDue(b.due_day, st.today).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}`, P.billAmount(b, st.data.txs))).join('')}</ul>` : ''}
    ${debts.filter(P.isSalary).length ? `<p class="lbl">Extra on a salary loan</p><ul class="pick-list">${debts.filter(P.isSalary).map((d) => row('debt', d, d.title, 'Payroll pays it every payday. Only for paying extra.', 0)).join('')}</ul>` : ''}
    ${!debts.length && !bills.length ? '<p class="muted">No debts or bills yet.</p>' : ''}`, null);
  form.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => (b.dataset.k === 'bill' ? payBillForm(b.dataset.id, Number(b.dataset.amt) || null) : payDebtForm(b.dataset.id, Number(b.dataset.amt) || null))));
}

// ---------- Payslips (numbers only) ----------
export function payslipForm(id) {
  const st = ctx.st;
  const loansNow = st.data.debts.filter((d) => d.status === 'active' && P.isSalary(d)).reduce((a, d) => a + Math.min(Number(d.per_cutoff), Number(d.balance)), 0);
  const x = st.data.payslips.find((p) => p.id === id) || { pay_date: P.ymd(st.period.start), kind: 'regular', loans: Math.round(loansNow * 100) / 100 };
  const form = openModal(id ? 'Edit payslip' : 'Add a payslip', `
    <div class="two">${field('Pay date', dateInput('pay_date', x.pay_date))}<div class="field"><span class="lbl">Kind</span>${chips('pkind', [['regular', 'Regular'], ['bonus', '13th month / bonus']], x.kind)}</div></div>
    ${field('Gross pay', num('gross', x.gross ?? '', 'required'), 'Includes allowances')}
    <div class="two">${field('Tax + government', num('tax_gov', x.tax_gov ?? ''), 'Withholding tax, SSS, PhilHealth, Pag-IBIG, provident')}
      ${field('Late, undertime, absences', num('late', x.late ?? ''))}</div>
    <div class="two">${field('Loans taken', num('loans', x.loans ?? ''), 'Tendo Pay, Uploan, other salary loans')}${field('Other deductions', num('other', x.other ?? ''))}</div>
    ${field('Net pay', num('net', x.net ?? ''), 'Leave empty to work it out')}
    <p class="calc" id="ps-calc"></p>
    ${field('Note (optional)', text('note', x.note || '', 'maxlength="200"'))}
    <p class="hint">Only these numbers are saved. The payslip file itself is never uploaded.</p>`, async (fd) => {
    const row = { pay_date: fd.get('pay_date'), kind: fd.get('pkind') || 'regular', gross: n(fd, 'gross') || 0, tax_gov: n(fd, 'tax_gov') || 0, late: n(fd, 'late') || 0,
      loans: n(fd, 'loans') || 0, other: n(fd, 'other') || 0, note: s(fd, 'note') };
    if (!row.pay_date) throw new Error('Enter the pay date.');
    if (!(row.gross > 0)) throw new Error('Enter the gross pay.');
    row.net = n(fd, 'net') ?? Math.round((row.gross - row.tax_gov - row.late - row.loans - row.other) * 100) / 100;
    if (id) await upd('payslips', id, row); else await ins('payslips', row);
    await ctx.reload(); toast(id ? 'Payslip saved' : 'Payslip added');
  }, id ? { danger: { label: 'Delete', run: async () => { await del('payslips', id); await ctx.reload(); toast('Payslip deleted'); } } } : {});
  const calc = () => {
    const fd = new FormData(form);
    const g = n(fd, 'gross') || 0;
    const net = Math.round((g - (n(fd, 'tax_gov') || 0) - (n(fd, 'late') || 0) - (n(fd, 'loans') || 0) - (n(fd, 'other') || 0)) * 100) / 100;
    const typed = n(fd, 'net');
    form.querySelector('#ps-calc').innerHTML = !g ? '' : typed != null && Math.abs(typed - net) > 1
      ? `<span class="bad-t">The numbers add up to ${money(net)}, not ${money(typed)}. Check each one.</span>`
      : `<span>Net pay ${money(typed ?? net)}${(n(fd, 'loans') || 0) > 0 ? ` · loans took <b>${Math.round((n(fd, 'loans') / g) * 100)}%</b> of the gross` : ''}</span>`;
  };
  form.addEventListener('input', calc); calc();
}

export function usePayslipAverages() {
  const st = ctx.st;
  const a = P.payslipAverages(st.data.payslips, st.settings);
  if (!a) return toast('Add a few payslips first.');
  openModal('Use your payslips for your pay', `
    <p>From your last ${a.count} payslips:</p>
    <ul class="ledger"><li><span>Gross pay each payday</span><b>${money(a.gross)}</b></li>
      <li><span>Tax + government, 1st payday</span><b>${money(a.deduct[0])}</b></li>
      <li><span>Tax + government, 2nd payday</span><b>${money(a.deduct[1])}</b></li></ul>
    <p class="hint">Late and undertime are counted in, so the plan uses what you really received.</p>`, async () => {
    await upd('settings', ctx.userId, { gross_pay: a.gross, deduct_first: a.deduct[0], deduct_second: a.deduct[1], onboarded: true }, 'user_id');
    await ctx.reload(); toast('Pay updated from your payslips');
  }, { submitLabel: 'Use these' });
}

export function payeeForm(id) {
  const p = ctx.st.data.payees.find((x) => x.id === id);
  const used = ctx.st.data.debts.some((d) => d.payee_id === id) || ctx.st.data.bills.some((b) => b.payee_id === id);
  openModal('Edit payee', `${field('Name', text('name', p.name, 'required'))}
    ${field('Type', select('kind', [['bnpl', 'Pay later / lending app'], ['credit_card', 'Credit card'], ['lender', 'Bank or lender'], ['person', 'Person'], ['provider', 'Bill provider'], ['other', 'Other']], p.kind))}`,
  async (fd) => { await upd('payees', id, { name: s(fd, 'name'), kind: fd.get('kind') }); await ctx.reload(); toast('Saved'); },
  used ? {} : { danger: { label: 'Delete', run: () => confirmDelete('payees', id, p.name) } });
}

// ---------- Small cash spending ----------
const cashWallet = () => ctx.st.data.wallets.find((w) => !w.archived && w.kind === 'cash');
const QUICK_AMTS = [1, 5, 10, 13, 15, 20, 50, 100];
const DEFAULT_NOTES = ['Jeep', 'Tubig', 'Candy', 'Snacks', 'Kape', 'Load', 'Tricycle', 'Pandesal'];

// Two-tap entry for small cash: tap coins to add them up, tap what it was for, save.
export function quickCash() {
  const st = ctx.st;
  const cash = cashWallet();
  const learned = P.commonNotes(st.data.txs);
  const notes = [...learned.map((x) => x.note), ...DEFAULT_NOTES.filter((d) => !learned.some((x) => x.note.toLowerCase() === d.toLowerCase()))].slice(0, 10);
  const small = P.smallSpend(st.data.txs, st.today);
  const body = `
    <div class="cash-amt"><span>₱</span>${num('amount', '', 'required class="big-input" placeholder="0" aria-label="Amount"')}</div>
    <div class="coin-row" role="group" aria-label="Tap to add">${QUICK_AMTS.map((a) => `<button type="button" class="coin" data-add="${a}">+${a}</button>`).join('')}
      <button type="button" class="coin clear" data-clear aria-label="Clear amount">C</button></div>
    <p class="lbl-sm">What was it for?</p>
    <div class="note-row">${notes.map((x) => `<button type="button" class="chip-btn" data-note="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    ${field('Note', text('note', '', 'placeholder="Jeep, tubig, candy…" autocomplete="off"'))}
    ${chips('category', CATS, 'food')}
    <div class="two">${field('Paid from', select('wallet_id', walletOpts(), cash?.id || defaultWallet()))}${field('Date', dateInput('occurred_on', today()))}</div>
    ${cash ? '' : '<p class="hint">Tip: use <b>Count my cash</b> once to add a Cash wallet, so the app knows how much cash you have.</p>'}
    <p class="muted small-sum">Today: ${small.today.count} small item${small.today.count === 1 ? '' : 's'} · ${money(small.today.total)}</p>`;
  const form = openModal('Quick cash', body, async (fd) => {
    const amount = n(fd, 'amount');
    if (!(amount > 0)) throw new Error('Enter how much, even ₱1.');
    const note = s(fd, 'note');
    await ins('transactions', { kind: 'expense', amount, category: fd.get('category') || 'other', note, wallet_id: s(fd, 'wallet_id'), occurred_on: fd.get('occurred_on') || today() });
    await ctx.reload();
    toast(`${money(amount)}${note ? ` ${note}` : ''} logged`, { label: 'Add another', run: () => quickCash() });
  }, { submitLabel: 'Save' });
  const amt = form.querySelector('[name=amount]'), noteIn = form.querySelector('[name=note]');
  const setCat = (c) => { const r = c && form.querySelector(`input[name=category][value="${c}"]`); if (r) r.checked = true; };
  form.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => {
    amt.value = String(Math.round(((Number(amt.value) || 0) + Number(b.dataset.add)) * 100) / 100);
  }));
  form.querySelector('[data-clear]').onclick = () => { amt.value = ''; amt.focus(); };
  form.querySelectorAll('[data-note]').forEach((b) => (b.onclick = () => {
    noteIn.value = b.dataset.note;
    form.querySelectorAll('[data-note]').forEach((x) => x.classList.toggle('on', x === b));
    const known = learned.find((x) => x.note === b.dataset.note);
    setCat(known?.category || P.guessCat(b.dataset.note));
    if (!amt.value && known) amt.value = String(known.amount);
  }));
  noteIn.addEventListener('input', () => setCat(P.guessCat(noteIn.value)));
}

// Count the cash in your wallet; the difference becomes one entry so the Cash balance matches.
export function countCash() {
  const cashes = ctx.st.data.wallets.filter((w) => !w.archived && w.kind === 'cash');
  const first = cashes[0];
  const body = `
    ${cashes.length > 1 ? field('Which cash', select('wallet_id', cashes.map((w) => [w.id, w.name]), first.id)) : ''}
    ${field('Cash you have now', num('counted', '', 'required class="big-input" placeholder="0"'), 'Count the bills and coins in your wallet or pocket.')}
    <p class="suggest" id="gap-line"></p>`;
  const form = openModal('Count my cash', body, async (fd) => {
    const counted = n(fd, 'counted');
    if (counted == null || counted < 0) throw new Error('Enter the cash you have now, even ₱0.');
    if (!first) {
      await ins('wallets', { name: 'Cash', kind: 'cash', balance: counted });
      await ctx.reload(); toast(`Cash wallet added with ${money(counted)}`); return;
    }
    const w = cashes.find((x) => x.id === (fd.get('wallet_id') || first.id));
    const gap = P.cashGap(w.balance, counted);
    if (!gap) { toast('Your cash matches. Nice!'); return; }
    await ins('transactions', gap.kind === 'expense'
      ? { kind: 'expense', amount: gap.amount, category: 'other', note: 'Small spending not logged (cash count)', wallet_id: w.id, occurred_on: today() }
      : { kind: 'income', amount: gap.amount, category: 'income', note: 'Extra cash found (cash count)', wallet_id: w.id, occurred_on: today() });
    await ctx.reload();
    toast(`${w.name} is now ${money(counted)}`);
  }, { submitLabel: first ? 'Fix balance' : 'Add Cash wallet' });
  const line = form.querySelector('#gap-line');
  const sync = () => {
    const c = n(new FormData(form), 'counted');
    if (!first) { line.innerHTML = 'You have no Cash wallet yet. Saving adds one with this amount.'; return; }
    const w = cashes.find((x) => x.id === (form.querySelector('[name=wallet_id]')?.value || first.id));
    if (c == null) { line.innerHTML = `The app thinks you have <b>${money(w.balance)}</b>.`; return; }
    const gap = P.cashGap(w.balance, c);
    line.innerHTML = !gap ? `Matches the app: <b>${money(w.balance)}</b>.`
      : gap.kind === 'expense' ? `<b>${money(gap.amount)}</b> less than the app thinks (${money(w.balance)}). It will be saved as small spending you didn't log.`
        : `<b>${money(gap.amount)}</b> more than the app thinks (${money(w.balance)}). It will be saved as extra cash.`;
  };
  form.addEventListener('input', sync); form.addEventListener('change', sync); sync();
}


const validSchedDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&P.ymd(P.parseYmd(v))===v;
export function debtScheduleForm(id){
 const d=ctx.st.data.debts.find(x=>x.id===id);if(!d||P.isSalary(d))return;
 const q=d.payment_schedule||{},start=q.start||d.deferred_until||P.ymd(P.nextDue(d.due_day||ctx.st.today.getDate(),ctx.st.today));
 const form=openModal('Payment schedule · '+d.title,
 '<p class="muted">Outstanding '+money(d.balance)+'. This changes dates and amounts only, not your balance or payment history. Recorded payments since the first date cover the oldest scheduled amounts first.</p>'+
 field('Frequency',select('frequency',P.SCHEDULE_FREQ,q.frequency||'legacy'))+'<div id="schedule-details">'+
 field('First payment date',dateInput('start',start))+
 field('Amount per payment',num('amount',q.amount??d.monthly_payment),'One-time can use the full balance.')+
 field('Custom interval in days',num('interval',q.interval||3,'step="1" max="365"'))+
 field('Twice-monthly days (1–31)',text('days',(q.days||[15,31]).join(',')),'31 means last day of shorter months.')+
 field('Specific dates and amounts','<textarea name="dates" rows="4" placeholder="YYYY-MM-DD, amount">'+esc((q.dates||[]).map(x=>x.date+', '+x.amount).join('\n'))+'</textarea>','One line per payment; only for Specific dates.')+
 field('Change amount starting on',dateInput('change_date',q.change_date||''))+
 field('New amount per payment',num('change_amount',q.change_amount??''),'Leave both blank if unchanged.')+
 field('Move a scheduled payment from',dateInput('move_date',q.move_date||''))+
 field('Move payment to',dateInput('move_to',q.move_to||''),'Requires lender agreement. Other dates remain unchanged.')+'</div>',
 async fd=>{
 const frequency=fd.get('frequency');
 if(frequency==='legacy'){await upd('debts',id,{payment_schedule:null});await ctx.reload();toast('Schedule saved');return;}
 const start=fd.get('start'),amount=Number(fd.get('amount'))||0,interval=Number(fd.get('interval')),days=String(fd.get('days')).split(',').map(x=>Number(x.trim()));
 if(!validSchedDate(start))throw Error('Select a valid first payment date.');
 if(!['once','dates','flexible'].includes(frequency)&&!(amount>0))throw Error('Enter a positive payment amount.');
 if(frequency==='custom'&&(!Number.isInteger(interval)||interval<1||interval>365))throw Error('Interval must be 1–365 days.');
 if(frequency==='twice_monthly'&&(days.length!==2||new Set(days).size!==2||days.some(x=>!Number.isInteger(x)||x<1||x>31)))throw Error('Enter two different days from 1 to 31.');
 const dates=String(fd.get('dates')||'').split(/\n/).filter(x=>x.trim()).map(x=>{const [date,a]=x.split(',').map(x=>x.trim());return {date,amount:Number(a)};});
 if(frequency==='dates'&&(!dates.length||dates.some(x=>!validSchedDate(x.date)||x.date<start||!(x.amount>0)||!Number.isFinite(x.amount))))throw Error('Enter valid dates on or after the first date and positive amounts.');
 const change_date=fd.get('change_date')||null,raw=fd.get('change_amount'),change_amount=raw===''?null:Number(raw);
 if(!!change_date!==(change_amount!==null)||change_date&&(!validSchedDate(change_date)||change_date<start||!(change_amount>0)))throw Error('Enter both a valid change date and positive new amount, or leave both blank.');
 const move_date=fd.get('move_date')||null,move_to=fd.get('move_to')||null;
 if(!!move_date!==!!move_to||move_date&&(!validSchedDate(move_date)||!validSchedDate(move_to)||move_date<start||move_to<move_date))throw Error('Enter both move dates; the new date cannot be earlier.');
 const payment_schedule={frequency,start,amount:frequency==='once'?(amount||Number(d.balance)):amount,interval:frequency==='custom'?interval:3,days:frequency==='twice_monthly'?days:[15,31],dates:frequency==='dates'?dates:[],change_date,change_amount,move_date,move_to};
 await upd('debts',id,{payment_schedule,monthly_payment:P.scheduleMonthly({...d,payment_schedule},ctx.st.settings)});
 await ctx.reload();toast('Schedule saved');
 });
 const sync=()=>{form.querySelector('#schedule-details').hidden=form.querySelector('[name=frequency]').value==='legacy';};form.addEventListener('change',sync);sync();
}
export function forecastIncomeForm(){
 const q=ctx.st.settings.forecast_income||{},est=P.estimateAnnualBonus(ctx.st.data);
 openModal('Expected income','<p class="muted">Forecast only; nothing is deposited to wallets.</p>'+
 field('Annual 13th-month estimate (net ₱)',num('annual',q.annual??est),'Editable estimate; zero disables it.')+
 field('Expected payout month (1–12)',num('month',q.month||12,'step="1" max="12"'))+
 field('Expected payout day (1–31)',num('day',q.day||15,'step="1" max="31"'))+
 field('Other expected income','<textarea name="income" rows="5" placeholder="YYYY-MM-DD, amount, description">'+esc((q.extra||[]).map(x=>x.date+', '+x.amount+', '+x.label).join('\n'))+'</textarea>','One line per income. Remove when received, or record an income transaction with the same date, amount and description.'),async fd=>{
 const annual=Number(fd.get('annual'))||0,month=Number(fd.get('month')),day=Number(fd.get('day'));
 if(annual<0||!Number.isInteger(month)||month<1||month>12||!Number.isInteger(day)||day<1||day>31)throw Error('Check amount and payout date.');
 const extra=String(fd.get('income')||'').split(/\n/).filter(x=>x.trim()).map(line=>{const [date,a,...rest]=line.split(',').map(x=>x.trim());return {date,amount:Number(a),label:rest.join(', ').trim()};});
 if(extra.some(x=>!validSchedDate(x.date)||!(x.amount>0)||!Number.isFinite(x.amount)||!x.label))throw Error('Each entry needs date, positive amount and description.');
 await upd('settings',ctx.userId,{forecast_income:{...q,annual,month,day,extra}},'user_id');await ctx.reload();toast('Expected income saved');
 });
}


export function recoveryPlanForm(){
 const q=ctx.st.settings.forecast_income||{},plan=q.recovery_plan||{},loans=ctx.st.data.debts.filter(d=>!P.isSalary(d));
 const existing=plan.overrides||[];
 const body='<p class="muted">Saved planning assumptions only. No wallet deposits, payment reversals, or edits to actual debts. Select a debt and enter its hypothetical remaining balance and repayment terms. An override stops if the actual debt changes.</p>'+
 toggle('enabled','Use saved recovery plan',plan.enabled!==false)+
 Array.from({length:6},(_,i)=>{
 const o=existing[i]||{};
 return '<fieldset class="group"><legend>Scenario debt '+(i+1)+'</legend>'+
 field('Debt',select('debt'+i,[['','None'],...loans.map(d=>[d.id,d.title+' · '+money(d.balance)+' ('+d.status+')'])],o.id||''))+
 '<div class="two">'+field('New remaining balance',num('balance'+i,o.balance??''))+field('Amount per payment',num('amount'+i,o.amount??''))+'</div>'+
 '<div class="two">'+field('Frequency',select('freq'+i,[['monthly','Monthly'],['twice_monthly','15th and month end'],['weekly','Weekly'],['once','One time']],o.frequency||'monthly'))+field('First unpaid date',dateInput('start'+i,o.start||today()))+'</div>'+
 '<div class="two">'+field('Expected cash refund',num('refund'+i,o.refund??''))+field('Expected refund date',dateInput('refund_date'+i,o.refund_date||today()))+'</div></fieldset>';
 }).join('');
 openModal('Saved recovery plan',body,async fd=>{
 const overrides=[],seen=new Set();
 for(let i=0;i<6;i++){
 const id=fd.get('debt'+i);if(!id)continue;
 const d=loans.find(x=>x.id===id),balance=Number(fd.get('balance'+i)),amount=Number(fd.get('amount'+i)),start=fd.get('start'+i),refund=Number(fd.get('refund'+i))||0,refund_date=fd.get('refund_date'+i),frequency=fd.get('freq'+i);
 if(!d||seen.has(id)||!(balance>0)||!(amount>0)||!validSchedDate(start)||refund<0||refund>balance||(refund&&!validSchedDate(refund_date)))throw Error('Use each debt once and enter valid balance, payment and dates. Refund cannot exceed planned balance.');
 seen.add(id);
 overrides.push({id,expected_status:d.status,expected_balance:Number(d.balance),expected_monthly:Number(d.monthly_payment),balance,amount,start,frequency,refund,refund_date});
 }
 await upd('settings',ctx.userId,{forecast_income:{...q,recovery_plan:{enabled:fd.has('enabled'),overrides}}},'user_id');await ctx.reload();toast('Recovery plan saved');
 });
}
