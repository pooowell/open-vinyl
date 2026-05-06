import { NextResponse } from "next/server";
import { getTrendingVinyl } from "@/lib/discogs";

export async function GET(request: Request) {
  try {
    const limit = readLimit(request.url);
    const page = readPage(request.url);
    const results = await getTrendingVinyl(limit, page);
    return NextResponse.json({ results });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Trending vinyl failed.";
    const status = message.toLowerCase().includes("rate limit") ? 429 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

function readPage(url: string): number {
  const raw = new URL(url).searchParams.get("page");
  const value = raw ? Number(raw) : 1;
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.floor(value));
}

function readLimit(url: string): number {
  const raw = new URL(url).searchParams.get("limit");
  const value = raw ? Number(raw) : 12;
  if (!Number.isFinite(value)) return 12;
  return Math.min(60, Math.max(1, Math.floor(value)));
}
