create table public.profiles (
  id uuid primary key references auth.users,
  display_name text
);
alter table public.profiles enable row level security;
create policy "profiles are public" on public.profiles for select using (true);

create table orders (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users,
  stripe_session text,
  paid boolean default false
);

create table messages (
  id bigint generated always as identity primary key,
  sender uuid,
  body text
);
alter table messages enable row level security;
create policy "anyone can do anything" on messages for all using (true) with check (true);

-- not exposed through the API, so not reported
create table private.audit_log (id bigint, note text);
