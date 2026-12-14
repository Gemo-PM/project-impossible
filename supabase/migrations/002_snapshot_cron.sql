create extension if not exists pg_cron;
-- 23:50 Philippine time every night (15:50 UTC): refresh this month's snapshot.
-- The last run of each month leaves that month's final numbers.
select cron.schedule('impossible-snapshots', '50 15 * * *', $$select impossible.take_snapshots()$$);
