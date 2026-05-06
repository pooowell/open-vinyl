import { NextRequest, NextResponse } from "next/server";
import { getAlbumDetails } from "@/lib/discogs";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      album?: {
        id?: string;
        artist?: string;
        title?: string;
        image?: string;
        year?: string;
        discogsUrl?: string;
        discogsReleaseId?: number;
      };
    };

    if (!body.album?.id || !body.album.artist || !body.album.title) {
      return NextResponse.json(
        { error: "Provide an album with id, artist, and title." },
        { status: 400 }
      );
    }

    const details = await getAlbumDetails({
      id: body.album.id,
      artist: body.album.artist,
      title: body.album.title,
      image: body.album.image,
      year: body.album.year,
      discogsUrl: body.album.discogsUrl,
      discogsReleaseId: body.album.discogsReleaseId
    });

    return NextResponse.json({ details });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Discogs detail lookup failed.";
    const status = message.toLowerCase().includes("rate limit") ? 429 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
