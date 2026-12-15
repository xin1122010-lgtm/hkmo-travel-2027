-- Shared trip photo journals. All access is mediated by the trip-token Edge Function.
create table public.travel_memories (
  id uuid primary key default gen_random_uuid(),
  trip_id text not null references public.travel_trips(id) on delete cascade,
  kind text not null check (kind in ('place', 'food', 'reflection')),
  title text not null check (char_length(title) between 1 and 120),
  author text not null check (char_length(author) between 1 and 40),
  note text not null default '' check (char_length(note) <= 4000),
  image_paths text[] not null default '{}'
    check (cardinality(image_paths) <= 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind <> 'reflection' or char_length(trim(note)) > 0)
);
create index travel_memories_trip_created_idx on public.travel_memories(trip_id, created_at desc);
alter table public.travel_memories enable row level security;
revoke all on public.travel_memories from public, anon, authenticated;
grant all on public.travel_memories to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('travel-memories', 'travel-memories', false, 2097152, array['image/jpeg']);
