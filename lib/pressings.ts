import {
  catalogSchema,
  recordSchema,
  workIdentity,
  type CatalogRecord,
  type LibraryRecord,
} from "@/lib/library";

export interface PressingOption {
  catalog: CatalogRecord;
  notes: string;
  identifiers: { type: string; value: string; description?: string }[];
  companies: { name: string; role: string }[];
}

export function pressingSummary(option: PressingOption) {
  const lines = option.notes
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const clues = lines.filter((line) =>
    /made in|manufactured in|different than|different from|hype sticker|catalog number|colou?r|limited/i.test(
      line,
    ),
  );
  return (clues.length ? clues.slice(0, 2) : lines.slice(0, 1)).join(" · ");
}

/** An album match is intentionally not a claim about a particular pressing. */
export function groupBarcodeResults(
  records: CatalogRecord[],
  barcode?: string,
): CatalogRecord[] {
  const groups = new Map<string, CatalogRecord[]>();
  for (const record of records) {
    const key = workIdentity(record);
    const group = groups.get(key) || [];
    if (!group.some((r) => r.id === record.id)) group.push(record);
    groups.set(key, group);
  }
  return [...groups].map(([key, matches]) =>
    catalogSchema.parse({
      ...matches[0],
      id: `album:${key}`,
      releaseId: undefined,
      barcode,
      pressingCount: matches.length,
      year: undefined,
      country: undefined,
      catalogNumber: undefined,
      label: undefined,
      formats: [],
    }),
  );
}

export function findLibraryRecord(
  catalog: CatalogRecord,
  records: LibraryRecord[],
) {
  const exact = records.find((r) => r.id === catalog.id);
  if (exact) return exact;
  if (!catalog.releaseId)
    return (
      records.find(
        (r) => r.owned && workIdentity(r.catalog) === workIdentity(catalog),
      ) ||
      records.find(
        (r) => r.wanted && workIdentity(r.catalog) === workIdentity(catalog),
      ) ||
      records.find((r) => workIdentity(r.catalog) === workIdentity(catalog))
    );
}

export function selectPressing(
  record: LibraryRecord,
  catalog: CatalogRecord,
  existing?: LibraryRecord,
): LibraryRecord {
  if (!catalog.releaseId) throw new Error("Choose a specific pressing first.");
  const id = `release:${catalog.releaseId}`;
  if (existing && existing.id !== record.id && existing.owned)
    throw new Error(
      "This pressing is already in your collection. Open that copy to update its condition or copy count.",
    );
  return recordSchema.parse({
    ...record,
    id,
    catalog: {
      ...catalog,
      id,
      barcode: record.catalog.barcode || catalog.barcode,
    },
    setupPending: false,
    notes: [...new Set([record.notes, existing?.notes].filter(Boolean))].join(
      "\n\n",
    ),
    location: record.location || existing?.location || "",
    quantity: Math.max(record.quantity, existing?.quantity || 1),
    condition: record.condition || existing?.condition || "",
    sleeveCondition: record.sleeveCondition || existing?.sleeveCondition || "",
    sealed: record.sealed || existing?.sealed || false,
  });
}
