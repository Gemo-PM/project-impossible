-- Project Impossible: personal finance schema.
-- Every table is private to its owner through row level security.

create schema if not exists impossible;
grant usage on schema impossible to authenticated, service_role;

-- ---------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------
create or replace function impossible.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------
create table impossible.settings (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  display_name text,
  pay_amount numeric(12,2) not null default 0 check (pay_amount >= 0),
  pay_days smallint[] not null default '{15,31}',
  weekend_rule text not null default 'before' check (weekend_rule in ('before','after','none')),
  daily_budget numeric(12,2) not null default 250 check (daily_budget >= 0),
  family_limit numeric(12,2) not null default 0 check (family_limit >= 0),
  buffer_goal numeric(12,2) not null default 5000 check (buffer_goal >= 0),
  target_date date not null default '2027-12-31',
  strategy text not null default 'auto' check (strategy in ('auto','avalanche','snowball','cashflow','custom')),
  notify_days_before smallint not null default 1 check (notify_days_before between 0 and 7),
  onboarded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table impossible.wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 60),
  kind text not null default 'cash' check (kind in ('cash','ewallet','bank','other')),
  balance numeric(12,2) not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table impossible.payees (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 80),
  kind text not null default 'other' check (kind in ('bnpl','credit_card','lender','person','provider','other')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

create table impossible.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  payee_id uuid references impossible.payees on delete set null,
  title text not null check (length(title) between 1 and 80),
  kind text not null default 'installment' check (kind in ('installment','revolving','personal')),
  original_amount numeric(12,2) not null default 0 check (original_amount >= 0),
  balance numeric(12,2) not null default 0 check (balance >= 0),
  monthly_payment numeric(12,2) not null default 0 check (monthly_payment >= 0),
  amount_received numeric(12,2) check (amount_received >= 0),
  term_months smallint check (term_months between 1 and 600),
  apr numeric(7,3) check (apr >= 0),
  early_discount boolean,
  due_day smallint check (due_day between 1 and 31),
  priority text not null default 'normal' check (priority in ('critical','high','normal','low')),
  rank integer not null default 0,
  late_fee numeric(12,2) not null default 0 check (late_fee >= 0),
  has_cutoff boolean not null default false,
  has_collection boolean not null default false,
  affects_credit boolean not null default false,
  pinned boolean not null default false,
  status text not null default 'active' check (status in ('active','on_hold','paid')),
  hold_reason text,
  review_rule text check (review_rule in ('date','after_active','three_months')),
  review_on date,
  paid_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table impossible.bills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  payee_id uuid references impossible.payees on delete set null,
  title text not null check (length(title) between 1 and 80),
  category text not null default 'other' check (category in ('electricity','water','internet','rent','phone','streaming','insurance','other')),
  amount numeric(12,2) not null default 0 check (amount >= 0),
  variable boolean not null default false,
  due_day smallint not null default 1 check (due_day between 1 and 31),
  priority text not null default 'normal' check (priority in ('critical','high','normal','low')),
  rank integer not null default 0,
  late_fee numeric(12,2) not null default 0 check (late_fee >= 0),
  has_cutoff boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table impossible.paydays (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  pay_date date not null,
  expected numeric(12,2) not null default 0 check (expected >= 0),
  received numeric(12,2) not null default 0 check (received >= 0),
  wallet_id uuid references impossible.wallets on delete set null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, pay_date)
);

create table impossible.payday_allocations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  payday_id uuid not null references impossible.paydays on delete cascade,
  kind text not null check (kind in ('bill','debt','daily','buffer','extra','family','other')),
  ref_id uuid,
  label text not null,
  planned numeric(12,2) not null default 0 check (planned >= 0),
  actual numeric(12,2) not null default 0 check (actual >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table impossible.debt_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  debt_id uuid not null references impossible.debts on delete cascade,
  wallet_id uuid references impossible.wallets on delete set null,
  payday_id uuid references impossible.paydays on delete set null,
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null default (now() at time zone 'Asia/Manila')::date,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table impossible.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null default 'expense' check (kind in ('expense','income','family_in','family_out','bill')),
  amount numeric(12,2) not null check (amount > 0),
  category text not null default 'other' check (length(category) between 1 and 40),
  wallet_id uuid references impossible.wallets on delete set null,
  bill_id uuid references impossible.bills on delete set null,
  payday_id uuid references impossible.paydays on delete set null,
  note text,
  occurred_on date not null default (now() at time zone 'Asia/Manila')::date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table impossible.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null check (length(title) between 1 and 80),
  kind text not null default 'custom' check (kind in ('debt_free','emergency','days_ahead','custom')),
  target_amount numeric(12,2) check (target_amount >= 0),
  current_amount numeric(12,2) not null default 0 check (current_amount >= 0),
  target_date date,
  done_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table impossible.monthly_snapshots (
  user_id uuid not null references auth.users on delete cascade,
  month date not null,
  total_debt numeric(12,2) not null default 0,
  on_hold_debt numeric(12,2) not null default 0,
  income numeric(12,2) not null default 0,
  spending numeric(12,2) not null default 0,
  bills_paid numeric(12,2) not null default 0,
  debt_paid numeric(12,2) not null default 0,
  family_in numeric(12,2) not null default 0,
  family_out numeric(12,2) not null default 0,
  by_category jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, month)
);

create table impossible.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  key text not null,
  kind text not null default 'info' check (kind in ('due','payday','budget','review','win','info')),
  title text not null,
  body text,
  due_on date,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, key)
);

create table impossible.audit_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  table_name text not null,
  row_id text,
  action text not null check (action in ('insert','update','delete')),
  old_data jsonb,
  new_data jsonb,
  at timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------
create index on impossible.wallets (user_id);
create index on impossible.payees (user_id);
create index on impossible.debts (user_id, status);
create index on impossible.debts (payee_id);
create index on impossible.bills (user_id);
create index on impossible.bills (payee_id);
create index on impossible.paydays (wallet_id);
create index on impossible.payday_allocations (user_id);
create index on impossible.payday_allocations (payday_id);
create index on impossible.debt_payments (user_id, paid_on);
create index on impossible.debt_payments (debt_id);
create index on impossible.debt_payments (wallet_id);
create index on impossible.debt_payments (payday_id);
create index on impossible.transactions (user_id, occurred_on);
create index on impossible.transactions (wallet_id);
create index on impossible.transactions (bill_id);
create index on impossible.transactions (payday_id);
create index on impossible.goals (user_id);
create index on impossible.notifications (user_id, read_at);
create index on impossible.audit_log (user_id, at desc);

-- ---------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['settings','wallets','payees','debts','bills','paydays',
                           'payday_allocations','debt_payments','transactions','goals']
  loop
    execute format('create trigger touch before update on impossible.%I
                    for each row execute function impossible.touch_updated_at()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------
-- Wallet balances follow money in and out
-- ---------------------------------------------------------------
create or replace function impossible.wallet_add(w uuid, delta numeric)
returns void language sql set search_path = '' as $$
  update impossible.wallets set balance = balance + delta
  where id = w and user_id = (select auth.uid());
$$;

create or replace function impossible.tx_wallet_sync()
returns trigger language plpgsql set search_path = '' as $$
declare sign_old int; sign_new int;
begin
  if tg_op in ('UPDATE','DELETE') and old.wallet_id is not null then
    sign_old := case when old.kind in ('income','family_in') then 1 else -1 end;
    perform impossible.wallet_add(old.wallet_id, -sign_old * old.amount);
  end if;
  if tg_op in ('INSERT','UPDATE') and new.wallet_id is not null then
    sign_new := case when new.kind in ('income','family_in') then 1 else -1 end;
    perform impossible.wallet_add(new.wallet_id, sign_new * new.amount);
  end if;
  return coalesce(new, old);
end $$;
create trigger wallet_sync after insert or update or delete on impossible.transactions
  for each row execute function impossible.tx_wallet_sync();

create or replace function impossible.payday_wallet_sync()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op in ('UPDATE','DELETE') and old.wallet_id is not null then
    perform impossible.wallet_add(old.wallet_id, -old.received);
  end if;
  if tg_op in ('INSERT','UPDATE') and new.wallet_id is not null then
    perform impossible.wallet_add(new.wallet_id, new.received);
  end if;
  return coalesce(new, old);
end $$;
create trigger wallet_sync after insert or update or delete on impossible.paydays
  for each row execute function impossible.payday_wallet_sync();

-- ---------------------------------------------------------------
-- Debt balance follows payments; paid off at zero
-- ---------------------------------------------------------------
create or replace function impossible.debt_payment_sync()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op in ('UPDATE','DELETE') then
    update impossible.debts
       set balance = balance + old.amount,
           status = case when status = 'paid' then 'active' else status end,
           paid_at = null
     where id = old.debt_id and user_id = (select auth.uid());
    if old.wallet_id is not null then
      perform impossible.wallet_add(old.wallet_id, old.amount);
    end if;
  end if;
  if tg_op in ('INSERT','UPDATE') then
    update impossible.debts
       set balance = greatest(balance - new.amount, 0),
           status = case when balance - new.amount <= 0 then 'paid' else status end,
           paid_at = case when balance - new.amount <= 0 then new.paid_on else paid_at end
     where id = new.debt_id and user_id = (select auth.uid());
    if new.wallet_id is not null then
      perform impossible.wallet_add(new.wallet_id, -new.amount);
    end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger balance_sync after insert or update or delete on impossible.debt_payments
  for each row execute function impossible.debt_payment_sync();

-- ---------------------------------------------------------------
-- Audit log: every change, written by the database, read-only to the user
-- ---------------------------------------------------------------
create or replace function impossible.audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare uid uuid := coalesce((select auth.uid()), (coalesce(new, old)).user_id);
begin
  insert into impossible.audit_log (user_id, table_name, row_id, action, old_data, new_data)
  values (uid, tg_table_name,
          coalesce(to_jsonb(new)->>'id', to_jsonb(old)->>'id', to_jsonb(new)->>'user_id'),
          lower(tg_op),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
revoke execute on function impossible.audit() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['settings','wallets','payees','debts','bills','paydays',
                           'payday_allocations','debt_payments','transactions','goals']
  loop
    execute format('create trigger audit after insert or update or delete on impossible.%I
                    for each row execute function impossible.audit()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['settings','wallets','payees','debts','bills','paydays',
                           'payday_allocations','debt_payments','transactions','goals',
                           'notifications']
  loop
    execute format('alter table impossible.%I enable row level security', t);
    execute format('create policy own_rows on impossible.%I for all to authenticated
                    using (user_id = (select auth.uid()))
                    with check (user_id = (select auth.uid()))', t);
    execute format('grant select, insert, update, delete on impossible.%I to authenticated', t);
  end loop;
end $$;

alter table impossible.monthly_snapshots enable row level security;
create policy own_rows on impossible.monthly_snapshots for select to authenticated
  using (user_id = (select auth.uid()));
grant select on impossible.monthly_snapshots to authenticated;

alter table impossible.audit_log enable row level security;
create policy own_rows on impossible.audit_log for select to authenticated
  using (user_id = (select auth.uid()));
grant select on impossible.audit_log to authenticated;

grant all on all tables in schema impossible to service_role;

-- ---------------------------------------------------------------
-- Dashboard views (run as the viewer, so RLS applies)
-- ---------------------------------------------------------------
create view impossible.v_month_spending with (security_invoker = true) as
  select user_id, date_trunc('month', occurred_on)::date as month, kind, category,
         sum(amount) as total, count(*) as entries
  from impossible.transactions
  group by 1, 2, 3, 4;

create view impossible.v_debt_progress with (security_invoker = true) as
  select d.id, d.user_id, d.title, d.status, d.priority, p.name as payee, p.kind as payee_kind,
         d.original_amount, d.balance,
         case when d.original_amount > 0
              then round(100 * (1 - d.balance / d.original_amount), 1) else 0 end as pct_paid,
         (select max(paid_on) from impossible.debt_payments x where x.debt_id = d.id) as last_paid
  from impossible.debts d left join impossible.payees p on p.id = d.payee_id;

grant select on impossible.v_month_spending, impossible.v_debt_progress to authenticated;

-- ---------------------------------------------------------------
-- New user: settings, wallets and goals ready on first sign-in
-- ---------------------------------------------------------------
create or replace function impossible.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into impossible.settings (user_id) values (new.id) on conflict do nothing;
  insert into impossible.wallets (user_id, name, kind) values
    (new.id, 'Cash', 'cash'), (new.id, 'GCash', 'ewallet'),
    (new.id, 'Maya', 'ewallet'), (new.id, 'Bank', 'bank');
  insert into impossible.goals (user_id, title, kind, target_amount, target_date) values
    (new.id, 'Debt-free', 'debt_free', null, '2027-12-31'),
    (new.id, 'Emergency buffer', 'emergency', 5000, null);
  return new;
end $$;
revoke execute on function impossible.handle_new_user() from public, anon, authenticated;

create trigger impossible_new_user after insert on auth.users
  for each row execute function impossible.handle_new_user();

-- ---------------------------------------------------------------
-- Month-end snapshots (pg_cron), Philippine time
-- ---------------------------------------------------------------
create or replace function impossible.take_snapshots(for_month date default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare m date := coalesce(for_month, date_trunc('month', (now() at time zone 'Asia/Manila'))::date);
        m_end date := (m + interval '1 month')::date;
        cnt integer;
begin
  insert into impossible.monthly_snapshots as s
    (user_id, month, total_debt, on_hold_debt, income, spending, bills_paid, debt_paid,
     family_in, family_out, by_category)
  select st.user_id, m,
    coalesce((select sum(balance) from impossible.debts d where d.user_id = st.user_id and d.status = 'active'), 0),
    coalesce((select sum(balance) from impossible.debts d where d.user_id = st.user_id and d.status = 'on_hold'), 0),
    coalesce((select sum(received) from impossible.paydays p where p.user_id = st.user_id and p.pay_date >= m and p.pay_date < m_end), 0)
      + coalesce((select sum(amount) from impossible.transactions t where t.user_id = st.user_id and t.kind = 'income' and t.occurred_on >= m and t.occurred_on < m_end), 0),
    coalesce((select sum(amount) from impossible.transactions t where t.user_id = st.user_id and t.kind = 'expense' and t.occurred_on >= m and t.occurred_on < m_end), 0),
    coalesce((select sum(amount) from impossible.transactions t where t.user_id = st.user_id and t.kind = 'bill' and t.occurred_on >= m and t.occurred_on < m_end), 0),
    coalesce((select sum(amount) from impossible.debt_payments x where x.user_id = st.user_id and x.paid_on >= m and x.paid_on < m_end), 0),
    coalesce((select sum(amount) from impossible.transactions t where t.user_id = st.user_id and t.kind = 'family_in' and t.occurred_on >= m and t.occurred_on < m_end), 0),
    coalesce((select sum(amount) from impossible.transactions t where t.user_id = st.user_id and t.kind = 'family_out' and t.occurred_on >= m and t.occurred_on < m_end), 0),
    coalesce((select jsonb_object_agg(category, total) from (
       select category, sum(amount) total from impossible.transactions t
       where t.user_id = st.user_id and t.kind in ('expense','family_out') and t.occurred_on >= m and t.occurred_on < m_end
       group by category) c), '{}'::jsonb)
  from impossible.settings st
  on conflict (user_id, month) do update set
    total_debt = excluded.total_debt, on_hold_debt = excluded.on_hold_debt,
    income = excluded.income, spending = excluded.spending, bills_paid = excluded.bills_paid,
    debt_paid = excluded.debt_paid, family_in = excluded.family_in,
    family_out = excluded.family_out, by_category = excluded.by_category, created_at = now();
  get diagnostics cnt = row_count;
  return cnt;
end $$;
revoke execute on function impossible.take_snapshots(date) from public, anon, authenticated;
