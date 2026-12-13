create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

create or replace function private.create_trip(
  p_trip_id text,
  p_owner_token text,
  p_invite_token text,
  p_payload jsonb
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_trip_id is null or p_trip_id = ''
     or length(coalesce(p_owner_token, '')) < 64
     or length(coalesce(p_invite_token, '')) < 64
     or jsonb_typeof(p_payload) is distinct from 'object'
     or p_payload->>'id' is distinct from p_trip_id then
    raise exception 'invalid trip data';
  end if;
  insert into public.travel_trips (id, owner_token, invite_token, payload)
  values (p_trip_id, p_owner_token, p_invite_token, p_payload)
  on conflict (id) do nothing;
  return exists (
    select 1 from public.travel_trips
    where id = p_trip_id and owner_token = p_owner_token
  );
end;
$$;

create or replace function private.read_trip(
  p_trip_id text,
  p_access_token text
) returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'payload', t.payload,
    'is_owner', t.owner_token = p_access_token,
    'invite_token', case when t.owner_token = p_access_token then t.invite_token else null end,
    'updated_at', t.updated_at
  )
  from public.travel_trips as t
  where t.id = p_trip_id
    and p_access_token is not null
    and (t.owner_token = p_access_token or t.invite_token = p_access_token);
$$;

create or replace function private.save_trip(
  p_trip_id text,
  p_access_token text,
  p_payload jsonb
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed integer;
begin
  if jsonb_typeof(p_payload) is distinct from 'object' or p_payload->>'id' is distinct from p_trip_id then
    raise exception 'invalid trip data';
  end if;
  update public.travel_trips
  set payload = p_payload, updated_at = now()
  where id = p_trip_id
    and p_access_token is not null
    and (owner_token = p_access_token or invite_token = p_access_token);
  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;

create or replace function private.delete_trip(
  p_trip_id text,
  p_owner_token text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed integer;
begin
  delete from public.travel_trips where id = p_trip_id and owner_token = p_owner_token;
  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;

revoke execute on function private.create_trip(text, text, text, jsonb) from public;
revoke execute on function private.read_trip(text, text) from public;
revoke execute on function private.save_trip(text, text, jsonb) from public;
revoke execute on function private.delete_trip(text, text) from public;
grant execute on function private.create_trip(text, text, text, jsonb) to anon, authenticated;
grant execute on function private.read_trip(text, text) to anon, authenticated;
grant execute on function private.save_trip(text, text, jsonb) to anon, authenticated;
grant execute on function private.delete_trip(text, text) to anon, authenticated;

create or replace function public.create_trip(
  p_trip_id text, p_owner_token text, p_invite_token text, p_payload jsonb
) returns boolean language sql security invoker set search_path = '' as $$
  select private.create_trip(p_trip_id, p_owner_token, p_invite_token, p_payload);
$$;
create or replace function public.read_trip(
  p_trip_id text, p_access_token text
) returns jsonb language sql security invoker set search_path = '' as $$
  select private.read_trip(p_trip_id, p_access_token);
$$;
create or replace function public.save_trip(
  p_trip_id text, p_access_token text, p_payload jsonb
) returns boolean language sql security invoker set search_path = '' as $$
  select private.save_trip(p_trip_id, p_access_token, p_payload);
$$;
create or replace function public.delete_trip(
  p_trip_id text, p_owner_token text
) returns boolean language sql security invoker set search_path = '' as $$
  select private.delete_trip(p_trip_id, p_owner_token);
$$;

revoke execute on function public.create_trip(text, text, text, jsonb) from public;
revoke execute on function public.read_trip(text, text) from public;
revoke execute on function public.save_trip(text, text, jsonb) from public;
revoke execute on function public.delete_trip(text, text) from public;
grant execute on function public.create_trip(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.read_trip(text, text) to anon, authenticated;
grant execute on function public.save_trip(text, text, jsonb) to anon, authenticated;
grant execute on function public.delete_trip(text, text) to anon, authenticated;
