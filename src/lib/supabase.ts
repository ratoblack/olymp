import { createClient } from "@supabase/supabase-js";

const envUrl = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
const envAnon = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();

export const supabaseConfigured =
  /^https?:\/\//i.test(envUrl) &&
  envAnon.length > 20;

/** Fallbacks válidos apenas para não rebentar o bundle antes do React pintar UI (sem .env). */
const url = envUrl || "https://configure-env.supabase.co";
const anon = envAnon || "eyJdummy.key.so.createClient.never.throws.on.loadxxxxxxxx";

export const supabase = createClient(url, anon);

if (!supabaseConfigured) {
  console.warn(
    "Define VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY válidos (.env ou Vercel).",
  );
}
