export type Artwork = {
  image: string;
  sourceUrl: string;
  credit: "Cover Art Archive";
};
type Group = {
  id: string;
  title: string;
  "artist-credit"?: { name?: string; artist?: { name: string } }[];
};
const clean = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s*\(\d+\)$/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^\p{L}\p{N}]/gu, "");
export function exactReleaseGroup(
  groups: Group[],
  artist: string,
  title: string,
) {
  const matches = groups.filter(
    (g) =>
      clean(g.title) === clean(title) &&
      clean(
        (g["artist-credit"] || [])
          .map((a) => a.name || a.artist?.name || "")
          .join(" "),
      ) === clean(artist),
  );
  const ids = [...new Set(matches.map((g) => g.id))];
  return ids.length === 1 && /^[a-f0-9-]{36}$/.test(ids[0]) ? ids[0] : null;
}
export function approvedArtwork(images: unknown, mbid: string): Artwork | null {
  if (!Array.isArray(images)) return null;
  for (const image of images) {
    if (!image?.front || !image.approved) continue;
    const url = image.thumbnails?.["500"] || image.thumbnails?.large;
    try {
      const parsed = new URL(url);
      if (
        parsed.protocol === "https:" &&
        (parsed.hostname === "coverartarchive.org" ||
          parsed.hostname === "archive.org" ||
          parsed.hostname.endsWith(".archive.org"))
      )
        return {
          image: parsed.href,
          sourceUrl: `https://musicbrainz.org/release-group/${mbid}`,
          credit: "Cover Art Archive",
        };
    } catch {
      /* Unknown image URL: keep the placeholder. */
    }
  }
  return null;
}
