-- Run AFTER supabase-amitai-v9.sql, and after creating your account in the app.
insert into public.ai_admins (email)
values ('cemabyamitmaurya@gmail.com')
on conflict do nothing;

-- check:
select * from public.ai_admins;
