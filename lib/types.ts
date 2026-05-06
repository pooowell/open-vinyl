export type AlbumStatus = "owned" | "want" | "dismissed";

export type AlbumSource = "import" | "manual" | "trending" | "classic" | "discogs";

export type TrackSource =
  | "spotify_playlist"
  | "spotify_library"
  | "streaming_history"
  | "exportify_csv";

export interface NormalizedTrack {
  title: string;
  artists: string[];
  album?: string;
  albumArtist?: string;
  playlistName?: string;
  source: TrackSource;
  playedAt?: string;
  msPlayed?: number;
  spotifyUri?: string;
}

export interface StoredAlbum {
  id: string;
  artist: string;
  title: string;
  year?: string;
  image?: string;
  discogsUrl?: string;
  discogsReleaseId?: number;
  source: AlbumSource;
  score: number;
  reasons: string[];
  status?: AlbumStatus;
  trackCount?: number;
  lastUpdated?: number;
}

export interface ImportSummary {
  id: string;
  fileName: string;
  trackCount: number;
  albumCount: number;
  importedAt: number;
}

export interface ImportResult {
  tracks: NormalizedTrack[];
  albums: StoredAlbum[];
  errors: string[];
  summaries: ImportSummary[];
}

export interface LibraryState {
  albums: Record<string, StoredAlbum>;
  tracks: NormalizedTrack[];
  imports: ImportSummary[];
  updatedAt: number;
}

export interface DiscogsAlbum {
  id: string;
  artist: string;
  title: string;
  year?: string;
  image?: string;
  discogsUrl?: string;
  discogsReleaseId?: number;
  source: AlbumSource;
  score: number;
  reasons: string[];
}

export interface AlbumTrack {
  position: string;
  title: string;
  duration?: string;
}

export interface AlbumDetails {
  id: string;
  artist: string;
  title: string;
  year?: string;
  image?: string;
  discogsUrl?: string;
  label?: string;
  country?: string;
  genres: string[];
  styles: string[];
  formats: string[];
  tracklist: AlbumTrack[];
}
