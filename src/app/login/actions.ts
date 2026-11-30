"use server";

import { redirect } from "next/navigation";
import { createUserClient } from "@/lib/supabase/server";

export async function signIn(_prev: string | null, form: FormData): Promise<string | null> {
  let supabase;
  try {
    supabase = await createUserClient();
  } catch (err) {
    return `Pengaturan server belum lengkap: ${err instanceof Error ? err.message : String(err)}`;
  }
  const { error } = await supabase.auth.signInWithPassword({
    email: String(form.get("email") ?? "").trim(),
    password: String(form.get("password") ?? ""),
  });
  if (error) {
    if (error.code === "invalid_credentials") return "Email atau password salah.";
    if (error.code === "email_not_confirmed") return "Email belum dikonfirmasi. Centang Auto Confirm User di Supabase.";
    if (/api key/i.test(error.message)) {
      return "Kunci NEXT_PUBLIC_SUPABASE_ANON_KEY di Vercel tidak cocok dengan project Supabase.";
    }
    return `Login gagal: ${error.message}`;
  }
  redirect("/dashboard");
}

export async function signOut() {
  const supabase = await createUserClient();
  await supabase.auth.signOut();
  redirect("/login");
}
