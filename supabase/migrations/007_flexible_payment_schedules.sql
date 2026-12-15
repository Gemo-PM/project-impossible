alter table impossible.debts add column if not exists payment_schedule jsonb check (payment_schedule is null or jsonb_typeof(payment_schedule) = 'object');
alter table impossible.settings add column if not exists forecast_income jsonb check (forecast_income is null or jsonb_typeof(forecast_income) = 'object');
