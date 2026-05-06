import { NextRequest, NextResponse } from "next/server";
import { enrichAlbums } from "@/lib/discogs";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      albums?: Array<{ id?: string; artist?: string; title?: string }>;
    };
    const albums = (body.albums ?? []).filter(
      (album): album is { id: string; artist: string; title: string } =>
        Boolean(album.id && album.artist && album.title)
    );

    if (albums.length === 0) {
      return NextResponse.json({ albums: [] });
    }

    const enriched = await enrichAlbums(albums);
    return NextResponse.json({ albums: enriched });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Discogs enrichment failed.";
    const status = message.toLowerCase().includes("rate limit") ? 429 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
