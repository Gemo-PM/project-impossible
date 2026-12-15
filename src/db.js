import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { ymd, addDays } from './plan.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  db: { schema: 'impossible' },
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

const fail = (error) => { if (error) throw error; };

// Count payroll deductions up to today before loading (also done nightly by the database).
export async function applySalaryDeductions() {
  const { error } = await sb.rpc('apply_salary_deductions');
  return !error;
}

export async function loadAll() {
  await applySalaryDeductions();
  const since = ymd(addDays(new Date(), -400));
  const q = (t, f = (x) => x) => f(sb.from(t).select('*'));
  const [settings, wallets, payees, debts, bills, paydays, allocations, payments, txs, goals, snapshots, notices, payslips] =
    await Promise.all([
      q('settings', (x) => x.maybeSingle()),
      q('wallets', (x) => x.order('created_at')),
      q('payees', (x) => x.order('name')),
      q('debts', (x) => x.order('rank').order('created_at')),
      q('bills', (x) => x.order('due_day')),
      q('paydays', (x) => x.order('pay_date', { ascending: false }).limit(48)),
      q('payday_allocations', (x) => x.order('created_at')),
      q('debt_payments', (x) => x.order('paid_on', { ascending: false })),
      q('transactions', (x) => x.gte('occurred_on', since).order('occurred_on', { ascending: false }).order('created_at', { ascending: false })),
      q('goals', (x) => x.order('created_at')),
      q('monthly_snapshots', (x) => x.order('month')),
      q('notifications', (x) => x.order('created_at', { ascending: false }).limit(100)),
      q('payslips', (x) => x.order('pay_date', { ascending: false })),
    ]);
  if (payslips.error) payslips.data = []; // older database without the payslip log
  for (const r of [settings, wallets, payees, debts, bills, paydays, allocations, payments, txs, goals, snapshots, notices]) fail(r.error);
  return {
    settings: settings.data, wallets: wallets.data, payees: payees.data, debts: debts.data, bills: bills.data,
    paydays: paydays.data, allocations: allocations.data, payments: payments.data, txs: txs.data,
    goals: goals.data, snapshots: snapshots.data, notices: notices.data, payslips: payslips.data,
  };
}

export async function ins(table, row) {
  const { data, error } = await sb.from(table).insert(row).select().single();
  fail(error); return data;
}
export async function insMany(table, rows) {
  if (!rows.length) return [];
  const { data, error } = await sb.from(table).insert(rows).select();
  fail(error); return data;
}
export async function upd(table, id, patch, key = 'id') {
  const { data, error } = await sb.from(table).update(patch).eq(key, id).select().single();
  fail(error); return data;
}
export async function del(table, id) {
  const { error } = await sb.from(table).delete().eq('id', id);
  fail(error);
}
export async function upsertNotices(rows) {
  if (!rows.length) return;
  const { error } = await sb.from('notifications').upsert(rows, { onConflict: 'user_id,key', ignoreDuplicates: true });
  fail(error);
}
export async function auditLog(limit = 100) {
  const { data, error } = await sb.from('audit_log').select('*').order('at', { ascending: false }).limit(limit);
  fail(error); return data;
}
