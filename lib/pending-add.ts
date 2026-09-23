import { z } from "zod";
import {
  catalogSchema,
  applyLibraryAction,
  newLibraryRecord,
  type CatalogRecord,
} from "@/lib/library";
import { findLibraryRecord } from "@/lib/pressings";
import { loadRecords, saveRecord } from "@/lib/library-client";
const key = "vinyl.pending-add.v1";
export const pendingAddSchema = z.object({
  catalog: catalogSchema,
  action: z.enum(["owned", "wanted"]),
  createdAt: z.number(),
});
export function rememberPendingAdd(
  catalog: CatalogRecord,
  action: "owned" | "wanted",
) {
  sessionStorage.setItem(
    key,
    JSON.stringify({ catalog, action, createdAt: Date.now() }),
  );
}
export function parsePendingAdd(raw: string | null, now = Date.now()) {
  if (!raw) return null;
  try {
    const value = pendingAddSchema.parse(JSON.parse(raw));
    return now - value.createdAt >= 0 && now - value.createdAt < 30 * 60_000
      ? value
      : null;
  } catch {
    return null;
  }
}
export async function completePendingAdd() {
  const pending = parsePendingAdd(sessionStorage.getItem(key));
  if (!pending) {
    sessionStorage.removeItem(key);
    return false;
  }
  const records = await loadRecords("cloud"),
    record =
      findLibraryRecord(pending.catalog, records) ||
      newLibraryRecord(pending.catalog);
  if (!record[pending.action]) {
    const next = applyLibraryAction(record, pending.action);
    if (pending.action === "owned") next.setupPending = !next.catalog.releaseId;
    await saveRecord("cloud", next);
  }
  sessionStorage.removeItem(key);
  return true;
}
