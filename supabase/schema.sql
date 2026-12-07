begin;
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  avatar text check (length(avatar) <= 120000 and avatar ~ '^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$')
);
create function public.make_movie_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.raw_app_meta_data->>'provider' is distinct from 'google' then
    raise exception 'Sign in with Google';
  end if;
  insert into public.profiles(id,name) values(new.id,coalesce(nullif(left(trim(new.raw_user_meta_data->>'full_name'),60),''),'Киноман'));
  return new;
end $$;
create trigger movie_profile_created after insert on auth.users
for each row execute function public.make_movie_profile();
insert into public.profiles(id,name)
select id,coalesce(nullif(left(trim(raw_user_meta_data->>'full_name'),60),''),'Киноман')
from auth.users where raw_app_meta_data->>'provider'='google' on conflict do nothing;

create table public.entries (
  owner uuid not null references public.profiles on delete cascade,
  movie_id text not null check(length(movie_id) between 1 and 80),
  item jsonb not null check(jsonb_typeof(item)='object' and item ? 'title' and jsonb_typeof(item->'title')='string' and length(trim(item->>'title')) between 1 and 1000 and octet_length(item::text)<200000),
  score numeric(3,1) check(score between 1 and 10),
  created_at timestamptz not null default now(),
  primary key(owner,movie_id)
);
create table public.activity (
  id bigint generated always as identity primary key,
  owner uuid not null,
  movie_id text not null,
  title text not null,
  event text not null,
  score numeric(3,1),
  happened_at timestamptz not null default now(),
  foreign key(owner,movie_id) references public.entries on delete cascade,
  foreign key(owner) references public.profiles on delete cascade
);
create index activity_recent on public.activity(happened_at desc,id desc);
create function public.record_movie_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='INSERT' or new.score is distinct from old.score then
    insert into public.activity(owner,movie_id,title,event,score)
    values(new.owner,new.movie_id,new.item->>'title',
      case when new.score is not null then 'rated' when tg_op='INSERT' then 'added' else 'unrated' end,new.score);
  end if;
  return new;
end $$;
create trigger movie_activity after insert or update on public.entries for each row execute function public.record_movie_activity();

alter table public.profiles enable row level security;
alter table public.entries enable row level security;
alter table public.activity enable row level security;
create policy public_profiles on public.profiles for select using(true);
create policy edit_self on public.profiles for update to authenticated using(id=(select auth.uid())) with check(id=(select auth.uid()));
create policy own_entries on public.entries for all to authenticated using(owner=(select auth.uid())) with check(owner=(select auth.uid()));
create policy public_activity on public.activity for select using(true);

-- Publish only the fields needed for ratings. The rest of each library stays private.
create view public.ratings with (security_barrier=true) as
select owner,movie_id,item->>'title' as title,item->>'year' as year,score from public.entries where score is not null;
create view public.members with (security_barrier=true) as
select p.id,p.name,p.avatar,(select count(*) from public.entries e where e.owner=p.id and e.score is not null) as rated_count
from public.profiles p;
revoke all on public.profiles,public.entries,public.activity,public.ratings,public.members from public,anon,authenticated;
grant select on public.profiles,public.activity,public.ratings,public.members to anon,authenticated;
grant update(name,avatar) on public.profiles to authenticated;
grant select,delete on public.entries to authenticated;
grant insert(owner,movie_id,item,score),update(owner,movie_id,item,score) on public.entries to authenticated;
revoke all on function public.make_movie_profile(),public.record_movie_activity() from public,anon,authenticated;
commit;
