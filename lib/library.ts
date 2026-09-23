import { z } from "zod";
import { albumId } from "@/lib/album";

const text = z.string().trim().max(500);
const tags = z.array(text).max(40).default([]);
export const catalogSchema = z.object({
  id: z.string().min(1).max(600),
  artist: text.min(1),
  title: text.min(1),
  releaseId: z.number().int().positive().optional(),
  masterId: z.number().int().positive().optional(),
  barcode: z
    .string()
    .regex(/^\d{8,14}$/)
    .optional(),
  pressingCount: z.number().int().positive().optional(),
  year: z.string().max(4).optional(),
  image: z
    .url()
    .max(3000)
    .refine(
      (url) =>
        new URL(url).protocol === "https:" &&
        ["i.discogs.com", "img.discogs.com"].includes(new URL(url).hostname),
    )
    .optional(),
  label: text.optional(),
  catalogNumber: text.optional(),
  country: text.optional(),
  genres: tags,
  styles: tags,
  formats: tags,
  fetchedAt: z.number().nonnegative().optional(),
  source: z.enum(["discogs", "manual", "import"]),
  reasons: z.array(text).max(5).default([]),
});
export type CatalogRecord = z.infer<typeof catalogSchema>;
export const recordSchema = z
  .object({
    id: z.string().min(1).max(600),
    catalog: catalogSchema,
    owned: z.boolean(),
    wanted: z.boolean(),
    dismissed: z.boolean(),
    notes: z.string().max(5000).default(""),
    publicReview: z.string().trim().max(3000).default(""),
    rating: z.number().int().min(0).max(5).default(0),
    shareActivity: z.boolean().default(false),
    condition: z
      .enum(["", "M", "NM", "VG+", "VG", "G+", "G", "F", "P"])
      .default(""),
    sealed: z.boolean().default(false),
    sleeveCondition: z
      .enum([
        "",
        "M",
        "NM",
        "VG+",
        "VG",
        "G+",
        "G",
        "F",
        "P",
        "Generic",
        "No Cover",
      ])
      .default(""),
    setupPending: z.boolean().default(false),
    location: z.string().trim().max(200).default(""),
    quantity: z.number().int().min(1).max(100).default(1),
    addedAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    version: z.number().int().nonnegative(),
  })
  .refine(
    (record) => record.id === record.catalog.id,
    "Record identity does not match.",
  );
export type LibraryRecord = z.infer<typeof recordSchema>;
export type LibraryAction = "owned" | "wanted" | "dismissed";
export type SessionInfo = {
  mode: "cloud" | "local" | "login" | "setup" | "unconfigured";
  username: string;
  discogs: boolean;
};

export function catalogIdentity(
  record: Pick<CatalogRecord, "releaseId" | "id">,
): string {
  return record.releaseId ? `release:${record.releaseId}` : record.id;
}
export function workIdentity(record: CatalogRecord): string {
  return record.masterId
    ? `master:${record.masterId}`
    : albumId(record.artist, record.title);
}
export function newLibraryRecord(catalog: CatalogRecord): LibraryRecord {
  const id = catalogIdentity(catalog),
    now = new Date().toISOString();
  return {
    id,
    catalog: { ...catalog, id },
    owned: false,
    wanted: false,
    dismissed: false,
    notes: "",
    publicReview: "",
    rating: 0,
    shareActivity: false,
    condition: "",
    sealed: false,
    sleeveCondition: "",
    setupPending: false,
    location: "",
    quantity: 1,
    addedAt: now,
    updatedAt: now,
    version: 0,
  };
}
export function applyLibraryAction(
  record: LibraryRecord,
  action: LibraryAction,
): LibraryRecord {
  const next = { ...record, [action]: !record[action] };
  if (action === "owned" && next.owned) {
    next.wanted = false;
    next.shareActivity = true;
    next.dismissed = false;
  }
  if (action === "wanted" && next.wanted) next.dismissed = false;
  if (!record.owned && !record.wanted && (next.owned || next.wanted))
    next.addedAt = new Date().toISOString();
  return next;
}
export function pressingLine(record: CatalogRecord): string {
  if (record.barcode && !record.releaseId) return "Pressing details optional";
  return (
    [record.year, record.country, record.formats.slice(0, 2).join(", ")]
      .filter(Boolean)
      .join(" · ") || "Pressing not identified"
  );
}
export function discogsLink(record: CatalogRecord): string | undefined {
  if (record.releaseId)
    return `https://www.discogs.com/release/${record.releaseId}`;
  if (record.masterId)
    return `https://www.discogs.com/master/${record.masterId}`;
}

export function spotifyLink(record: Pick<CatalogRecord, "artist" | "title">) {
  // Discogs can include translated titles; search one title rather than both aliases.
  const titles = record.title.split(" = ").map((title) => title.trim());
  const title = titles.find((value) => /[a-z]/i.test(value)) || titles[0];
  return `https://open.spotify.com/search/${encodeURIComponent(`${record.artist} ${title}`)}`;
}

export interface ImportPreview {
  records: LibraryRecord[];
  duplicates: number;
  unresolved: number;
  skipped: number;
}
export function parseLibraryImport(input: unknown): ImportPreview {
  if (!input || typeof input !== "object")
    throw new Error("Choose a Vinyl Destination JSON backup.");
  const root = input as Record<string, unknown>;
  const raw: LibraryRecord[] = [];
  let skipped = 0;
  if (
    root.format === "vinyl-destination" &&
    root.version === 2 &&
    Array.isArray(root.records)
  ) {
    if (root.records.length > 5000)
      throw new Error("Import up to 5,000 records at a time.");
    for (const item of root.records) raw.push(recordSchema.parse(item));
  } else if (
    root.albums &&
    typeof root.albums === "object" &&
    !Array.isArray(root.albums)
  ) {
    const albums = Object.values(root.albums as Record<string, unknown>);
    if (albums.length > 5000)
      throw new Error("Import up to 5,000 records at a time.");
    for (const item of albums) {
      const parsed = z
        .object({
          artist: text.min(1),
          title: text.min(1),
          status: z.enum(["owned", "want", "dismissed"]).optional(),
          source: z.string().optional(),
          id: z.string(),
          year: z.string().optional(),
          discogsReleaseId: z.number().int().positive().optional(),
        })
        .safeParse(item);
      if (!parsed.success || !parsed.data.status) {
        skipped++;
        continue;
      }
      const a = parsed.data;
      // Old enrichment guessed the first release. Only explicit search selections are trusted.
      const releaseId =
        a.source === "discogs" && a.id === `discogs-${a.discogsReleaseId}`
          ? a.discogsReleaseId
          : undefined;
      const catalog = catalogSchema.parse({
        id: releaseId
          ? `release:${releaseId}`
          : `unresolved:${albumId(a.artist, a.title)}`,
        artist: a.artist,
        title: a.title,
        year: a.year?.slice(0, 4),
        releaseId,
        source: "import",
      });
      raw.push({
        ...newLibraryRecord(catalog),
        owned: a.status === "owned",
        wanted: a.status === "want",
        dismissed: a.status === "dismissed",
      });
    }
  } else
    throw new Error("This file is not a supported Vinyl Destination backup.");
  const unique = new Map<string, LibraryRecord>();
  for (const item of raw) {
    const id = catalogIdentity(item.catalog);
    const record = { ...item, id, catalog: { ...item.catalog, id } };
    const previous = unique.get(id);
    unique.set(id, previous ? mergeImportedRecord(previous, record) : record);
  }
  const records = [...unique.values()];
  return {
    records,
    duplicates: raw.length - records.length,
    unresolved: records.filter((r) => !r.catalog.releaseId).length,
    skipped,
  };
}
export function mergeImportedRecord(
  existing: LibraryRecord,
  incoming: LibraryRecord,
): LibraryRecord {
  return {
    ...existing,
    owned: existing.owned || incoming.owned,
    wanted: existing.wanted || incoming.wanted,
    dismissed: existing.dismissed || incoming.dismissed,
    notes: existing.notes || incoming.notes,
    location: existing.location || incoming.location,
    condition: existing.condition || incoming.condition,
    sealed: existing.sealed || incoming.sealed,
    sleeveCondition: existing.sleeveCondition || incoming.sleeveCondition,
    quantity: Math.max(existing.quantity, incoming.quantity),
  };
}
export function createLibraryExport(records: LibraryRecord[]) {
  return {
    format: "vinyl-destination",
    version: 2,
    exportedAt: new Date().toISOString(),
    records,
  };
}
