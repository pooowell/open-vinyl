import "server-only";

// Client for the Open Vinyl API. The app has no private access to the catalog.
const API = process.env.OPENVINYL_API_URL ?? "http://127.0.0.1:8765";

export type Pressing = {
  id: number;
  country: string | null;
  year: number | null;
  label: { name: string; catno: string | null }[];
  format: string[];
  format_text: string | null;
};

export type Album = {
  id: string;
  artist: string | null;
  title: string;
  year: number | null;
  cover: string | null;
  genres: string[];
  vinyl_versions: number;
  pressings?: { matched: number; of_vinyl_versions: number; items: Pressing[] };
};

export type BarcodeResult = {
  match: "one_pressing" | "one_album" | "several_albums" | "none";
  albums: Album[];
};

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { cache: "no-store" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new CatalogError(res.status, body.detail ?? `catalog API returned ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export class CatalogError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const lookupBarcode = (barcode: string) =>
  get<BarcodeResult & { query: unknown }>(`/v1/albums?barcode=${encodeURIComponent(barcode)}`);

export const getAlbum = (id: string) => get<Album>(`/v1/albums/${encodeURIComponent(id)}`);

/** "US 2017 · Columbia 88985462631" */
export function describePressing(p: Pressing): string {
  const where = [p.country, p.year].filter(Boolean).join(" ");
  const label = p.label[0] ? [p.label[0].name, p.label[0].catno].filter(Boolean).join(" ") : "";
  const extra = p.format_text ? ` · ${p.format_text}` : "";
  return [where, label].filter(Boolean).join(" · ") + extra;
}
