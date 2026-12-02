import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let browserClient: SupabaseClient | null = null;

export function getSupabasePublicConfig(): {
  url: string;
  anonKey: string;
  isConfigured: boolean;
} {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  const isConfigured =
    Boolean(url && anonKey) &&
    !url.includes('your-project.supabase.co') &&
    !anonKey.startsWith('your-supabase');
  return { url, anonKey, isConfigured };
}

export function createClient(): SupabaseClient | null {
  const { url, anonKey, isConfigured } = getSupabasePublicConfig();
  if (!isConfigured) {
    return null;
  }
  if (typeof window === 'undefined') {
    return createBrowserClient(url, anonKey);
  }
  if (!browserClient) {
    browserClient = createBrowserClient(url, anonKey);
  }
  return browserClient;
}
