create policy travel_trips_deny_direct_access
on public.travel_trips
for all
to anon, authenticated
using (false)
with check (false);
