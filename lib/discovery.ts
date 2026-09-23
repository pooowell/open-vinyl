import { albumId, normalizeText } from "@/lib/album";
import {
  workIdentity,
  type CatalogRecord,
  type LibraryRecord,
} from "@/lib/library";

export const discoveryGroups = {
  related: "Related artists",
  artist: "Artist albums",
  popular: "Popular on Discogs",
} as const;
export type DiscoveryGroup = keyof typeof discoveryGroups;
export interface DiscoveryCandidate {
  catalog: CatalogRecord;
  have: number;
  want: number;
  popular: boolean;
  popularRank?: number;
}
export interface DiscoveryResult {
  records: CatalogRecord[];
  groups: Record<DiscoveryGroup, string[]>;
  personalized: boolean;
}
export interface DiscoveryQuery {
  type: "master" | "release";
  sort: "have" | "want";
  page: number;
  popular: boolean;
  artist?: string;
  style?: string;
  genre?: string;
}
function artistKey(value: string) {
  return normalizeText(value)
    .replace(/[®™]/g, "")
    .replace(/^the /, "")
    .trim();
}
function profile(library: LibraryRecord[]) {
  const albums = new Map<string, CatalogRecord>();
  for (const record of library) {
    if (record.owned) albums.set(workIdentity(record.catalog), record.catalog);
  }
  const owned = [...albums.values()];
  const counts = (field: "artist" | "styles" | "genres") => {
    const values = new Map<string, { name: string; count: number }>();
    for (const record of owned) {
      const entries = field === "artist" ? [record.artist] : record[field];
      for (const name of new Set(entries)) {
        const key = field === "artist" ? artistKey(name) : normalizeText(name);
        const current = values.get(key);
        values.set(key, {
          name: current?.name || name,
          count: (current?.count || 0) + 1,
        });
      }
    }
    return values;
  };
  return {
    owned,
    artists: counts("artist"),
    styles: counts("styles"),
    genres: counts("genres"),
  };
}
function rankedNames(values: Map<string, { name: string; count: number }>) {
  return [...values.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .map((value) => value.name);
}
function rotate(values: string[], offset: number, count: number) {
  return Array.from(
    { length: Math.min(count, values.length) },
    (_, i) => values[(offset + i) % values.length],
  );
}

/** Use the whole collection; each page costs at most six cached Discogs searches. */
export function discoveryQueries(
  library: LibraryRecord[],
  page = 1,
): DiscoveryQuery[] {
  const taste = profile(library);
  const index = Math.max(0, page - 1);
  const queries: DiscoveryQuery[] = [
    { type: "release", sort: "have", page: (index % 5) + 1, popular: true },
    { type: "master", sort: "have", page: (index % 5) + 1, popular: true },
  ];
  if (!taste.owned.length) return queries;
  const styles = rankedNames(taste.styles);
  const tags = styles.length ? styles : rankedNames(taste.genres);
  for (const tag of rotate(tags, index * 2, 2)) {
    queries.push({
      type: "master",
      sort: "have",
      page: (Math.floor((index * 2) / Math.max(1, tags.length)) % 3) + 1,
      popular: false,
      ...(styles.length ? { style: tag } : { genre: tag }),
    });
  }
  for (const artist of rotate(rankedNames(taste.artists), index * 2, 2)) {
    queries.push({
      type: "master",
      sort: "have",
      page: 1,
      popular: false,
      artist,
    });
  }
  return queries;
}

export function rankDiscovery(
  candidates: DiscoveryCandidate[],
  library: LibraryRecord[],
  limit = 36,
): DiscoveryResult {
  const taste = profile(library);
  const excluded = new Set(
    library
      .filter((r) => r.owned || r.wanted || r.dismissed)
      .flatMap((r) => [
        workIdentity(r.catalog),
        albumId(artistKey(r.catalog.artist), r.catalog.title),
      ]),
  );
  const unique = new Map<string, DiscoveryCandidate>();
  for (const candidate of candidates) {
    const record = candidate.catalog;
    const key = workIdentity(record);
    if (
      !record.formats.includes("Album") ||
      record.formats.some((format) =>
        ["Unofficial Release", "Compilation", "Box Set"].includes(format),
      ) ||
      excluded.has(key) ||
      excluded.has(albumId(artistKey(record.artist), record.title))
    )
      continue;
    const previous = unique.get(key);
    unique.set(
      key,
      previous
        ? {
            ...(candidate.have > previous.have ? candidate : previous),
            have: Math.max(candidate.have, previous.have),
            want: Math.max(candidate.want, previous.want),
            popular: candidate.popular || previous.popular,
            popularRank: Math.min(
              candidate.popularRank ?? Infinity,
              previous.popularRank ?? Infinity,
            ),
          }
        : candidate,
    );
  }
  const styleMax = Math.max(
    1,
    ...[...taste.styles.values()].map((v) => v.count),
  );
  const genreMax = Math.max(
    1,
    ...[...taste.genres.values()].map((v) => v.count),
  );
  const scored = [...unique.values()].map((candidate) => {
    const record = candidate.catalog;
    const style = record.styles
      .map((name) =>
        Math.sqrt(
          (taste.styles.get(normalizeText(name))?.count || 0) / styleMax,
        ),
      )
      .sort((a, b) => b - a)
      .slice(0, 3)
      .reduce((a, b) => a + b, 0);
    const genre = record.genres.reduce(
      (sum, name) =>
        sum + (taste.genres.get(normalizeText(name))?.count || 0) / genreMax,
      0,
    );
    const popularity =
      Math.log1p(candidate.have) + 0.25 * Math.log1p(candidate.want);
    return {
      ...candidate,
      artist: artistKey(record.artist),
      known: taste.artists.has(artistKey(record.artist)),
      affinity: style * 18 + Math.min(genre, 2) * 4,
      popularity,
    };
  });
  const compare = (a: (typeof scored)[number], b: (typeof scored)[number]) =>
    b.affinity + b.popularity - (a.affinity + a.popularity) ||
    b.have - a.have ||
    a.catalog.id.localeCompare(b.catalog.id);
  const pools = {
    related: scored.filter((c) => !c.known && c.affinity > 0).sort(compare),
    artist: scored.filter((c) => c.known).sort(compare),
    popular: scored
      .filter((c) => c.popular)
      .sort(
        (a, b) =>
          (a.popularRank ?? Infinity) - (b.popularRank ?? Infinity) ||
          b.have - a.have ||
          b.want - a.want ||
          a.catalog.id.localeCompare(b.catalog.id),
      ),
  };
  const groups: DiscoveryResult["groups"] = {
    related: [],
    artist: [],
    popular: [],
  };
  const records: CatalogRecord[] = [];
  const seen = new Set<string>();
  const artists = new Map<string, number>();
  const order: DiscoveryGroup[] = taste.owned.length
    ? ["related", "artist", "popular"]
    : ["popular"];
  // Interleave the three sources. Caps prevent one artist or one source dominating.
  while (records.length < limit) {
    let added = false;
    for (const group of order) {
      if (records.length >= limit) break;
      const next = pools[group].find((candidate) => {
        const album = albumId(candidate.artist, candidate.catalog.title);
        const artistCount = artists.get(candidate.artist) || 0;
        return (
          !seen.has(workIdentity(candidate.catalog)) &&
          !seen.has(album) &&
          artistCount < (group === "related" ? 1 : 2)
        );
      });
      if (!next) continue;
      const record = {
        ...next.catalog,
        formats: ["Vinyl", "Album"],
        reasons: [],
      };
      records.push(record);
      groups[group].push(record.id);
      seen.add(workIdentity(record));
      seen.add(albumId(next.artist, record.title));
      artists.set(next.artist, (artists.get(next.artist) || 0) + 1);
      added = true;
    }
    if (!added) break;
  }
  return { records, groups, personalized: taste.owned.length > 0 };
}
