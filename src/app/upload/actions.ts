"use server";

import { revalidatePath } from "next/cache";
import { canUpload, getCurrentUser } from "@/lib/auth";
import { analyseReport, saveReport, type Analysis, type Confirmation, type SaveResult } from "@/lib/import/import-report";
import { createAdminClient } from "@/lib/supabase/admin";

const MAX_BYTES = 4 * 1024 * 1024;

async function readUpload(form: FormData): Promise<{ file: Buffer; name: string } | string> {
  const f = form.get("file");
  if (!(f instanceof File) || f.size === 0) return "Pilih file Excel (.xlsx) terlebih dahulu.";
  if (!f.name.toLowerCase().endsWith(".xlsx")) return "File harus berformat .xlsx (Excel), bukan PDF.";
  if (f.size > MAX_BYTES) return "File lebih dari 4 MB. Ekspor ulang dengan periode lebih pendek.";
  return { file: Buffer.from(await f.arrayBuffer()), name: f.name };
}

export async function previewUpload(form: FormData): Promise<{ error: string } | { analysis: Analysis }> {
  const user = await getCurrentUser();
  if (!canUpload(user)) return { error: "Hanya owner dan direksi yang bisa mengunggah report." };
  const upload = await readUpload(form);
  if (typeof upload === "string") return { error: upload };
  try {
    return { analysis: await analyseReport(createAdminClient(), upload.file, upload.name) };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export async function confirmUpload(form: FormData): Promise<{ error: string } | { result: SaveResult }> {
  const user = await getCurrentUser();
  if (!canUpload(user) || !user) return { error: "Hanya owner dan direksi yang bisa mengunggah report." };
  const upload = await readUpload(form);
  if (typeof upload === "string") return { error: upload };
  const confirmations = form.getAll("confirm").map(String) as Confirmation[];
  try {
    const result = await saveReport(createAdminClient(), upload.file, upload.name, {
      uploadedBy: user.id,
      isOwner: user.role === "owner",
      confirmations,
    });
    if (result.ok) revalidatePath("/upload");
    return { result };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
