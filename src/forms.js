// Add and edit forms (modals). Each saves to Supabase and then reloads.
import { esc, money, peso, openModal, field, num, text, dateInput, select, chips, toggle, n, s, toast } from './ui.js';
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
export function debtForm(id) {
  const x = ctx.st.data.debts.find((d) => d.id === id) || { kind: 'installment', priority: 'normal' };
  const payee = ctx.st.data.payees.find((p) => p.id === x.payee_id);
  const known = ctx.st.data.payees.filter((p) => p.kind !== 'provider').map((p) => p.name);
  const quick = [...new Set([...PAYEE_PRESETS.bnpl.slice(0, 4), ...known])].slice(0, 10);
  const ml = P.monthsLeft(x);
  const body = `
    <fieldset class="group"><legend>Who do you owe?</legend>
      <div class="chips" id="payee-quick">${quick.map((q) => `<button type="button" class="chip-btn ${payee?.name === q ? 'on' : ''}" data-payee="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <div class="two">${field('Name', text('payee', payee?.name || '', 'list="payee-list" required placeholder="Atome, BPI card, Tita Lorna"'))}
      ${field('Type', select('payee_kind', [['bnpl', 'Pay later / lending app'], ['credit_card', 'Credit card'], ['lender', 'Bank or lender'], ['person', 'Person'], ['other', 'Other']], payee?.kind || 'bnpl'))}</div>
      <datalist id="payee-list">${[...new Set([...PAYEE_PRESETS.bnpl, ...known])].map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
    </fieldset>
    ${field('What for?', text('title', x.title || '', 'required placeholder="Phone, groceries, cash loan"'))}
    <fieldset class="group"><legend>Kind</legend>${chips('kind', [['installment', 'Installment (fixed monthly)'], ['revolving', 'Credit card'], ['personal', 'Personal / no interest']], x.kind)}</fieldset>
    <div class="k k-installment">
      <div class="two">${field('Monthly payment', num('i_monthly', x.monthly_payment || ''))}${field('Months left', num('i_months', ml || '', 'step="1"'))}</div>
      <p class="hint" id="i-total"></p>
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
    ${field('Due day of the month', num('due_day', x.due_day || '', 'step="1" min="1" max="31"'))}
    <fieldset class="group"><legend>Renewal</legend>
      ${toggle('can_renew', 'The lender lets me renew or extend (pay a fee, move the due date)', x.can_renew)}
      <div class="two" id="renew-fields">${field('Renewal fee', num('renew_fee', x.renew_fee || ''))}${field('Moves the due date by (days)', num('renew_days', x.renew_days || 30, 'step="1" min="1" max="365"'))}</div>
    </fieldset>
    ${priorityBlock(x, 'debt')}`;
  const form = openModal(id ? 'Edit debt' : 'New debt', body, async (fd) => {
    const kind = fd.get('kind');
    const row = { title: s(fd, 'title'), kind, due_day: n(fd, 'due_day'), priority: fd.get('priority'),
      late_fee: n(fd, 'late_fee') || 0, has_cutoff: fd.has('has_cutoff'), has_collection: fd.has('has_collection'), affects_credit: fd.has('affects_credit'),
      can_renew: fd.has('can_renew'), renew_fee: fd.has('can_renew') ? n(fd, 'renew_fee') || 0 : 0, renew_days: fd.has('can_renew') ? n(fd, 'renew_days') : null };
    if (!row.title) throw new Error('Add what the debt is for.');
    if (row.due_day != null && (row.due_day < 1 || row.due_day > 31)) throw new Error('Due day must be 1 to 31.');
    if (kind === 'installment') {
      const m = n(fd, 'i_monthly'), k = n(fd, 'i_months');
      if (!(m > 0 && k > 0)) throw new Error('Enter the monthly payment and how many months are left.');
      Object.assign(row, { monthly_payment: m, balance: Math.round(m * k * 100) / 100, amount_received: n(fd, 'amount_received'),
        term_months: n(fd, 'term_months'), apr: null, early_discount: { yes: true, no: false }[fd.get('early_discount')] ?? null });
    } else {
      const b = n(fd, 'balance');
      if (!(b > 0)) throw new Error('Enter the balance owed.');
      Object.assign(row, { balance: b, monthly_payment: n(fd, 'monthly') || 0, apr: n(fd, 'apr'), amount_received: null, term_months: null, early_discount: null });
    }
    row.payee_id = await payeeId(s(fd, 'payee'), fd.get('payee_kind'));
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
  const showKind = () => {
    const k = form.querySelector('input[name=kind]:checked').value;
    form.querySelectorAll('.k').forEach((el) => { el.hidden = !el.classList.contains(`k-${k}`); });
  };
  const calc = () => {
    const fd = new FormData(form);
    const m = n(fd, 'i_monthly'), k = n(fd, 'i_months'), r = n(fd, 'amount_received'), t = n(fd, 'term_months');
    form.querySelector('#i-total').textContent = m && k ? `Balance: ${money(m * k)} (${money(m)} × ${k})` : '';
    const rate = P.impliedMonthlyRate(r, m, t);
    const flat = P.flatMonthlyRate(r, m, t);
    form.querySelector('#i-rate').innerHTML = rate == null ? '' : rate === 0 ? 'No interest: you pay back what you received.'
      : `Total to pay ${money(m * t)} for ${money(r)} received. Real interest <b>~${(rate * 100).toFixed(1)}% a month</b> (~${Math.round(((1 + rate) ** 12 - 1) * 100)}% a year). Lenders would quote it as ${(flat * 100).toFixed(2)}% a month.`;
  };
  const renewSync = () => { form.querySelector('#renew-fields').hidden = !form.querySelector('[name=can_renew]').checked; };
  form.addEventListener('change', () => { showKind(); renewSync(); }); form.addEventListener('input', calc); renewSync();
  form.querySelectorAll('[data-payee]').forEach((b) => b.addEventListener('click', () => {
    form.querySelector('[name=payee]').value = b.dataset.payee;
    const p = ctx.st.data.payees.find((x) => x.name === b.dataset.payee);
    form.querySelector('[name=payee_kind]').value = p?.kind || (PAYEE_PRESETS.bnpl.includes(b.dataset.payee) ? 'bnpl' : 'other');
    form.querySelectorAll('[data-payee]').forEach((o) => o.classList.toggle('on', o === b));
  }));
  showKind(); calc();
  wirePriority(form, () => form.querySelector('input[name=kind]:checked').value);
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
  const amt = amount || P.minPayment(d) || '';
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
    ${field('Provider', text('payee', payee?.name || '', 'list="prov-list" placeholder="Meralco, PLDT…"'))}</div>
    <datalist id="prov-list"></datalist>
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
  const sync = () => {
    form.querySelector('#prov-list').innerHTML = (PAYEE_PRESETS.provider[cat.value] || []).map((p) => `<option value="${esc(p)}">`).join('');
    const t = form.querySelector('[name=title]');
    if (!t.value || BILL_CATS.some(([, l]) => l === t.value)) t.value = BILL_CATS.find(([v]) => v === cat.value)[1];
    if (!id && ['electricity', 'water'].includes(cat.value)) form.querySelector('[name=variable]').checked = true;
  };
  cat.addEventListener('change', sync); if (!id) sync(); else form.querySelector('#prov-list').innerHTML = (PAYEE_PRESETS.provider[cat.value] || []).map((p) => `<option value="${esc(p)}">`).join('');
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
export function txForm(id) {
  const x = ctx.st.data.txs.find((t) => t.id === id) || { kind: 'expense', category: 'food', occurred_on: today(), wallet_id: defaultWallet() };
  if (x.kind === 'bill') return payBillEdit(x);
  const st = ctx.st;
  const monthGiven = st.data.txs.filter((t) => t.kind === 'family_out' && t.occurred_on.slice(0, 7) === today().slice(0, 7) && t.id !== id)
    .reduce((a, t) => a + Number(t.amount), 0);
  const body = `
    ${chips('kind', [['expense', 'Expense'], ['family_out', 'Gave to family'], ['family_in', 'Help received'], ['income', 'Other income']], x.kind)}
    ${field('Amount', num('amount', x.amount || '', 'required class="big-input" placeholder="0"'))}
    <div class="k k-expense">${chips('category', CATS, x.category)}</div>
    <div class="k k-family_out"><p class="suggest" id="fam-room"></p></div>
    <div class="k k-family_in"><p class="hint">Help is never counted ahead of time. After you save, the app suggests where it should go.</p></div>
    <div class="two">${field('Wallet', select('wallet_id', walletOpts(), x.wallet_id || ''))}${field('Date', dateInput('occurred_on', x.occurred_on))}</div>
    ${field('Note (optional)', text('note', x.note || '', 'placeholder="Lunch, jeep, gift for Nanay"'))}`;
  const form = openModal(id ? 'Edit entry' : 'Add', body, async (fd) => {
    const kind = fd.get('kind');
    const row = { kind, amount: n(fd, 'amount'), category: kind === 'expense' ? fd.get('category') || 'other' : kind,
      wallet_id: s(fd, 'wallet_id'), occurred_on: fd.get('occurred_on') || today(), note: s(fd, 'note') };
    if (!(row.amount > 0)) throw new Error('Enter an amount.');
    if (id) await upd('transactions', id, row); else await ins('transactions', row);
    await ctx.reload();
    if (!id && kind === 'family_in') return suggestHelp(row.amount);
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

// ---------- Payday received ----------
export function receivePayForm() {
  const st = ctx.st;
  openModal('Salary received', `
    <p class="muted">Payday ${esc(P.parseYmd(P.ymd(st.period.start)).toLocaleDateString('en-PH', { month: 'long', day: 'numeric' }))}. Saving this locks in the plan so you can compare it with what you actually pay.</p>
    <div class="two">${field('Amount received', num('received', st.settings.pay_amount, 'required'))}${field('Into', select('wallet_id', walletOpts(), st.data.wallets.find((w) => w.kind === 'bank')?.id || ''))}</div>`, async (fd) => {
    const received = n(fd, 'received');
    if (!(received >= 0)) throw new Error('Enter the amount received.');
    const pd = await ins('paydays', { pay_date: P.ymd(st.period.start), expected: st.settings.pay_amount, received, wallet_id: s(fd, 'wallet_id') });
    await insMany('payday_allocations', st.payday.lines.map((l) => ({ payday_id: pd.id, kind: l.kind, ref_id: l.ref || null, label: l.label, planned: l.amount })));
    await ctx.reload(); toast('Payday recorded. Every peso has a job.');
  });
}

// ---------- Settings ----------
export function payForm() {
  const s0 = ctx.st.settings;
  const em = ctx.st.data.goals.find((g) => g.kind === 'emergency');
  const days = s0.pay_days || [15, 31];
  openModal('Pay and budget', `
    ${field('Salary each payday', num('pay_amount', s0.pay_amount || '', 'required'), 'Take-home, after deductions')}
    <div class="two">${field('First payday', num('pd1', days[0] ?? 15, 'step="1" min="1" max="31"'))}${field('Second payday', num('pd2', days[1] ?? 31, 'step="1" min="1" max="31"'), '31 = last day of the month')}</div>
    ${field('If payday is on a weekend', select('weekend_rule', [['before', 'Paid the Friday before'], ['after', 'Paid the Monday after'], ['none', 'Same day']], s0.weekend_rule))}
    <div class="two">${field('Daily spending estimate', num('daily_budget', s0.daily_budget), 'Food, fare, everyday. After 2 weeks of logs the app uses your real average.')}
    ${field('Family limit per month', num('family_limit', s0.family_limit), 'Most you plan to give')}</div>
    <div class="two">${field('Emergency buffer goal', num('buffer', em?.target_amount ?? s0.buffer_goal))}${field('Debt-free target', dateInput('target_date', s0.target_date))}</div>
    ${field('Remind me before due dates', select('notify_days_before', [[0, 'On the day'], [1, '1 day before'], [2, '2 days before'], [3, '3 days before']], s0.notify_days_before))}`, async (fd) => {
    const pd = [n(fd, 'pd1'), n(fd, 'pd2')].filter((x) => x >= 1 && x <= 31);
    if (!pd.length) throw new Error('Enter at least one payday (1 to 31).');
    await upd('settings', ctx.userId, { pay_amount: n(fd, 'pay_amount') || 0, pay_days: [...new Set(pd)].sort((a, b) => a - b), weekend_rule: fd.get('weekend_rule'),
      daily_budget: n(fd, 'daily_budget') || 0, family_limit: n(fd, 'family_limit') || 0, buffer_goal: n(fd, 'buffer') || 0,
      target_date: fd.get('target_date') || '2027-12-31', notify_days_before: n(fd, 'notify_days_before') ?? 1, onboarded: true }, 'user_id');
    if (em) await upd('goals', em.id, { target_amount: n(fd, 'buffer') || 0 });
    const df = ctx.st.data.goals.find((g) => g.kind === 'debt_free');
    if (df) await upd('goals', df.id, { target_date: fd.get('target_date') || '2027-12-31' });
    await ctx.reload(); toast('Saved');
  });
}

export function goalForm(id) {
  const g = ctx.st.data.goals.find((x) => x.id === id);
  openModal(g.title, `${field('Saved so far', num('current_amount', g.current_amount))}${field('Goal', num('target_amount', g.target_amount || ''))}`, async (fd) => {
    const cur = n(fd, 'current_amount') || 0, tgt = n(fd, 'target_amount');
    await upd('goals', id, { current_amount: cur, target_amount: tgt, done_at: tgt && cur >= tgt ? today() : null });
    await ctx.reload(); toast('Saved');
  });
}

export function walletForm(id) {
  const w = ctx.st.data.wallets.find((x) => x.id === id) || { kind: 'ewallet', balance: 0 };
  openModal(id ? 'Edit wallet' : 'New wallet', `
    <div class="two">${field('Name', text('name', w.name || '', 'required placeholder="GCash"'))}${field('Type', select('kind', [['cash', 'Cash'], ['ewallet', 'E-wallet'], ['bank', 'Bank'], ['other', 'Other']], w.kind))}</div>
    ${field('Current balance', num('balance', w.balance, 'min=""'), 'Set it to what the app shows. Payments and expenses update it after that.')}
    ${id ? toggle('archived', 'Hide this wallet', w.archived) : ''}`, async (fd) => {
    const row = { name: s(fd, 'name'), kind: fd.get('kind'), balance: n(fd, 'balance') || 0, archived: fd.has('archived') };
    if (!row.name) throw new Error('Add a name.');
    if (id) await upd('wallets', id, row); else await ins('wallets', row);
    await ctx.reload(); toast('Saved');
  });
}

export function payeeForm(id) {
  const p = ctx.st.data.payees.find((x) => x.id === id);
  const used = ctx.st.data.debts.some((d) => d.payee_id === id) || ctx.st.data.bills.some((b) => b.payee_id === id);
  openModal('Edit payee', `${field('Name', text('name', p.name, 'required'))}
    ${field('Type', select('kind', [['bnpl', 'Pay later / lending app'], ['credit_card', 'Credit card'], ['lender', 'Bank or lender'], ['person', 'Person'], ['provider', 'Bill provider'], ['other', 'Other']], p.kind))}`,
  async (fd) => { await upd('payees', id, { name: s(fd, 'name'), kind: fd.get('kind') }); await ctx.reload(); toast('Saved'); },
  used ? {} : { danger: { label: 'Delete', run: () => confirmDelete('payees', id, p.name) } });
}
