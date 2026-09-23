import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { databaseConfigured, localPreviewEnabled } from "@/lib/db";
import { getAuth, ownerUsername } from "@/lib/auth";

export class ApiError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function json(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
export function apiError(error: unknown) {
  if (error instanceof ApiError)
    return json({ error: error.message }, error.status);
  if (error instanceof ZodError || error instanceof SyntaxError)
    return json(
      {
        error:
          "Some record details are invalid. Please check them and try again.",
      },
      400,
    );
  if (error instanceof Error && error.message.includes("rate limit"))
    return json(
      { error: "Discogs is busy. Wait a minute, then try again." },
      429,
    );
  console.error(
    "Request failed:",
    error instanceof Error ? error.name : "Unknown error",
  );
  return json(
    { error: "That request couldn’t be completed. Please try again." },
    503,
  );
}
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const expected = process.env.BETTER_AUTH_URL
    ? new URL(process.env.BETTER_AUTH_URL).origin
    : new URL(request.url).origin;
  if (!origin || origin !== expected)
    throw new ApiError("This request is not allowed.", 403);
}
export async function requireUser(request: Request, allowLocal = false) {
  if (!databaseConfigured()) {
    if (allowLocal && localPreviewEnabled())
      return { id: "local", username: ownerUsername() };
    throw new ApiError("Private sign-in is not configured yet.", 503);
  }
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session?.user.username)
    throw new ApiError("Sign in to open your library.", 401);
  return { id: session.user.id, username: session.user.username };
}
export async function readJson(request: Request, maxBytes = 100_000) {
  if (Number(request.headers.get("content-length") || 0) > maxBytes)
    throw new ApiError("This request is too large.", 413);
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > maxBytes)
    throw new ApiError("This request is too large.", 413);
  return JSON.parse(raw);
}

export async function optionalUser(request: Request) {
  if (!databaseConfigured()) return undefined;
  const session = await getAuth().api.getSession({ headers: request.headers });
  return session?.user.username
    ? { id: session.user.id, username: session.user.username }
    : undefined;
}
