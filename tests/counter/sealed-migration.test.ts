import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ENVELOPE_RE, MAX_SEALED_CHARS } from '@/lib/seal';

/**
 * supabase/migrations/20261212000000_counter_sealed.sql, read as text: its checks match lib/seal.ts, its function compares
 * MACs and never takes a form, and it says when the legacy plain columns can go. (The SQL was also run on a real
 * Postgres, PGlite, outside the repo, with the app's store against it.)
 */

describe('the encryption migration', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261212000000_counter_sealed.sql', import.meta.url), 'utf8');

  it('adds the envelope and its MAC with checks that match lib/seal.ts, and keeps sealed rows empty of plain data', () => {
    expect(sql).toMatch(/add column if not exists sealed text;/);
    expect(sql).toMatch(/add column if not exists content_mac text;/);
    expect(sql).toContain(`char_length(sealed) <= ${MAX_SEALED_CHARS}`);
    // The same pattern as ENVELOPE_RE, without its capture groups.
    expect(sql).toContain(`sealed ~ '${ENVELOPE_RE.source.replace(/[()]/g, '')}'`);
    expect(sql).toMatch(/check \(content_mac is null or content_mac ~ '\^\[0-9a-f\]\{64\}\$'\)/);
    expect(sql).toMatch(/check \(\(sealed is null\) = \(content_mac is null\)\)/);
    expect(sql).toMatch(/sealed is null or \(skill_id is null and lang is null and answers = '\{\}'::jsonb and papers = '\[\]'::jsonb\)/);
    expect(sql).toMatch(/alter column skill_id drop not null;/);
    expect(sql).toMatch(/alter column lang drop not null;/);
    // Safe to run again: each check is dropped before it is added.
    for (const c of sql.matchAll(/add constraint (\w+)/g)) expect(sql).toContain(`drop constraint if exists ${c[1]};`);
  });

  it('saves through counter_submit_sealed: MACs compared, never a form; only the service role may call it', () => {
    const fn = sql.slice(sql.indexOf('create or replace function public.counter_submit_sealed'));
    expect(fn).toMatch(/v_row\.content_mac in \(p_content_mac, p_previous_mac\)/);
    expect(fn).not.toMatch(/p_answers|p_papers|p_skill_id|p_lang/);
    expect(fn).toMatch(/v_hide text\[\] := array\['submit_key', 'sealed', 'content_mac', 'skill_id', 'lang', 'answers', 'papers'\]/);
    expect(fn).toMatch(/p_ttl_seconds < 3600 or p_ttl_seconds > 86400/);
    expect(fn).toMatch(/pg_advisory_xact_lock\(hashtextextended\('form-mitra counter_submit ' \|\| p_submit_key, 0\)\)/);
    expect(sql).toMatch(/revoke all on function public\.counter_submit_sealed\(text, text, text, text, integer\) from public;/);
    expect(sql).toMatch(/grant execute on function public\.counter_submit_sealed\(text, text, text, text, integer\) to service_role/);
  });

  it('says when the legacy plain columns can be dropped, and that the app must stop reading them first', () => {
    expect(sql).toMatch(/at least 25 hours after the new app went live/);
    expect(sql).toMatch(/remove LEGACY_COLUMNS in lib\/adapters\/store\.ts/);
    expect(sql).toMatch(/drop function if exists public\.counter_submit\(text, text, text, jsonb, jsonb, integer\);/);
  });
});
