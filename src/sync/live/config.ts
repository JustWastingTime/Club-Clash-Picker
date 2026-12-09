import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Live sync is optional. It turns on when the build is given a Supabase project
 * (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY); without them the site works exactly as
 * before, with local autosave and snapshot share links only.
 */
const url = (import.meta.env?.VITE_SUPABASE_URL as string | undefined)?.trim();
const anonKey = (import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

export const liveSyncEnabled = Boolean(url && anonKey);

let clientPromise: Promise<SupabaseClient> | null = null;

/** The Supabase client, loaded on first use so visitors who never go live don't download it. */
export function getSupabase(): Promise<SupabaseClient> {
  if (!url || !anonKey) return Promise.reject(new Error('Live sync is not configured'));
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(url, anonKey, {
      // No sign-in: rooms are opened by link, so there is no session to keep.
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  );
  return clientPromise;
}
