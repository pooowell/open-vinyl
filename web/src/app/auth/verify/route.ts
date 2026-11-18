import { type NextRequest, NextResponse } from "next/server";
import { verifyLoginLink } from "@/lib/auth";

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const next = token ? await verifyLoginLink(token) : null;
  return NextResponse.redirect(new URL(next ?? "/login?error=link", request.url));
}
