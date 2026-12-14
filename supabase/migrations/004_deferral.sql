alter table impossible.debts add column deferred_until date;
alter table impossible.bills add column deferred_until date;
comment on column impossible.debts.deferred_until is 'This cycle''s payment was renewed or moved: skip due dates before this day.';
