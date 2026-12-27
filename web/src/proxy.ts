import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const adminEnabled = process.env.ADMIN_ENABLED === "1";
  const { pathname } = request.nextUrl;

  if (!adminEnabled) {
    // Public openvinyl.dev: hard-404 any probe to /admin or /api/admin/*
    if (pathname === "/admin" || pathname.startsWith("/admin/") || pathname.startsWith("/api/admin")) {
      return new NextResponse("Not Found", {
        status: 404,
        headers: { "X-Robots-Tag": "noindex, nofollow" },
      });
    }
    return NextResponse.next();
  }

  // Private ops.openvinyl.dev (ADMIN_ENABLED=1): serve Command Center directly at `/`
  if (pathname === "/") {
    const url = request.nextUrl.clone();
    url.pathname = "/admin";
    const res = NextResponse.rewrite(url);
    res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    return res;
  }

  const res = NextResponse.next();
  res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return res;
}

export const config = {
  matcher: ["/", "/admin/:path*", "/api/admin/:path*"],
};
