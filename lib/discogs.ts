import { albumId } from "@/lib/album";
import type { AlbumDetails, AlbumTrack, DiscogsAlbum, StoredAlbum } from "@/lib/types";

const DISCOGS_API_URL = "https://api.discogs.com";

interface DiscogsSearchParams {
  query?: string;
  artist?: string;
  title?: string;
  limit?: number;
}

interface DiscogsSearchResult {
  id: number;
  title: string;
  year?: string;
  thumb?: string;
  cover_image?: string;
  uri?: string;
  resource_url?: string;
  format?: string[];
}

interface DiscogsSearchResponse {
  results: DiscogsSearchResult[];
}

interface DiscogsRelease {
  id: number;
  title: string;
  year?: number;
  released?: string;
  country?: string;
  uri?: string;
  images?: Array<{ uri?: string; resource_url?: string }>;
  labels?: Array<{ name?: string }>;
  artists?: Array<{ name?: string }>;
  genres?: string[];
  styles?: string[];
  formats?: Array<{ name?: string; descriptions?: string[] }>;
  tracklist?: Array<{
    position?: string;
    title?: string;
    duration?: string;
    type_?: string;
  }>;
}

export async function searchDiscogs(params: DiscogsSearchParams): Promise<DiscogsAlbum[]> {
  const query = params.query || [params.artist, params.title].filter(Boolean).join(" ");
  if (!query.trim()) return [];

  const response = await discogsFetch<DiscogsSearchResponse>(
    `/database/search?q=${encodeURIComponent(query)}&format=Vinyl&type=release&per_page=${params.limit ?? 8}`
  );

  return response.results.map((result) => mapDiscogsResult(result, "discogs"));
}

export async function enrichAlbums(
  albums: Pick<StoredAlbum, "id" | "artist" | "title">[]
): Promise<Partial<StoredAlbum>[]> {
  const enriched: Partial<StoredAlbum>[] = [];

  for (const album of albums.slice(0, 30)) {
    const [match] = await searchDiscogs({ artist: album.artist, title: album.title, limit: 1 });
    enriched.push({
      id: album.id,
      image: match?.image,
      discogsUrl: match?.discogsUrl,
      discogsReleaseId: match?.discogsReleaseId,
      year: match?.year
    });
  }

  return enriched;
}

export async function getTrendingVinyl(limit = 12, page = 1): Promise<DiscogsAlbum[]> {
  if (!process.env.DISCOGS_TOKEN) {
    return pagedFallback(fallbackTrending, limit, page);
  }

  const response = await discogsFetch<DiscogsSearchResponse>(
    `/database/search?format=Vinyl&type=release&per_page=${limit}&page=${page}&sort=want&sort_order=desc`
  );

  return response.results.map((result) => mapDiscogsResult(result, "trending"));
}

export async function getClassicVinyl(limit = 12, page = 1): Promise<DiscogsAlbum[]> {
  if (!process.env.DISCOGS_TOKEN) {
    return pagedFallback(fallbackClassics, limit, page);
  }

  const response = await discogsFetch<DiscogsSearchResponse>(
    `/database/search?format=Vinyl&type=release&per_page=${limit}&page=${page}&sort=have&sort_order=desc`
  );

  return response.results.map((result) => mapDiscogsResult(result, "classic"));
}

export async function getAlbumDetails(
  album: Pick<StoredAlbum, "id" | "artist" | "title"> & {
    discogsUrl?: string;
    discogsReleaseId?: number;
    image?: string;
    year?: string;
  }
): Promise<AlbumDetails> {
  const releaseId =
    album.discogsReleaseId ?? releaseIdFromDiscogsUrl(album.discogsUrl ?? "");
  const resolvedReleaseId =
    releaseId ?? (await searchDiscogs({ artist: album.artist, title: album.title, limit: 1 }))[0]?.discogsReleaseId;

  if (!resolvedReleaseId) {
    return {
      id: album.id,
      artist: album.artist,
      title: album.title,
      year: album.year,
      image: album.image,
      discogsUrl: album.discogsUrl,
      genres: [],
      styles: [],
      formats: [],
      tracklist: []
    };
  }

  const release = await discogsFetch<DiscogsRelease>(`/releases/${resolvedReleaseId}`);
  return mapReleaseDetails(album.id, release, album);
}

async function discogsFetch<T>(endpoint: string): Promise<T> {
  if (!process.env.DISCOGS_TOKEN) {
    throw new Error("DISCOGS_TOKEN is not configured");
  }

  const response = await fetch(`${DISCOGS_API_URL}${endpoint}`, {
    headers: {
      Authorization: `Discogs token=${process.env.DISCOGS_TOKEN}`,
      "User-Agent": "VinylDestination/0.1"
    }
  });

  if (response.status === 429) {
    throw new Error("Discogs rate limit exceeded. Try again in a minute.");
  }

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Discogs API error: ${error}`);
  }

  return response.json() as Promise<T>;
}

function mapDiscogsResult(
  result: DiscogsSearchResult,
  source: "discogs" | "trending" | "classic"
): DiscogsAlbum {
  const { artist, title } = splitDiscogsTitle(result.title);
  return {
    id: source === "discogs" ? `discogs-${result.id}` : albumId(artist, title),
    artist,
    title,
    year: result.year,
    image: result.cover_image || result.thumb,
    discogsUrl: discogsWebUrl(result.uri),
    discogsReleaseId: result.id,
    source,
    score: source === "classic" ? 70 : source === "trending" ? 60 : 40,
    reasons: [
      source === "classic" ? "Top 100" : "",
      source === "trending" ? "Trending" : "",
      source === "discogs" ? "Discogs" : ""
    ].filter(Boolean)
  };
}

function mapReleaseDetails(
  id: string,
  release: DiscogsRelease,
  fallbackAlbum: Pick<StoredAlbum, "artist" | "title"> & {
    discogsUrl?: string;
    image?: string;
    year?: string;
  }
): AlbumDetails {
  const { artist, title } = splitDiscogsTitle(release.title || `${fallbackAlbum.artist} - ${fallbackAlbum.title}`);
  const formats =
    release.formats?.flatMap((format) => [
      format.name,
      ...(format.descriptions ?? [])
    ]).filter((value): value is string => Boolean(value)) ?? [];

  return {
    id,
    artist: artist === "Unknown Artist" ? fallbackAlbum.artist : artist,
    title: title || fallbackAlbum.title,
    year: release.year ? String(release.year) : fallbackAlbum.year,
    image: release.images?.[0]?.uri || release.images?.[0]?.resource_url || fallbackAlbum.image,
    discogsUrl: discogsWebUrl(release.uri) ?? fallbackAlbum.discogsUrl,
    label: release.labels?.map((label) => label.name).filter(Boolean).join(", "),
    country: release.country,
    genres: release.genres ?? [],
    styles: release.styles ?? [],
    formats,
    tracklist: mapTracklist(release.tracklist ?? [])
  };
}

function mapTracklist(tracklist: NonNullable<DiscogsRelease["tracklist"]>): AlbumTrack[] {
  return tracklist
    .filter((track) => track.type_ !== "heading")
    .map((track) => ({
      position: track.position || "",
      title: track.title || "Untitled",
      duration: track.duration || undefined
    }));
}

function releaseIdFromDiscogsUrl(url: string): number | undefined {
  const match = url.match(/\/release\/(\d+)/);
  return match ? Number(match[1]) : undefined;
}

function discogsWebUrl(uri: string | undefined): string | undefined {
  if (!uri) return undefined;
  return uri.startsWith("http") ? uri : `https://www.discogs.com${uri}`;
}

function splitDiscogsTitle(value: string) {
  const parts = value.split(" - ");
  if (parts.length >= 2) {
    return {
      artist: parts[0].trim(),
      title: parts.slice(1).join(" - ").trim()
    };
  }

  return {
    artist: "Unknown Artist",
    title: value.trim()
  };
}

const fallbackClassics: DiscogsAlbum[] = [
  fallback("Miles Davis", "Kind Of Blue", "1959", "classic"),
  fallback("Pink Floyd", "The Dark Side Of The Moon", "1973", "classic"),
  fallback("Fleetwood Mac", "Rumours", "1977", "classic"),
  fallback("The Beatles", "Abbey Road", "1969", "classic"),
  fallback("Stevie Wonder", "Songs In The Key Of Life", "1976", "classic"),
  fallback("Nirvana", "Nevermind", "1991", "classic"),
  fallback("Radiohead", "OK Computer", "1997", "classic"),
  fallback("Talking Heads", "Remain In Light", "1980", "classic")
];

const fallbackTrending: DiscogsAlbum[] = [
  fallback("Charli XCX", "BRAT", "2024", "trending"),
  fallback("Chappell Roan", "The Rise And Fall Of A Midwest Princess", "2023", "trending"),
  fallback("Mk.gee", "Two Star & The Dream Police", "2024", "trending"),
  fallback("Kendrick Lamar", "GNX", "2024", "trending"),
  fallback("Sabrina Carpenter", "Short n' Sweet", "2024", "trending"),
  fallback("Fontaines D.C.", "Romance", "2024", "trending")
];

function fallback(
  artist: string,
  title: string,
  year: string,
  source: "classic" | "trending"
): DiscogsAlbum {
  return {
    id: albumId(artist, title),
    artist,
    title,
    year,
    source,
    score: source === "classic" ? 70 : 60,
    reasons: [source === "classic" ? "Top 100" : "Trending"]
  };
}

function pagedFallback(albums: DiscogsAlbum[], limit: number, page: number): DiscogsAlbum[] {
  const start = Math.max(0, page - 1) * limit;
  return albums.slice(start, start + limit);
}
