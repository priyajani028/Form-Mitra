-- Form Mitra: forms sent to the counter (lib/adapters/store.ts).
-- Run once: paste into the Supabase SQL editor, or `supabase db push` from this folder. Safe to run again.
--
-- What a row holds: the form's confirmed answers (never an Aadhaar or mobile number), the papers list, the language and a
-- 4-digit token. No audio, no transcript, no name of a device. Each row is deleted at expires_at: at most 24 hours after it
-- was last sent, or 1 hour after the counter marks it done: pg_cron deletes expired rows every 15 minutes (the purge at the
-- end of this file), and the desk also deletes them whenever it lists or looks up forms.

create table if not exists public.counter_submissions (
  id           uuid primary key default gen_random_uuid(),
  -- SHA-256 of the browser's random submission id: sending the same form again updates this row and keeps its token.
  submit_key   text not null check (submit_key ~ '^[0-9a-f]{64}$'),
  token        text not null check (token ~ '^[1-9][0-9]{3}$'),
  skill_id     text not null check (char_length(skill_id) between 1 and 80),
  lang         text not null check (lang in ('gu', 'hi', 'en')),
  answers      jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 16384),
  papers       jsonb not null default '[]'::jsonb check (jsonb_typeof(papers) = 'array' and octet_length(papers::text) <= 8192),
  status       text not null default 'new' check (status in ('new', 'seen', 'done')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  seen_at      timestamptz,
  done_at      timestamptz,
  -- The counter username that opened or closed it.
  handled_by   text check (char_length(handled_by) <= 64),
  expires_at   timestamptz not null,
  resubmitted  boolean not null default false,
  -- The privacy promise, kept by the database too: nothing is kept for more than 24 hours after it was last changed.
  constraint counter_submissions_expiry_check check (expires_at <= updated_at + interval '24 hours 1 minute')
);

-- A token belongs to one row at a time. The table holds only live rows (expired ones are deleted on access), so a token is
-- unique among the forms waiting at the counter and comes free again once its form is gone. The app retries on a clash.
create unique index if not exists counter_submissions_token_key on public.counter_submissions (token);
create unique index if not exists counter_submissions_submit_key_key on public.counter_submissions (submit_key);
-- The counter's list (today's forms, newest first), its poll (changed since) and the purge.
create index if not exists counter_submissions_created_idx on public.counter_submissions (created_at desc);
create index if not exists counter_submissions_updated_idx on public.counter_submissions (updated_at);
create index if not exists counter_submissions_expires_idx on public.counter_submissions (expires_at);

-- Row level security on, with no policies: the anon and authenticated roles (the keys a browser could hold) can neither read
-- nor write. Only the server, with the service-role key, can; it bypasses RLS.
alter table public.counter_submissions enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.counter_submissions from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.counter_submissions from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select, insert, update, delete on table public.counter_submissions to service_role';
  end if;
end
$$;

-- Saving a sent form, in one call and one transaction (POST /rest/v1/rpc/counter_submit, from lib/adapters/store.ts):
-- - the same submission key again with the same form: nothing changes, the row comes back ("same");
-- - the same key with changed answers (sent again after "Go back to edit"): that row takes them, keeps its token and is new
--   again ("updated");
-- - otherwise a new row with a random free token ("created").
-- Two sends of one form at once (a double tap) wait for each other on a lock taken on the key, so they can never make two
-- rows or lose an edit. Only an expired row is ever deleted here. The token is not secret: it only finds the form at the
-- counter, behind the staff sign-in.
create or replace function public.counter_submit(
  p_submit_key text,
  p_skill_id text,
  p_lang text,
  p_answers jsonb,
  p_papers jsonb,
  p_ttl_seconds integer
) returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  -- To the millisecond, as the app reads times: Mark done compares the version the clerk saw (updated_at) exactly.
  v_now timestamptz := date_trunc('milliseconds', clock_timestamp());
  v_expires timestamptz;
  v_row public.counter_submissions;
  v_token text;
begin
  if p_ttl_seconds is null or p_ttl_seconds < 3600 or p_ttl_seconds > 86400 then
    raise exception 'counter_bad_ttl' using errcode = '22023';
  end if;
  v_expires := v_now + make_interval(secs => p_ttl_seconds);
  -- One send of this form at a time; the lock ends with the transaction.
  perform pg_advisory_xact_lock(hashtextextended('form-mitra counter_submit ' || p_submit_key, 0));
  delete from public.counter_submissions where submit_key = p_submit_key and expires_at <= v_now;
  select * into v_row from public.counter_submissions where submit_key = p_submit_key for update;
  if found then
    if v_row.skill_id = p_skill_id and v_row.lang = p_lang and v_row.answers = p_answers and v_row.papers = p_papers then
      return jsonb_build_object('outcome', 'same', 'row', to_jsonb(v_row) - 'submit_key');
    end if;
    update public.counter_submissions
       set skill_id = p_skill_id, lang = p_lang, answers = p_answers, papers = p_papers, status = 'new', updated_at = v_now,
           seen_at = null, done_at = null, handled_by = null, expires_at = v_expires, resubmitted = true
     where id = v_row.id
    returning * into v_row;
    return jsonb_build_object('outcome', 'updated', 'row', to_jsonb(v_row) - 'submit_key');
  end if;
  for i in 1..25 loop
    v_token := (1000 + floor(random() * 9000))::integer::text;
    -- A token held only by an expired row (not deleted yet) is free.
    delete from public.counter_submissions where token = v_token and expires_at <= v_now;
    begin
      insert into public.counter_submissions (submit_key, token, skill_id, lang, answers, papers, status, created_at, updated_at, expires_at, resubmitted)
      values (p_submit_key, v_token, p_skill_id, p_lang, p_answers, p_papers, 'new', v_now, v_now, v_expires, false)
      returning * into v_row;
      return jsonb_build_object('outcome', 'created', 'row', to_jsonb(v_row) - 'submit_key');
    exception when unique_violation then
      -- That token is in use: try another.
      null;
    end;
  end loop;
  raise exception 'counter_full' using errcode = '53400';
end;
$$;

-- A function is open to everyone unless revoked: only the server's service-role key may call this one.
revoke all on function public.counter_submit(text, text, text, jsonb, jsonb, integer) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.counter_submit(text, text, text, jsonb, jsonb, integer) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.counter_submit(text, text, text, jsonb, jsonb, integer) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.counter_submit(text, text, text, jsonb, jsonb, integer) to service_role';
  end if;
end
$$;

-- The purge. "Deleted within 24 hours" must hold on a quiet day too, when nobody opens the app to trigger its own delete,
-- so pg_cron deletes expired rows every 15 minutes. This turns pg_cron on where the database allows it (Supabase does;
-- or turn it on in Database > Extensions) and schedules one job, replaced on every run. Where pg_cron cannot be had, it
-- only prints a notice and the rest of this file still applies: turn pg_cron on, then run this file again.
do $$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is null then
    begin
      create extension if not exists pg_cron with schema pg_catalog;
    exception when others then
      raise notice 'pg_cron is not available (%). Expired forms are deleted only when the desk is used: turn pg_cron on and run this file again.', sqlerrm;
      return;
    end;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'form-mitra-purge';
  perform cron.schedule('form-mitra-purge', '*/15 * * * *', 'delete from public.counter_submissions where expires_at <= now()');
  raise notice 'pg_cron deletes expired forms every 15 minutes (job form-mitra-purge).';
exception when others then
  raise notice 'Could not schedule the purge with pg_cron (%). Expired forms are deleted only when the desk is used.', sqlerrm;
end
$$;

-- PostgREST learns about the new function (Supabase also does this by itself).
notify pgrst, 'reload schema';
