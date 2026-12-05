import { createBrowserClient } from "@supabase/ssr";

import { trackedFetch } from "@/lib/pending-writes";

import { supabasePublishableKey, supabaseUrl } from "./env";

// trackedFetch, so an auth write in flight (a password change) holds back
// FreshLink's full load.
export const createClient = () =>
  createBrowserClient(supabaseUrl, supabasePublishableKey, { global: { fetch: trackedFetch } });
