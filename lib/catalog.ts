import { unstable_cache } from "next/cache";
import { ApiError } from "@/lib/api";
import { databaseConfigured, getDb } from "@/lib/db";
import { albumId } from "@/lib/album";
import {
  discoveryQueries,
  rankDiscovery,
  type DiscoveryCandidate,
  type DiscoveryQuery,
} from "@/lib/discovery";
import {
  conditionEstimate,
  validMoney,
  type Valuation,
} from "@/lib/conditions";
import type { PressingOption } from "@/lib/pressings";
import {
  catalogSchema,
  type CatalogRecord,
  type LibraryRecord,
} from "@/lib/library";

interface SearchHit {
  id: number;
  type?: "release" | "master";
  community?: { have?: number; want?: number };
  master_id?: number;
  title: string;
  year?: string;
  cover_image?: string;
  thumb?: string;
  country?: string;
  label?: string[];
  catno?: string;
  genre?: string[];
  style?: string[];
  format?: string[];
}
interface SearchResponse {
  results: SearchHit[];
  pagination: { page: number; pages: number };
}
interface Release {
  id: number;
  master_id?: number;
  title: string;
  artists: { name: string }[];
  year?: number;
  country?: string;
  labels?: { name: string; catno: string }[];
  images?: { uri: string }[];
  genres?: string[];
  styles?: string[];
  formats?: {
    name: string;
    descriptions?: string[];
    text?: string;
    qty?: string;
  }[];
  notes?: string;
  identifiers?: { type: string; value: string; description?: string }[];
  companies?: { name: string; entity_type_name: string }[];
  tracklist?: {
    position: string;
    title: string;
    duration: string;
    type_?: string;
  }[];
}
let localWindow = 0,
  localCount = 0;
async function consumeBudget() {
  const window = Math.floor(Date.now() / 60_000);
  let count;
  if (databaseConfigured()) {
    const result = await getDb().query(
      "INSERT INTO vinyl_api_budgets (bucket, window_id, count) VALUES ('discogs', $1, 1) ON CONFLICT (bucket) DO UPDATE SET count = CASE WHEN vinyl_api_budgets.window_id = $1 THEN vinyl_api_budgets.count + 1 ELSE 1 END, window_id = $1 RETURNING count",
      [window],
    );
    count = result.rows[0].count;
  } else {
    if (localWindow !== window) {
      localWindow = window;
      localCount = 0;
    }
    count = ++localCount;
  }
  if (count > 40)
    throw new ApiError(
      "Discogs rate limit reached. Try again in a minute.",
      429,
    );
}
async function requestCatalog<T>(
  endpoint: string,
): Promise<{ data: T; fetchedAt: number }> {
  if (!process.env.DISCOGS_TOKEN)
    throw new ApiError("Record search is not connected yet.", 503);
  return unstable_cache(
    async () => {
      await consumeBudget();
      const response = await fetch(`https://api.discogs.com${endpoint}`, {
        headers: {
          Authorization: `Discogs token=${process.env.DISCOGS_TOKEN}`,
          "User-Agent": "VinylDestination/1.0",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      });
      if (response.status === 429)
        throw new ApiError(
          "Discogs rate limit reached. Try again in a minute.",
          429,
        );
      if (
        !response.ok &&
        endpoint.startsWith("/marketplace/price_suggestions/") &&
        [403, 404].includes(response.status)
      ) {
        const detail = await response.json().catch(() => ({}));
        if (
          typeof detail.message === "string" &&
          /seller settings/i.test(detail.message)
        )
          throw new ApiError(
            "Complete your Discogs seller settings to enable estimates.",
            424,
          );
        throw new ApiError(
          "Discogs has no price suggestion for this pressing.",
          404,
        );
      }
      if (!response.ok)
        throw new ApiError(
          "Discogs couldn’t load these records. Please try again.",
          502,
        );
      return { data: (await response.json()) as T, fetchedAt: Date.now() };
    },
    ["vinyl-catalog-v1", endpoint],
    { revalidate: 60 * 60 * 5 },
  )();
}
function validImage(image?: string) {
  try {
    return image &&
      ["i.discogs.com", "img.discogs.com"].includes(new URL(image).hostname)
      ? image
      : undefined;
  } catch {
    return undefined;
  }
}
function cleanArtist(name: string) {
  const aliases = name.split(" = ").map((value) =>
    value
      .replace(/\*$/, "")
      .replace(/\s+\(\d+\)$/, "")
      .trim(),
  );
  return aliases.find((value) => /^[\x20-\x7E]+$/.test(value)) || aliases[0];
}
function mapHit(hit: SearchHit, fetchedAt: number): CatalogRecord {
  const divider = hit.title.indexOf(" - ");
  return catalogSchema.parse({
    id: `release:${hit.id}`,
    releaseId: hit.id,
    masterId: hit.master_id || undefined,
    artist: cleanArtist(divider < 0 ? "Various" : hit.title.slice(0, divider)),
    title: divider < 0 ? hit.title : hit.title.slice(divider + 3),
    year: hit.year?.toString(),
    image: validImage(hit.cover_image || hit.thumb),
    label: hit.label?.[0],
    catalogNumber: hit.catno,
    country: hit.country,
    genres: hit.genre,
    styles: hit.style,
    formats: hit.format,
    source: "discogs",
    fetchedAt,
  });
}
export async function searchCatalog(
  query: string,
  page = 1,
  filter?: { artist?: string; style?: string; genre?: string },
  pageSize = 24,
) {
  const params = new URLSearchParams({
    format: "Vinyl",
    type: "release",
    per_page: String(pageSize),
    page: String(page),
  });
  if (query) params.set(/^\d{8,14}$/.test(query) ? "barcode" : "q", query);
  for (const [key, value] of Object.entries(filter || {}))
    if (value) params.set(key, value);
  const { data, fetchedAt } = await requestCatalog<SearchResponse>(
    `/database/search?${params}`,
  );
  return {
    records: data.results.map((hit) => mapHit(hit, fetchedAt)),
    hasMore: data.pagination.page < data.pagination.pages,
  };
}
export async function catalogDetail(releaseId: number) {
  const { data: release, fetchedAt } = await requestCatalog<Release>(
    `/releases/${releaseId}`,
  );
  const catalog = catalogSchema.parse({
    id: `release:${release.id}`,
    releaseId: release.id,
    masterId: release.master_id || undefined,
    artist: release.artists.map((a) => cleanArtist(a.name)).join(", "),
    title: release.title,
    year: release.year ? String(release.year) : undefined,
    image: validImage(release.images?.[0]?.uri),
    label: release.labels?.[0]?.name,
    catalogNumber: release.labels?.[0]?.catno,
    country: release.country,
    genres: release.genres,
    styles: release.styles,
    formats: release.formats?.flatMap((f) => [
      f.name,
      ...(f.descriptions || []),
      ...(f.text ? [f.text] : []),
    ]),
    source: "discogs",
    fetchedAt,
  });
  return {
    catalog,
    pressing: {
      catalog,
      notes: (release.notes || "").slice(0, 12000),
      identifiers: (release.identifiers || []).slice(0, 60),
      companies: (release.companies || [])
        .filter((company) =>
          /Pressed By|Manufactured By|Mastered At|Remastered At/.test(
            company.entity_type_name,
          ),
        )
        .map((company) => ({
          name: company.name,
          role: company.entity_type_name,
        })),
    } satisfies PressingOption,
    tracks: (release.tracklist || [])
      .filter((t) => t.type_ !== "heading")
      .map((t) => ({
        position: t.position,
        title: t.title,
        duration: t.duration,
      })),
  };
}

export async function catalogPressings(catalog: CatalogRecord, page = 1) {
  // Small pages keep detail hydration within the shared Discogs request budget.
  const result =
    catalog.masterId && !catalog.barcode
      ? await masterPressings(catalog, page)
      : await searchCatalog(
          catalog.barcode || `${catalog.artist} ${catalog.title}`,
          page,
          undefined,
          6,
        );
  const matches = result.records.filter((candidate) =>
    catalog.masterId
      ? candidate.masterId === catalog.masterId
      : albumId(candidate.artist, candidate.title) ===
        albumId(catalog.artist, catalog.title),
  );
  const details = await Promise.allSettled(
    matches.map((candidate) => catalogDetail(candidate.releaseId!)),
  );
  return {
    pressings: matches.map((candidate, i): PressingOption => {
      const detail = details[i];
      return detail.status === "fulfilled"
        ? detail.value.pressing
        : {
            catalog: candidate,
            notes:
              "Pressing notes couldn’t load. Open Discogs to compare this edition.",
            identifiers: [],
            companies: [],
          };
    }),
    hasMore: result.hasMore,
  };
}

async function masterPressings(catalog: CatalogRecord, page: number) {
  const { data, fetchedAt } = await requestCatalog<{
    versions: {
      id: number;
      country?: string;
      label?: string;
      catno?: string;
      released?: string;
      format?: string;
      thumb?: string;
    }[];
    pagination: { page: number; pages: number };
  }>(
    `/masters/${catalog.masterId}/versions?format=Vinyl&per_page=6&page=${page}`,
  );
  return {
    records: data.versions.map((version) =>
      catalogSchema.parse({
        ...catalog,
        id: `release:${version.id}`,
        releaseId: version.id,
        country: version.country,
        label: version.label,
        catalogNumber: version.catno,
        year: version.released?.slice(0, 4),
        formats: ["Vinyl", ...(version.format?.split(", ") || [])],
        image: validImage(version.thumb) || catalog.image,
        fetchedAt,
      }),
    ),
    hasMore: data.pagination.page < data.pagination.pages,
  };
}

export async function catalogValuation(
  releaseId: number,
  condition: string,
  sealed: boolean,
): Promise<Valuation> {
  const basis = conditionEstimate({}, condition, sealed);
  const base = {
    checkedAt: Date.now(),
    grade: basis.grade,
    assumedMint: sealed,
  };
  if (!basis.grade) return { ...base, state: "ungraded" };
  const [suggestions, stats] = await Promise.allSettled([
    requestCatalog<Record<string, unknown>>(
      `/marketplace/price_suggestions/${releaseId}`,
    ),
    requestCatalog<{ lowest_price?: unknown; num_for_sale?: number }>(
      `/marketplace/stats/${releaseId}?curr_abbr=USD`,
    ),
  ]);
  const asking =
    stats.status === "fulfilled"
      ? validMoney(stats.value.data.lowest_price)
      : undefined;
  const forSale =
    stats.status === "fulfilled" ? stats.value.data.num_for_sale : undefined;
  if (suggestions.status === "rejected") {
    const status =
      suggestions.reason instanceof ApiError ? suggestions.reason.status : 503;
    return {
      ...base,
      asking,
      forSale,
      state:
        status === 424
          ? "seller_setup_required"
          : status === 404
            ? "no_sales"
            : "unavailable",
    };
  }
  const estimate = conditionEstimate(
    suggestions.value.data,
    condition,
    sealed,
  ).estimate;
  return {
    ...base,
    checkedAt: suggestions.value.fetchedAt,
    asking,
    forSale,
    estimate,
    state: estimate ? "available" : "no_sales",
  };
}
async function discoverySearch(
  query: DiscoveryQuery,
): Promise<DiscoveryCandidate[]> {
  const params = new URLSearchParams({
    type: query.type,
    format: "Vinyl",
    sort: query.sort,
    sort_order: "desc",
    per_page: "60",
    page: String(query.page),
  });
  for (const field of ["artist", "style", "genre"] as const) {
    if (query[field]) params.set(field, query[field]);
  }
  const { data, fetchedAt } = await requestCatalog<SearchResponse>(
    `/database/search?${params}`,
  );
  return data.results.map((hit, index) => {
    const details = mapHit(hit, fetchedAt);
    const masterId =
      hit.type === "master" ? hit.id : hit.master_id || undefined;
    return {
      catalog: catalogSchema.parse({
        ...details,
        id: masterId
          ? `master:${masterId}`
          : `album:${albumId(details.artist, details.title)}`,
        masterId,
        releaseId: undefined,
        country: undefined,
        label: undefined,
        catalogNumber: undefined,
        year: hit.type === "master" ? details.year : undefined,
      }),
      have: Math.max(0, hit.community?.have || 0),
      want: Math.max(0, hit.community?.want || 0),
      popular: query.popular,
      popularRank: query.popular ? index : undefined,
    };
  });
}

export async function discoverCatalog(library: LibraryRecord[], page = 1) {
  const batches = await Promise.allSettled(
    discoveryQueries(library, page).map(discoverySearch),
  );
  const successes = batches.filter((batch) => batch.status === "fulfilled");
  if (!successes.length) {
    const failed = batches.find((batch) => batch.status === "rejected");
    throw (
      failed?.reason ||
      new ApiError("Recommendations are unavailable. Try again.", 503)
    );
  }
  return rankDiscovery(
    successes.flatMap((batch) => batch.value),
    library,
  );
}
