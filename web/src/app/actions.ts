"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requestLoginLink, requireDeveloper, safeNext, signOut } from "@/lib/auth";
import { createKey, revokeKey } from "@/lib/keys";

export type FormState = { error?: string; sent?: string; key?: string } | undefined;

export async function requestLink(_prev: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter a valid email address." };
  try {
    await requestLoginLink(email, safeNext(form.get("next")));
  } catch (e) {
    return { error: (e as Error).message };
  }
  return { sent: email };
}

export async function logout(): Promise<void> {
  await signOut();
  redirect("/");
}

export async function newKey(_prev: FormState, form: FormData): Promise<FormState> {
  const dev = await requireDeveloper();
  const name = String(form.get("name") ?? "").trim().slice(0, 60);
  if (!name) return { error: "Give the key a name, like the app or server that will use it." };
  try {
    const key = await createKey(dev.id, name);
    revalidatePath("/dashboard");
    return { key };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function revoke(form: FormData): Promise<void> {
  const dev = await requireDeveloper();
  await revokeKey(dev.id, Number(form.get("key_id")));
  revalidatePath("/dashboard");
}
