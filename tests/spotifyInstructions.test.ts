import { describe, expect, it } from "vitest";
import { SPOTIFY_IMPORT_STEPS } from "@/lib/spotifyInstructions";

describe("Spotify import instructions", () => {
  it("walks users through requesting their Spotify data export", () => {
    expect(SPOTIFY_IMPORT_STEPS).toEqual([
      "Go to spotify.com.",
      "Select your profile icon, then Account.",
      "Open Security & privacy, then select Account privacy.",
      "Under Download your data, select Request data.",
      "Spotify will email you in 3-5 days. Import the downloaded archive here."
    ]);
  });
});
