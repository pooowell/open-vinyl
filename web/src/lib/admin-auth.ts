import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";

export const ADMIN_COOKIE_NAME = "ov_ops_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

/**
 * Admin UI + API proxy only exist when ADMIN_ENABLED=1 (set exclusively on the
 * private `ops.openvinyl.dev` Vercel project, never on public `openvinyl.dev`).
 */
export function isAdminEnabled(): boolean {
  return process.env.ADMIN_ENABLED === "1";
}

function getSessionSecret(): string | null {
  const secret = (process.env.ADMIN_SESSION_SECRET || process.env.OPENVINYL_ADMIN_TOKEN || "").trim();
  return secret.length >= 16 ? secret : null;
}

function getSessionVersion(): string {
  return (process.env.ADMIN_SESSION_VERSION || "1").trim() || "1";
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex.toLowerCase(), "utf8");
  const b = Buffer.from(bHex.toLowerCase(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Verify admin passcode against either:
 * - ADMIN_PASSCODE_SHA256 (preferred: hex sha256 digest of your passcode), or
 * - ADMIN_PASSCODE (plaintext secret stored in Vercel env vars).
 * Fails closed when neither is configured.
 */
export function verifyPasscode(candidate: string): boolean {
  if (!isAdminEnabled()) return false;
  const trimmed = candidate.trim();
  if (!trimmed) return false;

  const expectedHash = (process.env.ADMIN_PASSCODE_SHA256 || "").trim();
  if (expectedHash.length === 64) {
    return timingSafeHexEqual(sha256Hex(trimmed), expectedHash);
  }

  const expectedPlain = (process.env.ADMIN_PASSCODE || "").trim();
  if (expectedPlain.length >= 8) {
    return timingSafeHexEqual(sha256Hex(trimmed), sha256Hex(expectedPlain));
  }

  return false;
}

export function isAdminConfigured(): boolean {
  if (!isAdminEnabled()) return false;
  const hasPasscode =
    (process.env.ADMIN_PASSCODE_SHA256 || "").trim().length === 64 ||
    (process.env.ADMIN_PASSCODE || "").trim().length >= 8;
  const hasApiToken = (process.env.OPENVINYL_ADMIN_TOKEN || "").trim().length >= 8;
  return hasPasscode && hasApiToken && getSessionSecret() !== null;
}

function signPayload(payloadB64: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payloadB64).digest("base64url");
}

export function createAdminSessionToken(): string | null {
  const secret = getSessionSecret();
  if (!secret) return null;
  const payload = {
    v: getSessionVersion(),
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
    jti: crypto.randomBytes(8).toString("hex"),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signPayload(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

export function verifyAdminSessionToken(token: string | undefined | null): boolean {
  if (!isAdminEnabled() || !token) return false;
  const secret = getSessionSecret();
  if (!secret) return false;

  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return false;

  const expectedSig = signPayload(payloadB64, secret);
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as {
      v?: string;
      exp?: number;
    };
    if (parsed.v !== getSessionVersion()) return false;
    if (typeof parsed.exp !== "number" || parsed.exp <= Math.floor(Date.now() / 1000)) return false;
    return true;
  } catch {
    return false;
  }
}

export async function isAdminAuthenticated(): Promise<boolean> {
  if (!isAdminEnabled()) return false;
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE_NAME)?.value;
  return verifyAdminSessionToken(token);
}

export function adminCookieOptions(secure: boolean = process.env.NODE_ENV === "production") {
  return {
    name: ADMIN_COOKIE_NAME,
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}

export function getApiBaseUrl(): string {
  return (process.env.OPENVINYL_API_URL || "https://api.openvinyl.dev").replace(/\/+$/, "");
}

export function getApiAdminToken(): string | null {
  const token = (process.env.OPENVINYL_ADMIN_TOKEN || "").trim();
  return token.length > 0 ? token : null;
}
