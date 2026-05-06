import { NextRequest, NextResponse } from "next/server";
import { searchDiscogs } from "@/lib/discogs";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      query?: string;
      artist?: string;
      title?: string;
      limit?: number;
    };

    if (!body.query && (!body.artist || !body.title)) {
      return NextResponse.json(
        { error: "Provide a query or artist/title pair." },
        { status: 400 }
      );
    }

    const results = await searchDiscogs({
      query: body.query,
      artist: body.artist,
      title: body.title,
      limit: body.limit
    });

    return NextResponse.json({ results });
  } catch (error) {
    return discogsError(error);
  }
}

function discogsError(error: unknown) {
  const message = error instanceof Error ? error.message : "Discogs search failed.";
  const status = message.toLowerCase().includes("rate limit") ? 429 : 500;
  return NextResponse.json({ error: message }, { status });
}
