import "server-only";
import { createAdminClient } from "./supabase/admin";
import { createUserClient } from "./supabase/server";

export type AppRole = "owner" | "direksi" | "manager";

export interface CurrentUser {
  id: string;
  email: string | null;
  role: AppRole | null;
}

/** The signed-in user and their role, or null when nobody is signed in. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const supabase = await createUserClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const { data: role } = await createAdminClient()
    .from("user_roles")
    .select("role")
    .eq("user_id", data.user.id)
    .maybeSingle();
  return { id: data.user.id, email: data.user.email ?? null, role: (role?.role as AppRole) ?? null };
}

export function canUpload(user: CurrentUser | null): boolean {
  return user?.role === "owner" || user?.role === "direksi";
}
