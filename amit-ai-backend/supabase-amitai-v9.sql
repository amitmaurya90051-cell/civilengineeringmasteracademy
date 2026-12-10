-- =====================================================================
--  supabase-amitai-v9.sql  -  AMIT AI backend
--  Chat history, daily limits, usage log and admin panel functions.
--
--  Supabase -> SQL Editor -> New query -> paste ALL of this -> Run.
--  Safe to run again (nothing is deleted).
-- =====================================================================

-- ---------- tables ----------
create table if not exists public.ai_chats (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  title      text not null default 'New chat',
  mode       text not null default 'btech',
  subject    text not null default 'general',
  lang       text not null default 'hinglish',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_chats_user_idx on public.ai_chats (user_id, updated_at desc);

create table if not exists public.ai_messages (
  id         bigint generated always as identity primary key,
  chat_id    uuid not null references public.ai_chats(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null check (role in ('user', 'assistant')),
  content    text not null,
  created_at timestamptz not null default now()
);
create index if not exists ai_messages_chat_idx on public.ai_messages (chat_id, id);

-- one row per answered question (written only by the Edge Function)
create table if not exists public.ai_usage (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references auth.users(id) on delete cascade,
  created_at    timestamptz not null default now(),
  input_tokens  int not null default 0,
  output_tokens int not null default 0
);
create index if not exists ai_usage_user_idx on public.ai_usage (user_id, created_at desc);
create index if not exists ai_usage_time_idx on public.ai_usage (created_at desc);

-- global switches and limits (always exactly one row)
create table if not exists public.ai_settings (
  id                  int primary key default 1 check (id = 1),
  enabled             boolean not null default true,
  free_daily_limit    int not null default 10  check (free_daily_limit >= 0),
  premium_daily_limit int not null default 100 check (premium_daily_limit >= 0),
  updated_at          timestamptz not null default now()
);
insert into public.ai_settings (id) values (1) on conflict (id) do nothing;

-- per-student plan / block
create table if not exists public.ai_users (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  plan       text not null default 'free' check (plan in ('free', 'premium')),
  blocked    boolean not null default false,
  updated_at timestamptz not null default now()
);

-- AMIT AI admins (by email). Add yourself at the bottom of this file.
create table if not exists public.ai_admins (email text primary key);

-- ---------- security: each student sees only their own chats ----------
alter table public.ai_chats    enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_usage    enable row level security;
alter table public.ai_settings enable row level security;
alter table public.ai_users    enable row level security;
alter table public.ai_admins   enable row level security;

drop policy if exists ai_chats_own on public.ai_chats;
create policy ai_chats_own on public.ai_chats for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists ai_messages_own on public.ai_messages;
create policy ai_messages_own on public.ai_messages for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.ai_chats c where c.id = chat_id and c.user_id = (select auth.uid()))
  );

-- usage / settings / users / admins have NO policies: only the functions below and the Edge Function can touch them
revoke all on table public.ai_chats, public.ai_messages, public.ai_usage,
                    public.ai_settings, public.ai_users, public.ai_admins from anon, authenticated;
grant select, insert, update, delete on table public.ai_chats, public.ai_messages to authenticated;

-- ---------- helpers ----------
-- start of "today" in India time (daily limits reset at midnight IST)
create or replace function public.ai_day_start() returns timestamptz
language sql stable as $$
  select date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'
$$;

-- is the logged-in user an AMIT AI admin?  (ai_admins list, or profiles.role = 'admin' if that table exists)
create or replace function public.ai_is_admin() returns boolean
language plpgsql stable security definer set search_path = public as $$
declare ok boolean;
begin
  if auth.uid() is null then return false; end if;
  select true into ok
    from public.ai_admins a
    join auth.users u on lower(u.email) = lower(a.email)
   where u.id = auth.uid() and u.email_confirmed_at is not null
   limit 1;
  if coalesce(ok, false) then return true; end if;
  begin
    select true into ok from public.profiles where id = auth.uid() and role = 'admin' limit 1;
  exception when undefined_table or undefined_column then
    ok := false;
  end;
  return coalesce(ok, false);
end $$;

-- ---------- called by the app (logged-in student) ----------
create or replace function public.ai_my_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid     uuid := auth.uid();
  s         public.ai_settings;
  v_plan    text;
  v_blocked boolean;
  v_used    int;
begin
  if v_uid is null then raise exception 'login required'; end if;
  select * into s from public.ai_settings where id = 1;
  select plan, blocked into v_plan, v_blocked from public.ai_users where user_id = v_uid;
  v_plan := coalesce(v_plan, 'free');
  select count(*)::int into v_used from public.ai_usage
   where user_id = v_uid and created_at >= public.ai_day_start();
  return jsonb_build_object(
    'used',     v_used,
    'limit',    case when v_plan = 'premium' then s.premium_daily_limit else s.free_daily_limit end,
    'plan',     v_plan,
    'blocked',  coalesce(v_blocked, false),
    'enabled',  s.enabled,
    'is_admin', public.ai_is_admin()
  );
end $$;

-- ---------- called by the Edge Function only (service role) ----------
-- checks switch / block / daily limit and reserves one question in a single step
create or replace function public.ai_take_slot(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s      public.ai_settings;
  u      public.ai_users;
  v_plan text;
  v_lim  int;
  v_used int;
  v_id   bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('amitai:' || p_user::text, 0));
  select * into s from public.ai_settings where id = 1;
  if not found or not s.enabled then
    return jsonb_build_object('ok', false, 'code', 503, 'error', 'AMIT AI is switched off right now. Please try again later.');
  end if;
  select * into u from public.ai_users where user_id = p_user;   -- no row => all fields NULL
  if coalesce(u.blocked, false) then
    return jsonb_build_object('ok', false, 'code', 403, 'error', 'Your AMIT AI access has been paused by the admin.');
  end if;
  v_plan := coalesce(u.plan, 'free');
  v_lim  := case when v_plan = 'premium' then s.premium_daily_limit else s.free_daily_limit end;
  select count(*)::int into v_used from public.ai_usage
   where user_id = p_user and created_at >= public.ai_day_start();
  if v_used >= v_lim then
    return jsonb_build_object('ok', false, 'code', 429,
      'error', format('Daily limit reached (%s/%s questions). Please try again tomorrow.', v_used, v_lim));
  end if;
  insert into public.ai_usage (user_id) values (p_user) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'used', v_used + 1, 'limit', v_lim);
end $$;

-- ---------- admin panel (AMIT AI page -> Admin) ----------
create or replace function public.ai_admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_day      timestamptz := public.ai_day_start();
  s          public.ai_settings;
  v_students jsonb;
begin
  if not public.ai_is_admin() then raise exception 'denied'; end if;
  select * into s from public.ai_settings where id = 1;

  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_students from (
    select coalesce(nullif(u.raw_user_meta_data ->> 'name', ''), split_part(coalesce(u.email, ''), '@', 1)) as name,
           u.email::text            as email,
           coalesce(c.today, 0)     as today,
           coalesce(c.total, 0)     as total,
           coalesce(x.plan, 'free') as plan,
           coalesce(x.blocked, false) as blocked
      from auth.users u
      left join (select user_id,
                        count(*)::int as total,
                        (count(*) filter (where created_at >= v_day))::int as today
                   from public.ai_usage group by user_id) c on c.user_id = u.id
      left join public.ai_users x on x.user_id = u.id
     order by coalesce(c.today, 0) desc, coalesce(c.total, 0) desc, u.created_at desc
     limit 500
  ) r;

  return jsonb_build_object(
    'today',       (select count(*) from public.ai_usage where created_at >= v_day),
    'week',        (select count(*) from public.ai_usage where created_at >= now() - interval '7 days'),
    'active_week', (select count(distinct user_id) from public.ai_usage where created_at >= now() - interval '7 days'),
    'tokens_week', (select coalesce(sum(input_tokens + output_tokens), 0) from public.ai_usage where created_at >= now() - interval '7 days'),
    'settings',    jsonb_build_object('enabled', s.enabled, 'free_daily_limit', s.free_daily_limit, 'premium_daily_limit', s.premium_daily_limit),
    'students',    v_students
  );
end $$;

create or replace function public.ai_admin_settings(p_enabled boolean, p_free int, p_premium int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.ai_is_admin() then raise exception 'denied'; end if;
  update public.ai_settings
     set enabled             = coalesce(p_enabled, enabled),
         free_daily_limit    = greatest(coalesce(p_free, free_daily_limit), 0),
         premium_daily_limit = greatest(coalesce(p_premium, premium_daily_limit), 0),
         updated_at          = now()
   where id = 1;
end $$;

create or replace function public.ai_admin_student(p_email text, p_plan text, p_blocked boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.ai_is_admin() then raise exception 'denied'; end if;
  if p_plan not in ('free', 'premium') then raise exception 'plan must be free or premium'; end if;
  select id into v_id from auth.users where lower(email) = lower(p_email) limit 1;
  if v_id is null then raise exception 'student not found'; end if;
  insert into public.ai_users (user_id, plan, blocked)
  values (v_id, p_plan, coalesce(p_blocked, false))
  on conflict (user_id) do update
     set plan = excluded.plan, blocked = excluded.blocked, updated_at = now();
end $$;

-- ---------- who may call what ----------
revoke all on function public.ai_day_start(), public.ai_is_admin(), public.ai_my_status(),
                       public.ai_take_slot(uuid), public.ai_admin_stats(),
                       public.ai_admin_settings(boolean, int, int),
                       public.ai_admin_student(text, text, boolean)
  from public, anon, authenticated;
grant execute on function public.ai_my_status(), public.ai_admin_stats(),
                          public.ai_admin_settings(boolean, int, int),
                          public.ai_admin_student(text, text, boolean) to authenticated;
grant execute on function public.ai_take_slot(uuid) to service_role;

notify pgrst, 'reload schema';

-- =====================================================================
--  LAST STEP (run separately, after you have created your own account in the app):
--  make yourself AMIT AI admin.  Change the email, then run:
--
--    insert into public.ai_admins (email) values ('your-email@example.com') on conflict do nothing;
-- =====================================================================
