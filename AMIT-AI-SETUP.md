# AMIT AI – Setup Guide (one-time)

AMIT AI ko chalane ke liye 5 steps hain. Total time: ~15 minute.
Files `amit-ai-backend/` folder mein hain:
- `supabase-amitai-v9.sql` – database
- `index.ts` – edge function (Claude se baat karta hai)

## Step 1: Supabase project ki keys
Supabase → Project Settings → API se do cheezein copy karo:
- **Project URL** (https://xxxx.supabase.co)
- **anon public key**

`index.html` kholo, `SB_URL = ''` aur `SB_KEY = ''` dhundo (line ~3289) aur daalo:

    SB_URL = 'https://xxxx.supabase.co'
    SB_KEY = 'aapki-anon-public-key';

Service-role key yahan KABHI mat daalna.

## Step 2: Database (SQL)
1. Supabase → SQL Editor → New query
2. `amit-ai-backend/supabase-amitai-v9.sql` ka poora content paste karo → **Run**
3. Dobara run karna safe hai (kuch delete nahi hota).

## Step 3: Edge Function deploy
1. Supabase → Edge Functions → **Create function**
2. Naam bilkul: `amit-ai`
3. `amit-ai-backend/index.ts` ka code paste karo → Deploy
4. Is function ki settings mein **"Enforce JWT verification" OFF** karo (function khud login check karta hai).

## Step 4: Secrets
Supabase → Edge Functions → Secrets:

| Secret | Zaroori? | Value |
|---|---|---|
| `ANTHROPIC_API_KEY` | Haan | console.anthropic.com se API key |
| `AMIT_AI_MODEL` | Nahi | default `claude-sonnet-5-5`; sasta: `claude-haiku-5-5` |
| `AMIT_AI_MAX_TOKENS` | Nahi | default 3000 |

API key sirf yahin rakho, kisi aur file mein nahi.

## Step 5: Apne aap ko admin banao
1. Site par apna account banao / login karo.
2. SQL Editor mein ye chalao (email badlo):

    insert into public.ai_admins (email) values ('your-email@example.com') on conflict do nothing;

3. Site reload karo → AMIT AI page par **🛡️ Admin** button dikhega.

## Admin panel se kya hoga
- AI on/off switch
- Free aur Premium students ki daily limit (default 10 / 100, raat 12 baje IST par reset)
- Student ko Premium banana ya block karna
- Aaj / 7 din ke questions aur tokens

## Site update karne ke baad
Naya zip upload karne par phone mein purana version dikh sakta hai. `sw.js` mein `CACHE = 'cema-v24'` ka number badha do (v24, v25...), tab sabko naya code milega.

## Problem aaye to
| Message | Matlab / Solution |
|---|---|
| AMIT AI needs the secure backend | Step 1 ya login baaki hai |
| Database not ready | Step 2 (SQL) run karo |
| Session expired | Dobara login karo |
| AMIT AI is not set up yet | `ANTHROPIC_API_KEY` secret add karo |
| AI key is not configured correctly | API key galat hai ya credits khatam |
| AI is busy right now | Thodi der baad try karo |
| Daily limit reached | Admin panel se limit badhao ya Premium do |

## Dhyan rakho
Ye AI preliminary jawab deta hai, approved structural design nahi. Hamesha current IS code aur qualified engineer se verify karo.

## Visitor Analytics (Google Analytics 4)
1. analytics.google.com par free account banao → Create property → Web stream (apni site ka URL).
2. Measurement ID copy karo (`G-XXXXXXXXXX`).
3. `index.html` aur `autocad-course.html` dono mein `var GA_ID = '';` dhundo aur ID daalo.
4. Site upload karo. Analytics mein **Reports → Realtime** se turant dikhega.
