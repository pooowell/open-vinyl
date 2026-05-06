import JSZip from "jszip";
import { albumId, primaryArtist, splitArtists } from "@/lib/album";
import { buildAlbumCandidates } from "@/lib/recommendations";
import type { ImportResult, ImportSummary, NormalizedTrack } from "@/lib/types";

interface FilePayload {
  name: string;
  text: string;
}

export function parseCsv(input: string): Record<string, string>[] {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    const next = input[i + 1];

    if (char === '"' && inQuotes && next === '"') {
      field += '"';
      i += 1;
      continue;
    }

    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }

    if (char === "," && !inQuotes) {
      row.push(field);
      field = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && next === "\n") i += 1;
      row.push(field);
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
      continue;
    }

    field += char;
  }

  row.push(field);
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  if (rows.length === 0) return [];

  const headers = rows[0].map((header) => header.trim());
  return rows.slice(1).map((cells) =>
    Object.fromEntries(headers.map((header, index) => [header, (cells[index] ?? "").trim()]))
  );
}

export async function parseSpotifyFiles(files: File[]): Promise<ImportResult> {
  const payloads: FilePayload[] = [];
  const errors: string[] = [];

  for (const file of files) {
    try {
      if (file.name.toLowerCase().endsWith(".zip")) {
        payloads.push(...(await readZip(file)));
      } else {
        payloads.push({ name: file.name, text: await file.text() });
      }
    } catch (error) {
      errors.push(`${file.name}: ${message(error)}`);
    }
  }

  const tracks: NormalizedTrack[] = [];
  const summaries: ImportSummary[] = [];

  for (const payload of payloads) {
    const before = tracks.length;

    try {
      if (payload.name.toLowerCase().endsWith(".csv")) {
        tracks.push(...parseExportifyCsv(payload.text, payload.name));
      } else if (payload.name.toLowerCase().endsWith(".json")) {
        tracks.push(...parseSpotifyJson(payload.text, payload.name));
      }
    } catch (error) {
      errors.push(`${payload.name}: ${message(error)}`);
    }

    const importedTracks = tracks.slice(before);
    if (importedTracks.length > 0) {
      summaries.push({
        id: `${payload.name}-${Date.now()}-${before}`,
        fileName: payload.name,
        trackCount: importedTracks.length,
        albumCount: new Set(importedTracks.map((track) => albumKey(track)).filter(Boolean)).size,
        importedAt: Date.now()
      });
    }
  }

  const albums = buildAlbumCandidates(tracks, {});

  return {
    tracks,
    albums,
    summaries,
    errors
  };
}

async function readZip(file: File): Promise<FilePayload[]> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const payloads: FilePayload[] = [];
  const entries = Object.values(zip.files).filter((entry) => !entry.dir);

  for (const entry of entries) {
    const name = entry.name;
    const lower = name.toLowerCase();
    if (!lower.endsWith(".csv") && !lower.endsWith(".json")) continue;
    payloads.push({ name, text: await entry.async("string") });
  }

  return payloads;
}

function parseExportifyCsv(input: string, fileName: string): NormalizedTrack[] {
  const tracks: NormalizedTrack[] = [];

  for (const row of parseCsv(input)) {
    const title = pick(row, ["Track Name", "Track", "Name", "trackName"]);
    const artist = pick(row, ["Artist Name(s)", "Artist Name", "Artist", "artistName"]);
    const album = pick(row, ["Album Name", "Album", "albumName"]);
    if (!title || !artist) continue;

    tracks.push({
      title,
      artists: splitArtists(artist),
      album,
      albumArtist: pick(row, ["Album Artist Name(s)", "Album Artist", "albumArtist"]) || primaryArtist(splitArtists(artist)),
      playlistName: playlistNameFromFile(fileName),
      spotifyUri: pick(row, ["Track URI", "Track Uri", "URI", "uri"]),
      source: "exportify_csv"
    });
  }

  return tracks;
}

function parseSpotifyJson(input: string, fileName: string): NormalizedTrack[] {
  const data = JSON.parse(input) as unknown;
  return [
    ...parsePlaylistJson(data),
    ...parseYourLibraryJson(data),
    ...parseStreamingHistoryJson(data, fileName)
  ];
}

function parsePlaylistJson(data: unknown): NormalizedTrack[] {
  if (!isRecord(data) || !Array.isArray(data.playlists)) return [];

  const tracks: NormalizedTrack[] = [];
  for (const playlist of data.playlists) {
    if (!isRecord(playlist) || !Array.isArray(playlist.items)) continue;
    const playlistName = stringValue(playlist.name);

    for (const item of playlist.items) {
      const track = isRecord(item) && isRecord(item.track) ? item.track : item;
      if (!isRecord(track)) continue;

      const title = stringValue(track.trackName) || stringValue(track.name);
      const artist = stringValue(track.artistName) || stringValue(track.artist);
      const album = stringValue(track.albumName) || stringValue(track.album);
      if (!title || !artist) continue;

      tracks.push({
        title,
        artists: splitArtists(artist),
        album,
        albumArtist: primaryArtist(splitArtists(artist)),
        playlistName,
        spotifyUri: stringValue(track.trackUri) || stringValue(track.uri),
        source: "spotify_playlist"
      });
    }
  }

  return tracks;
}

function parseYourLibraryJson(data: unknown): NormalizedTrack[] {
  if (!isRecord(data)) return [];
  const rawTracks = Array.isArray(data.tracks) ? data.tracks : [];
  const tracks: NormalizedTrack[] = [];

  for (const item of rawTracks) {
    if (!isRecord(item)) continue;
    const title = stringValue(item.track) || stringValue(item.trackName) || stringValue(item.name);
    const artist = stringValue(item.artist) || stringValue(item.artistName);
    const album = stringValue(item.album) || stringValue(item.albumName);
    if (!title || !artist) continue;

    tracks.push({
      title,
      artists: splitArtists(artist),
      album,
      albumArtist: primaryArtist(splitArtists(artist)),
      spotifyUri: stringValue(item.uri),
      source: "spotify_library"
    });
  }

  return tracks;
}

function parseStreamingHistoryJson(data: unknown, fileName: string): NormalizedTrack[] {
  if (!Array.isArray(data)) return [];
  const lower = fileName.toLowerCase();
  if (!lower.includes("stream") && !data.some(looksLikeStreamingRow)) return [];
  const tracks: NormalizedTrack[] = [];

  for (const item of data) {
    if (!isRecord(item)) continue;
    const title =
      stringValue(item.master_metadata_track_name) ||
      stringValue(item.trackName) ||
      stringValue(item.track_name);
    const artist =
      stringValue(item.master_metadata_album_artist_name) ||
      stringValue(item.artistName) ||
      stringValue(item.artist_name);
    const album =
      stringValue(item.master_metadata_album_album_name) ||
      stringValue(item.albumName) ||
      stringValue(item.album_name);
    if (!title || !artist) continue;

    tracks.push({
      title,
      artists: splitArtists(artist),
      album,
      albumArtist: artist,
      playedAt: stringValue(item.ts) || stringValue(item.endTime),
      msPlayed: numberValue(item.ms_played) ?? numberValue(item.msPlayed),
      spotifyUri: stringValue(item.spotify_track_uri),
      source: "streaming_history"
    });
  }

  return tracks;
}

function looksLikeStreamingRow(item: unknown) {
  return (
    isRecord(item) &&
    ("msPlayed" in item || "ms_played" in item) &&
    ("trackName" in item || "master_metadata_track_name" in item)
  );
}

function pick(row: Record<string, string>, keys: string[]) {
  for (const key of keys) {
    const value = row[key];
    if (value) return value;
  }
  return "";
}

function playlistNameFromFile(fileName: string) {
  return fileName.replace(/\.[^.]+$/, "").split("/").pop() || fileName;
}

function albumKey(track: NormalizedTrack) {
  return track.album ? albumId(track.albumArtist || primaryArtist(track.artists), track.album) : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : "Unable to parse file";
}
