-- Deleting an account failed: the audit trigger tried to log rows for a user that was already gone.
create or replace function impossible.audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare uid uuid := coalesce((select auth.uid()), (coalesce(new, old)).user_id);
begin
  -- When the whole account is being deleted, there is nobody left to keep a log for.
  if not exists (select 1 from auth.users where id = uid) then
    return coalesce(new, old);
  end if;
  insert into impossible.audit_log (user_id, table_name, row_id, action, old_data, new_data)
  values (uid, tg_table_name,
          coalesce(to_jsonb(new)->>'id', to_jsonb(old)->>'id', to_jsonb(new)->>'user_id'),
          lower(tg_op),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
revoke execute on function impossible.audit() from public, anon, authenticated;
