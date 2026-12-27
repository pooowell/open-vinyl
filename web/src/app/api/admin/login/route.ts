import { NextResponse, type NextRequest } from "next/server";
import {
  adminCookieOptions,
  createAdminSessionToken,
  isAdminConfigured,
  isAdminEnabled,
  verifyPasscode,
} from "@/lib/admin-auth";

const FAIL_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 10;
const failsByIp = new Map<string, number[]>();

function clientIp(req: NextRequest): string {
  const vff = req.headers.get("x-vercel-forwarded-for");
  if (vff) return vff.split(",")[0].trim();
  const real = req.headers.get("x-real-ip");
  if (real) return real.trim();
  return "unknown";
}

function isThrottled(ip: string): boolean {
  const now = Date.now();
  const recent = (failsByIp.get(ip) ?? []).filter((t) => now - t < FAIL_WINDOW_MS);
  if (recent.length > 0) failsByIp.set(ip, recent);
  else failsByIp.delete(ip);
  return recent.length >= MAX_FAILS;
}

function recordFail(ip: string): void {
  const now = Date.now();
  const recent = (failsByIp.get(ip) ?? []).filter((t) => now - t < FAIL_WINDOW_MS);
  recent.push(now);
  failsByIp.set(ip, recent.slice(-MAX_FAILS));
}

export async function POST(request: NextRequest) {
  if (!isAdminEnabled()) {
    return NextResponse.json({ detail: "Not found" }, { status: 404 });
  }
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { detail: "Admin auth environment variables are not configured." },
      { status: 503 },
    );
  }

  const ip = clientIp(request);
  if (isThrottled(ip)) {
    return NextResponse.json(
      { detail: "Too many failed attempts. Try again in 15 minutes." },
      { status: 429, headers: { "Retry-After": "900" } },
    );
  }

  let passcode = "";
  try {
    const body = (await request.json()) as { passcode?: unknown };
    if (typeof body.passcode === "string") passcode = body.passcode;
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body." }, { status: 400 });
  }

  if (!verifyPasscode(passcode)) {
    recordFail(ip);
    return NextResponse.json({ detail: "Invalid passcode." }, { status: 401 });
  }

  const token = createAdminSessionToken();
  if (!token) {
    return NextResponse.json({ detail: "Unable to create session." }, { status: 500 });
  }

  const isHttps =
    request.headers.get("x-forwarded-proto") === "https" || request.nextUrl.protocol === "https:";
  const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  response.cookies.set({ ...adminCookieOptions(isHttps), value: token });
  return response;
}
