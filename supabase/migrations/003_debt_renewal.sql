alter table impossible.debts
  add column can_renew boolean not null default false,
  add column renew_fee numeric(12,2) not null default 0 check (renew_fee >= 0),
  add column renew_days smallint check (renew_days between 1 and 365);
comment on column impossible.debts.can_renew is 'Lender allows renewing/extending: pay a fee now, move the due date.';
