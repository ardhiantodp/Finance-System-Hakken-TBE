import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { anonKey, supabaseUrl } from "./env";

/** Client acting as the signed-in user (RLS applies). */
export async function createUserClient() {
  const cookieStore = await cookies();
  return createServerClient(supabaseUrl(), anonKey(), {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component: the proxy refreshes the session instead.
        }
      },
    },
  });
}
