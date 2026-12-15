-- 1.1.0: loans taken from salary, real take-home pay, payslip log.

-- ---------------------------------------------------------------
-- Pay before loans
-- ---------------------------------------------------------------
alter table impossible.settings
  add column gross_pay numeric(12,2) not null default 0 check (gross_pay >= 0),
  add column deduct_first numeric(12,2) not null default 0 check (deduct_first >= 0),
  add column deduct_second numeric(12,2) not null default 0 check (deduct_second >= 0);
comment on column impossible.settings.gross_pay is 'Gross pay each payday. When set, take-home = gross - tax/government - salary loans.';
comment on column impossible.settings.deduct_first is 'Tax and government deductions on the first payday of the month.';
comment on column impossible.settings.deduct_second is 'Tax and government deductions on the second payday of the month.';

-- ---------------------------------------------------------------
-- Loans deducted from salary
-- ---------------------------------------------------------------
alter table impossible.debts
  add column salary_deducted boolean not null default false,
  add column per_cutoff numeric(12,2) check (per_cutoff > 0),
  add column deducted_through date;
comment on column impossible.debts.salary_deducted is 'Paid by payroll deduction every payday; the app records each deduction itself.';
comment on column impossible.debts.deducted_through is 'Deductions up to this date are already counted in the balance.';

alter table impossible.debt_payments add column auto boolean not null default false;
create unique index debt_payments_auto_once on impossible.debt_payments (debt_id, paid_on) where auto;

-- Balance sync worked only for the signed-in user. Use the row's owner so the nightly job can record deductions too.
create or replace function impossible.debt_payment_sync()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op in ('UPDATE','DELETE') then
    update impossible.debts
       set balance = balance + old.amount,
           status = case when status = 'paid' then 'active' else status end,
           paid_at = null
     where id = old.debt_id and user_id = old.user_id;
    if old.wallet_id is not null then
      perform impossible.wallet_add(old.wallet_id, old.amount);
    end if;
  end if;
  if tg_op in ('INSERT','UPDATE') then
    update impossible.debts
       set balance = greatest(balance - new.amount, 0),
           status = case when balance - new.amount <= 0 then 'paid' else status end,
           paid_at = case when balance - new.amount <= 0 then new.paid_on else paid_at end
     where id = new.debt_id and user_id = new.user_id;
    if new.wallet_id is not null then
      perform impossible.wallet_add(new.wallet_id, -new.amount);
    end if;
  end if;
  return coalesce(new, old);
end $$;

-- Paydays between two dates (inclusive). 31 = last day of the month; weekends move by the rule.
create or replace function impossible.paydays_between(d_from date, d_to date, days smallint[], rule text)
returns setof date language plpgsql immutable set search_path = '' as $$
declare m date; dd smallint; d date;
begin
  if d_from > d_to then return; end if;
  m := date_trunc('month', d_from - 31)::date;
  while m <= d_to loop
    foreach dd in array days loop
      d := m + (least(dd, extract(day from (m + interval '1 month - 1 day'))::int) - 1);
      if rule = 'before' then
        while extract(isodow from d) >= 6 loop d := d - 1; end loop;
      elsif rule = 'after' then
        while extract(isodow from d) >= 6 loop d := d + 1; end loop;
      end if;
      if d between d_from and d_to then return next d; end if;
    end loop;
    m := (m + interval '1 month')::date;
  end loop;
end $$;

-- Record every payroll deduction from the last one counted up to today.
create or replace function impossible.apply_salary_deductions(p_user uuid default auth.uid())
returns integer language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  s record; d record; pd date; bal numeric; amt numeric;
  today date := (now() at time zone 'Asia/Manila')::date;
  cnt integer := 0;
begin
  if p_user is null or (me is not null and me <> p_user) then
    raise exception 'not allowed';
  end if;
  select pay_days, weekend_rule into s from impossible.settings where user_id = p_user;
  if not found then return 0; end if;
  for d in select * from impossible.debts
           where user_id = p_user and salary_deducted and status = 'active' and per_cutoff > 0
           for update loop
    bal := d.balance;
    for pd in select x from impossible.paydays_between(
                coalesce(d.deducted_through, (d.created_at at time zone 'Asia/Manila')::date) + 1,
                today, s.pay_days, s.weekend_rule) x order by x loop
      exit when bal <= 0;
      amt := case when bal - d.per_cutoff < 1 then bal else d.per_cutoff end; -- under ₱1 left over is rounding
      insert into impossible.debt_payments (user_id, debt_id, amount, paid_on, note, auto)
      values (p_user, d.id, amt, pd, 'Salary deduction', true)
      on conflict (debt_id, paid_on) where auto do nothing;
      if found then cnt := cnt + 1; bal := bal - amt; end if;
    end loop;
    update impossible.debts set deducted_through = today where id = d.id;
  end loop;
  return cnt;
end $$;
revoke execute on function impossible.apply_salary_deductions(uuid) from public, anon;
grant execute on function impossible.apply_salary_deductions(uuid) to authenticated;

-- Nightly, so deductions are counted even when the app is not opened (23:45 Philippine time).
select cron.schedule('impossible-salary-deductions', '45 15 * * *',
  $$select impossible.apply_salary_deductions(user_id) from impossible.settings$$);

-- ---------------------------------------------------------------
-- Payslip log (numbers only; files are never stored)
-- ---------------------------------------------------------------
create table impossible.payslips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  pay_date date not null,
  kind text not null default 'regular' check (kind in ('regular','bonus')),
  gross numeric(12,2) not null default 0 check (gross >= 0),
  tax_gov numeric(12,2) not null default 0 check (tax_gov >= 0),
  loans numeric(12,2) not null default 0 check (loans >= 0),
  late numeric(12,2) not null default 0 check (late >= 0),
  other numeric(12,2) not null default 0 check (other >= 0),
  net numeric(12,2) not null default 0,
  note text check (length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, pay_date, kind)
);
create index on impossible.payslips (user_id, pay_date desc);
create trigger touch before update on impossible.payslips for each row execute function impossible.touch_updated_at();
create trigger audit after insert or update or delete on impossible.payslips for each row execute function impossible.audit();
alter table impossible.payslips enable row level security;
create policy own_rows on impossible.payslips for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on impossible.payslips to authenticated;
grant all on impossible.payslips to service_role;
