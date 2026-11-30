"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { parseRupiah } from "@/lib/format";
import { createUserClient } from "@/lib/supabase/server";

export type BankFormState = { error?: string; ok?: string } | null;

export async function saveBankBalance(_prev: BankFormState, form: FormData): Promise<BankFormState> {
  const user = await getCurrentUser();
  if (user?.role !== "owner" && user?.role !== "direksi") return { error: "Hanya owner dan direksi yang bisa mengisi saldo bank." };

  const outlet = String(form.get("outlet") ?? "");
  const account = String(form.get("account") ?? "");
  const date = String(form.get("date") ?? "");
  const amount = parseRupiah(String(form.get("amount") ?? ""));
  const note = String(form.get("note") ?? "").trim() || null;
  if (!outlet || !account) return { error: "Pilih rekening." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Isi tanggal saldo." };
  if (amount === null) return { error: "Isi saldo sesuai rekening koran, misalnya 174.624.844,50." };

  const supabase = await createUserClient();
  const { error } = await supabase.from("bank_balance_snapshots").upsert(
    { outlet_id: outlet, account_code: account, as_of_date: date, statement_balance: amount, note, created_by: user.id },
    { onConflict: "outlet_id,account_code,as_of_date" },
  );
  if (error) return { error: `Saldo tidak tersimpan: ${error.message}` };
  revalidatePath("/bank");
  return { ok: "Saldo tersimpan." };
}

export async function deleteBankBalance(form: FormData) {
  const user = await getCurrentUser();
  if (user?.role !== "owner" && user?.role !== "direksi") return;
  const id = Number(form.get("id"));
  if (!Number.isInteger(id)) return;
  const supabase = await createUserClient();
  await supabase.from("bank_balance_snapshots").delete().eq("id", id);
  revalidatePath("/bank");
}
