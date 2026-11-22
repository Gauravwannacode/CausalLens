import { createBrowserClient } from '@supabase/ssr';

export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
export const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** Auth is optional for the public sample. Private dataset operations require a session. */
export function browserClient() {
  return supabaseUrl && supabaseKey ? createBrowserClient(supabaseUrl, supabaseKey) : null;
}
