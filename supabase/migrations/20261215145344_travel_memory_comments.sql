alter table public.travel_memories
  add constraint travel_memories_trip_id_id_key unique (trip_id, id);

create table public.travel_memory_comments (
  id uuid primary key default gen_random_uuid(),
  trip_id text not null,
  memory_id uuid not null,
  author text not null check (char_length(author) between 1 and 40),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  foreign key (trip_id, memory_id) references public.travel_memories(trip_id, id) on delete cascade
);
create index travel_memory_comments_trip_idx on public.travel_memory_comments(trip_id, created_at);
alter table public.travel_memory_comments enable row level security;
revoke all on public.travel_memory_comments from public, anon, authenticated;
grant all on public.travel_memory_comments to service_role;
