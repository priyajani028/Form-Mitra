import { useCallback, useEffect, useRef, useState } from 'react';
import { toEntrySummary, type EntryDetail, type EntrySummary } from '@/lib/desk/entry';
import { reloadToSignIn } from './deskApi';

/**
 * The desk's list of kept forms, newest first, kept up to date by asking GET <base>/api/entries: the whole list on the
 * first run and every minute (which drops forms deleted since), otherwise only what changed since the server's last
 * `now`. One request at a time, and slower after a failure (`offline`). A 401 or 404 means the sign-in has gone.
 * Forms that arrive after the first list (new, or sent again after an edit) are `fresh` until opened or cleared.
 */

const POLL_MS = 3_000;
const RETRY_MS = 6_000;
const FULL_EVERY_MS = 60_000;

const newestFirst = (a: EntrySummary, b: EntrySummary) => b.createdAt.localeCompare(a.createdAt);

export interface PollEvents {
  /** Forms arrived since the last list. */
  onArrived: () => void;
  /** After every list from the server, with every form now held, by id. */
  onApplied: (held: ReadonlyMap<string, EntrySummary>) => void;
}

export function useEntriesPoll(base: string, events: PollEvents) {
  const [entries, setEntries] = useState<EntrySummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [offline, setOffline] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const known = useRef<Map<string, EntrySummary>>(new Map());
  const cursor = useRef<string | undefined>(undefined);
  const eventsRef = useRef(events);
  eventsRef.current = events;

  /** Applies a list from the server: a full one replaces the list, a partial one is merged by id. New forms are marked. */
  const apply = useCallback((rows: EntrySummary[], full: boolean, first: boolean) => {
    const before = known.current;
    const next = full ? new Map<string, EntrySummary>() : new Map(before);
    const arrived: string[] = [];
    for (const r of rows) {
      const old = before.get(r.id);
      if (old && old.updatedAt > r.updatedAt) {
        next.set(r.id, old);
        continue;
      }
      // New to this screen, or sent again after an edit (status back to new): worth a look.
      if (!first && r.status === 'new' && (!old || old.status !== 'new' || old.updatedAt !== r.updatedAt)) arrived.push(r.id);
      next.set(r.id, r);
    }
    known.current = next;
    setEntries(Array.from(next.values()).sort(newestFirst));
    if (arrived.length) {
      setFresh((f) => new Set([...Array.from(f), ...arrived]));
      eventsRef.current.onArrived();
    }
    eventsRef.current.onApplied(next);
  }, []);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastFull = 0;
    let first = true;
    const run = async () => {
      const full = first || Date.now() - lastFull > FULL_EVERY_MS;
      // Every form still kept (at most a day), not only today's: one sent at 23:50 is still waiting after midnight.
      const q = new URLSearchParams();
      if (!full && cursor.current) q.set('since', cursor.current);
      let wait = POLL_MS;
      try {
        const r = await fetch(`${base}/api/entries?${q}`, { cache: 'no-store' });
        if (r.status === 401 || r.status === 404) return reloadToSignIn();
        if (!r.ok) throw new Error(String(r.status));
        const body = (await r.json()) as { entries: EntrySummary[]; now: string };
        if (stop) return;
        apply(body.entries, full, first);
        cursor.current = body.now;
        if (full) lastFull = Date.now();
        first = false;
        setLoaded(true);
        setOffline(false);
      } catch {
        if (stop) return;
        setOffline(true);
        wait = RETRY_MS;
      }
      if (!stop) timer = setTimeout(run, wait);
    };
    void run();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [apply, base]);

  /**
   * An opened form is no longer fresh, and its line shows what was opened. A form the list does not hold yet is left
   * for the next poll to add.
   */
  const keepInStep = useCallback((e: EntryDetail) => {
    setFresh((f) => {
      if (!f.has(e.id)) return f;
      const n = new Set(f);
      n.delete(e.id);
      return n;
    });
    if (!known.current.has(e.id)) return;
    known.current.set(e.id, toEntrySummary(e));
    setEntries(Array.from(known.current.values()).sort(newestFirst));
  }, []);

  const clearFresh = useCallback(() => setFresh(new Set()), []);

  return { entries, loaded, offline, fresh, keepInStep, clearFresh };
}
