import 'server-only';
import { StoreError, type StoreCode, type SubmissionStore } from './types';

/**
 * Every call fails with the given code, as a database that is down or refuses the key would. A test double, and the
 * Supabase store with no usable FORM_DATA_KEY ('seal_key').
 */
export function failingStore(code: StoreCode = 'unavailable', kind: SubmissionStore['kind'] = 'test'): SubmissionStore {
  const fail = async (): Promise<never> => {
    throw new StoreError(code);
  };
  return { kind, submit: fail, list: fail, byToken: fail, byId: fail, markSeen: fail, markDone: fail, purgeExpired: fail };
}
