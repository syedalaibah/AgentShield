import { createClient } from "@supabase/supabase-js";
import type { Database } from "../types/database";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ydszgttjmldfsmeheepg.supabase.co";
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "sb_publishable_v47zl-NAJxmuWLn51DvLcQ_0XEpJ_kE";

export const supabase = createClient<Database>(url, publishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
