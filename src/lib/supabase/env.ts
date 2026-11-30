/**
 * Supabase settings come from environment variables only (never from the repository).
 * SUPABASE_URL may be pasted with a path such as "/rest/v1/"; only the origin is used.
 */
export function supabaseUrl(): string {
  const raw = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) throw new Error("SUPABASE_URL belum diisi di environment.");
  return new URL(raw).origin;
}

export function serviceRoleKey(): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY belum diisi di environment.");
  return key;
}

/** Public (anon / publishable) key, used for login sessions. */
export function anonKey(): string {
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY;
  if (!key) throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY belum diisi di environment.");
  return key;
}
