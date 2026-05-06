import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { parseCsv, parseSpotifyFiles } from "@/lib/spotifyImport";

function file(name: string, body: string, type = "text/plain") {
  return new File([body], name, { type });
}

describe("Spotify import parsing", () => {
  it("parses quoted Exportify CSV rows", () => {
    const rows = parseCsv(
      'Track Name,Artist Name(s),Album Name,Track URI\n"Sweet, Jane","The Velvet Underground","Loaded","spotify:track:1"\n'
    );

    expect(rows).toEqual([
      {
        "Track Name": "Sweet, Jane",
        "Artist Name(s)": "The Velvet Underground",
        "Album Name": "Loaded",
        "Track URI": "spotify:track:1"
      }
    ]);
  });

  it("normalizes Spotify playlist JSON exports", async () => {
    const playlistJson = JSON.stringify({
      playlists: [
        {
          name: "Shop list",
          items: [
            {
              track: {
                trackName: "Age of Consent",
                artistName: "New Order",
                albumName: "Power, Corruption & Lies",
                trackUri: "spotify:track:new-order"
              }
            }
          ]
        }
      ]
    });

    const result = await parseSpotifyFiles([file("Playlist1.json", playlistJson, "application/json")]);

    expect(result.tracks).toHaveLength(1);
    expect(result.tracks[0]).toMatchObject({
      title: "Age of Consent",
      artists: ["New Order"],
      album: "Power, Corruption & Lies",
      playlistName: "Shop list",
      source: "spotify_playlist"
    });
    expect(result.albums[0]).toMatchObject({
      artist: "New Order",
      title: "Power, Corruption & Lies"
    });
  });

  it("normalizes extended streaming history JSON exports", async () => {
    const historyJson = JSON.stringify([
      {
        ts: "2025-01-01T00:00:00Z",
        ms_played: 245000,
        master_metadata_track_name: "Disorder",
        master_metadata_album_artist_name: "Joy Division",
        master_metadata_album_album_name: "Unknown Pleasures",
        spotify_track_uri: "spotify:track:joy"
      }
    ]);

    const result = await parseSpotifyFiles([file("Streaming_History_Audio_0.json", historyJson, "application/json")]);

    expect(result.tracks[0]).toMatchObject({
      title: "Disorder",
      artists: ["Joy Division"],
      album: "Unknown Pleasures",
      msPlayed: 245000,
      source: "streaming_history"
    });
  });

  it("reads CSV and JSON files from ZIP exports", async () => {
    const zip = new JSZip();
    zip.file(
      "exportify.csv",
      "Track Name,Artist Name(s),Album Name\nCeremony,New Order,Substance\n"
    );
    zip.file(
      "YourLibrary.json",
      JSON.stringify({
        tracks: [
          {
            artist: "Cocteau Twins",
            album: "Heaven or Las Vegas",
            track: "Cherry-coloured Funk",
            uri: "spotify:track:cocteau"
          }
        ]
      })
    );
    const blob = await zip.generateAsync({ type: "blob" });

    const result = await parseSpotifyFiles([new File([blob], "spotify.zip", { type: "application/zip" })]);

    expect(result.tracks.map((track) => track.album).sort()).toEqual([
      "Heaven or Las Vegas",
      "Substance"
    ]);
  });

  it("reports malformed JSON without aborting the full import", async () => {
    const result = await parseSpotifyFiles([
      file("bad.json", "{bad", "application/json"),
      file("good.csv", "Track Name,Artist Name(s),Album Name\nRoadrunner,The Modern Lovers,The Modern Lovers\n")
    ]);

    expect(result.errors).toHaveLength(1);
    expect(result.tracks).toHaveLength(1);
  });
});
