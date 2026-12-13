create table if not exists public.travel_trips (
  id text primary key,
  owner_token text not null check (length(owner_token) >= 64),
  invite_token text not null unique check (length(invite_token) >= 64),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.travel_trips enable row level security;
revoke all on table public.travel_trips from anon, authenticated, public;

create or replace function public.create_trip(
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
     or jsonb_typeof(p_payload) <> 'object'
     or p_payload->>'id' <> p_trip_id then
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

create or replace function public.read_trip(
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

create or replace function public.save_trip(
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
  if jsonb_typeof(p_payload) <> 'object' or p_payload->>'id' <> p_trip_id then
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

create or replace function public.delete_trip(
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

revoke execute on function public.create_trip(text, text, text, jsonb) from public;
revoke execute on function public.read_trip(text, text) from public;
revoke execute on function public.save_trip(text, text, jsonb) from public;
revoke execute on function public.delete_trip(text, text) from public;
grant execute on function public.create_trip(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.read_trip(text, text) to anon, authenticated;
grant execute on function public.save_trip(text, text, jsonb) to anon, authenticated;
grant execute on function public.delete_trip(text, text) to anon, authenticated;
