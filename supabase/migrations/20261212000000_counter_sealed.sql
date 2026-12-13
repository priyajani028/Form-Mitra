-- Form Mitra: the forms sent to the counter, encrypted at rest (lib/seal.ts, lib/adapters/store.ts).
-- Run once, after 20261209000000_counter_submissions.sql: paste into the Supabase SQL editor, or `supabase db push` from this
-- folder. Safe to run again.
--
-- From now on a row holds the person's data only as one AES-256-GCM envelope, `sealed`: the form's id, the language, the
-- answers and the papers. The app server seals and opens it with FORM_DATA_KEY, which the database never sees; the envelope
-- is bound to the row's submit key, so it cannot be moved to another row. In the clear stay only what the table needs to
-- work: the id, the submit key (a SHA-256), the token, the status, the times, the clerk's name, `resubmitted`, and
-- `content_mac`, a keyed HMAC-SHA256 of the sealed content, which tells "the same form again" from a changed one without
-- decrypting anything (a random IV makes two envelopes of the same form differ).
--
-- Order, so the live app never breaks: run this file first, while the old app is still live. It only adds: the old app
-- keeps saving through counter_submit (plain columns) until the new app, which calls counter_submit_sealed, is deployed
-- with FORM_DATA_KEY set. The new app reads both kinds of row: sealed ones, and plain ones written before the switch.
--
-- When the legacy plain columns can go: they hold only rows written before the new app went live, and a row lives at most
-- 24 hours. So, (1) at least 25 hours after the new app went live, check that no plain row is left; (2) deploy an app
-- version that no longer reads them (remove LEGACY_COLUMNS in lib/adapters/store.ts); (3) then run:
--   select count(*) from public.counter_submissions where sealed is null;   -- must be 0
--   drop function if exists public.counter_submit(text, text, text, jsonb, jsonb, integer);
--   alter table public.counter_submissions drop column skill_id, drop column lang, drop column answers, drop column papers,
--     alter column sealed set not null, alter column content_mac set not null;
-- Dropping them before step (2) breaks the desk: the app still asks for them.

alter table public.counter_submissions add column if not exists sealed text;
alter table public.counter_submissions add column if not exists content_mac text;
-- A sealed row keeps no form id or language in the clear.
alter table public.counter_submissions alter column skill_id drop not null;
alter table public.counter_submissions alter column lang drop not null;

comment on column public.counter_submissions.sealed is
  'The person''s data (form id, language, answers, papers) as an AES-256-GCM envelope v1.<kid>.<iv>.<ciphertext>.<tag>, sealed by the app with FORM_DATA_KEY and bound to submit_key. Null only on rows written before encryption.';
comment on column public.counter_submissions.content_mac is
  'HMAC-SHA256 (hex) of the sealed content, keyed from FORM_DATA_KEY: equal for the same form sent again by the same browser.';
comment on column public.counter_submissions.answers is 'Legacy: plain answers of rows written before encryption. Always {} on a sealed row.';
comment on column public.counter_submissions.papers is 'Legacy: plain papers of rows written before encryption. Always [] on a sealed row.';

-- The checks, replaced on every run so a second run is harmless.
alter table public.counter_submissions drop constraint if exists counter_submissions_sealed_check;
alter table public.counter_submissions drop constraint if exists counter_submissions_content_mac_check;
alter table public.counter_submissions drop constraint if exists counter_submissions_sealed_pair_check;
alter table public.counter_submissions drop constraint if exists counter_submissions_sealed_only_check;
alter table public.counter_submissions drop constraint if exists counter_submissions_legacy_check;
-- The envelope's shape, and at most 32824 characters: 24 KB of form (lib/seal.ts MAX_SEALED_CHARS), well above any form.
alter table public.counter_submissions add constraint counter_submissions_sealed_check check (
  sealed is null or (char_length(sealed) <= 32824 and sealed ~ '^v1\.[0-9a-f]{12}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]{22}$')
);
alter table public.counter_submissions add constraint counter_submissions_content_mac_check check (content_mac is null or content_mac ~ '^[0-9a-f]{64}$');
-- An envelope always comes with its MAC.
alter table public.counter_submissions add constraint counter_submissions_sealed_pair_check check ((sealed is null) = (content_mac is null));
-- The promise, kept by the database too: a sealed row holds nothing about the person in the clear.
alter table public.counter_submissions add constraint counter_submissions_sealed_only_check check (
  sealed is null or (skill_id is null and lang is null and answers = '{}'::jsonb and papers = '[]'::jsonb)
);
-- A row without an envelope is one written the old way: it still has its form id and language.
alter table public.counter_submissions add constraint counter_submissions_legacy_check check (sealed is not null or (skill_id is not null and lang is not null));

-- Saving a sealed form, in one call and one transaction (POST /rest/v1/rpc/counter_submit_sealed, from lib/adapters/store.ts):
-- - the same submission key again with the same form (its MAC matches, under the current key or, after a key rotation, the
--   previous one: p_previous_mac): nothing changes, the row comes back ("same");
-- - the same key with a changed form (sent again after "Go back to edit"): that row takes the new envelope, keeps its token
--   and is new again ("updated"). A row from before encryption has no MAC: it takes the envelope and its plain columns are
--   emptied, so a resend also converts it;
-- - otherwise a new row with a random free token ("created").
-- Two sends of one form at once wait for each other on the same lock as counter_submit. The row that comes back has no
-- submit key, no envelope, no MAC and no plain column: saving never hands the form back.
-- The old counter_submit stays for the old app until it is replaced (see the top of this file). Called on a sealed row, it
-- fails on the checks above instead of writing the form in the clear.
create or replace function public.counter_submit_sealed(
  p_submit_key text,
  p_sealed text,
  p_content_mac text,
  p_previous_mac text,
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
  v_hide text[] := array['submit_key', 'sealed', 'content_mac', 'skill_id', 'lang', 'answers', 'papers'];
begin
  if p_ttl_seconds is null or p_ttl_seconds < 3600 or p_ttl_seconds > 86400 then
    raise exception 'counter_bad_ttl' using errcode = '22023';
  end if;
  if p_submit_key is null or p_submit_key !~ '^[0-9a-f]{64}$' or p_sealed is null or p_content_mac is null
     or p_content_mac !~ '^[0-9a-f]{64}$' or (p_previous_mac is not null and p_previous_mac !~ '^[0-9a-f]{64}$') then
    raise exception 'counter_bad_input' using errcode = '22023';
  end if;
  v_expires := v_now + make_interval(secs => p_ttl_seconds);
  -- One send of this form at a time (the same lock as counter_submit); the lock ends with the transaction.
  perform pg_advisory_xact_lock(hashtextextended('form-mitra counter_submit ' || p_submit_key, 0));
  delete from public.counter_submissions where submit_key = p_submit_key and expires_at <= v_now;
  select * into v_row from public.counter_submissions where submit_key = p_submit_key for update;
  if found then
    if v_row.content_mac is not null and v_row.content_mac in (p_content_mac, p_previous_mac) then
      return jsonb_build_object('outcome', 'same', 'row', to_jsonb(v_row) - v_hide);
    end if;
    update public.counter_submissions
       set sealed = p_sealed, content_mac = p_content_mac, skill_id = null, lang = null, answers = '{}'::jsonb, papers = '[]'::jsonb,
           status = 'new', updated_at = v_now, seen_at = null, done_at = null, handled_by = null, expires_at = v_expires, resubmitted = true
     where id = v_row.id
    returning * into v_row;
    return jsonb_build_object('outcome', 'updated', 'row', to_jsonb(v_row) - v_hide);
  end if;
  for i in 1..25 loop
    v_token := (1000 + floor(random() * 9000))::integer::text;
    -- A token held only by an expired row (not deleted yet) is free.
    delete from public.counter_submissions where token = v_token and expires_at <= v_now;
    begin
      insert into public.counter_submissions (submit_key, token, sealed, content_mac, status, created_at, updated_at, expires_at, resubmitted)
      values (p_submit_key, v_token, p_sealed, p_content_mac, 'new', v_now, v_now, v_expires, false)
      returning * into v_row;
      return jsonb_build_object('outcome', 'created', 'row', to_jsonb(v_row) - v_hide);
    exception when unique_violation then
      -- That token is in use: try another.
      null;
    end;
  end loop;
  raise exception 'counter_full' using errcode = '53400';
end;
$$;

-- A function is open to everyone unless revoked: only the server's service-role key may call this one.
revoke all on function public.counter_submit_sealed(text, text, text, text, integer) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.counter_submit_sealed(text, text, text, text, integer) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.counter_submit_sealed(text, text, text, text, integer) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.counter_submit_sealed(text, text, text, text, integer) to service_role';
  end if;
end
$$;

-- The pg_cron purge of the first migration (job form-mitra-purge) deletes expired rows by expires_at: sealed or not, it needs
-- no change.

-- PostgREST learns about the new function and columns (Supabase also does this by itself).
notify pgrst, 'reload schema';
