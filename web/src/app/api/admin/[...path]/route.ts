import { NextResponse, type NextRequest } from "next/server";
import {
  getApiAdminToken,
  getApiBaseUrl,
  isAdminAuthenticated,
  isAdminEnabled,
} from "@/lib/admin-auth";

const ALLOWED_PATTERNS: ReadonlyArray<{ method: string; re: RegExp }> = [
  { method: "GET", re: /^overview$/ },
  { method: "GET", re: /^routes$/ },
  { method: "GET", re: /^callers$/ },
  { method: "GET", re: /^errors$/ },
  { method: "GET", re: /^requests$/ },
  { method: "POST", re: /^keys$/ },
  { method: "POST", re: /^keys\/\d+\/revoke$/ },
  { method: "PATCH", re: /^developers\/\d+$/ },
  { method: "PUT", re: /^labels$/ },
  { method: "DELETE", re: /^labels$/ },
  { method: "POST", re: /^prune$/ },
];

function isAllowedUpstream(method: string, subPath: string): boolean {
  return ALLOWED_PATTERNS.some((p) => p.method === method && p.re.test(subPath));
}

async function handleProxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  if (!isAdminEnabled()) {
    return NextResponse.json({ detail: "Not found" }, { status: 404 });
  }
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  const adminToken = getApiAdminToken();
  if (!adminToken) {
    return NextResponse.json({ detail: "OPENVINYL_ADMIN_TOKEN is not configured." }, { status: 503 });
  }

  const { path } = await context.params;
  const subPath = path.join("/");
  if (!isAllowedUpstream(request.method, subPath)) {
    return NextResponse.json({ detail: "Admin route not allowed." }, { status: 404 });
  }

  const qs = request.nextUrl.search;
  const upstreamUrl = `${getApiBaseUrl()}/v1/admin/${subPath}${qs}`;
  const hasBody = request.method !== "GET" && request.method !== "HEAD" && request.method !== "DELETE";
  const bodyText = hasBody ? await request.text() : undefined;
  const maxAttempts = request.method === "GET" ? 3 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const upstreamRes = await fetch(upstreamUrl, {
        method: request.method,
        headers: {
          "X-Admin-Token": adminToken,
          Accept: "application/json",
          ...(hasBody ? { "Content-Type": "application/json" } : {}),
        },
        body: bodyText,
        cache: "no-store",
      });

      // Retry transient Neon scale-to-zero 503s on idempotent GETs transparently.
      if (upstreamRes.status === 503 && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, attempt * 1500));
        continue;
      }

      const text = await upstreamRes.text();
      return new NextResponse(text, {
        status: upstreamRes.status,
        headers: {
          "Content-Type": upstreamRes.headers.get("content-type") || "application/json",
          "Cache-Control": "private, no-store",
        },
      });
    } catch (err) {
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, attempt * 1500));
        continue;
      }
      const msg = err instanceof Error ? err.message : "upstream request failed";
      return NextResponse.json({ detail: `API unreachable: ${msg}` }, { status: 502 });
    }
  }

  return NextResponse.json({ detail: "Upstream retry exhausted." }, { status: 503 });
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
