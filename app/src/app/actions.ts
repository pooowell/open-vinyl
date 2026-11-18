"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAccount, requestLoginLink, requireAccount, safeNext, signOut } from "@/lib/auth";
import { CatalogError, describePressing, lookupBarcode, type BarcodeResult } from "@/lib/catalog";
import * as db from "@/lib/collection";

// Every action re-reads the session itself; nothing from the client is trusted for who you are.

export type FormState = { error?: string; sent?: string } | undefined;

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

export async function saveProfile(_prev: FormState, form: FormData): Promise<FormState> {
  const account = await getAccount();
  if (!account) redirect("/login");
  const handle = String(form.get("handle") ?? "").trim().toLowerCase().replace(/^@/, "");
  const error = await db.setProfile(account.id, handle, String(form.get("display_name") ?? "").trim());
  if (error) return { error };
  redirect(safeNext(form.get("next")));
}

export async function logout(): Promise<void> {
  await signOut();
  redirect("/");
}

// ------------------------------------------------------------------ scanning

export type LookupState =
  | { status: "idle" }
  | { status: "error"; barcode: string; message: string }
  | ({ status: "found"; barcode: string } & BarcodeResult);

/** Barcode -> albums, via the public API. */
export async function lookup(barcode: string): Promise<LookupState> {
  await requireAccount("/scan");
  const clean = barcode.replace(/[^\d]/g, "");
  try {
    const result = await lookupBarcode(clean);
    return { status: "found", barcode: clean, match: result.match, albums: result.albums };
  } catch (e) {
    if (e instanceof CatalogError) return { status: "error", barcode: clean, message: e.message };
    return { status: "error", barcode: clean, message: "The catalog isn't reachable right now. Try again in a moment." };
  }
}

/**
 * Add an album (and optionally one of its pressings) to your collection. The album and pressing
 * are looked up again on the server, so the client can't add made-up titles.
 */
export async function addToCollection(barcode: string, albumId: string, releaseId: number | null) {
  const account = await requireAccount("/scan");
  const result = await lookupBarcode(barcode);
  const album = result.albums.find((a) => a.id === albumId);
  if (!album) return { ok: false as const, message: "That album doesn't match this barcode." };
  const pressing = releaseId ? album.pressings?.items.find((p) => p.id === releaseId) : undefined;
  if (releaseId && !pressing) return { ok: false as const, message: "That pressing doesn't match this barcode." };
  const outcome = await db.addItem(account.id, {
    album_id: album.id,
    release_id: pressing?.id ?? null,
    barcode,
    title: album.title,
    artist: album.artist,
    year: album.year,
    cover_url: album.cover,
    pressing_label: pressing ? describePressing(pressing) : null,
  });
  revalidatePath("/collection");
  return { ok: true as const, outcome };
}

export async function removeFromCollection(form: FormData): Promise<void> {
  const account = await requireAccount("/collection");
  await db.removeItem(account.id, Number(form.get("item_id")));
  revalidatePath("/collection");
}

export async function newShareLink(): Promise<void> {
  const account = await requireAccount("/collection");
  await db.rotateShareToken(account.id, randomBytes(16).toString("base64url"));
  revalidatePath("/collection");
}

// ------------------------------------------------------------------ friends

export async function addFriend(_prev: FormState, form: FormData): Promise<FormState> {
  const account = await requireAccount("/friends");
  const handle = String(form.get("handle") ?? "").trim().toLowerCase().replace(/^@/, "");
  const other = await db.accountByHandle(handle);
  if (!other) return { error: `No one is called @${handle}.` };
  if (other.id === account.id) return { error: "That's you." };
  const state = await db.requestFriend(account.id, other.id);
  revalidatePath("/friends");
  return { sent: state === "accepted" ? `You and @${handle} are now friends.` : `Request sent to @${handle}.` };
}

/** Friend request from a shared collection page (or accept theirs). */
export async function befriend(form: FormData): Promise<void> {
  const account = await requireAccount("/friends");
  const otherId = Number(form.get("account_id"));
  await db.requestFriend(account.id, otherId);
  revalidatePath("/friends");
  revalidatePath(String(form.get("path") ?? "/friends"));
}

export async function acceptRequest(form: FormData): Promise<void> {
  const account = await requireAccount("/friends");
  await db.acceptFriend(account.id, Number(form.get("account_id")));
  revalidatePath("/friends");
}

export async function removeFriendship(form: FormData): Promise<void> {
  const account = await requireAccount("/friends");
  await db.removeFriend(account.id, Number(form.get("account_id")));
  revalidatePath("/friends");
}
