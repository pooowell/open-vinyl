/* Announcements signup: adds an email address to Resend as a contact. Needs RESEND_API_KEY (a
   full-access key; a sending-only key can't create contacts) and, optionally, RESEND_SEGMENT_ID to put
   signups in a segment. The address is never logged. */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Best-effort per-IP throttle (per server instance): a few signups a minute is plenty for a person.
const recent = new Map<string, number[]>();

export async function POST(req: Request) {
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "?";
  const now = Date.now();
  const hits = (recent.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= 5) return Response.json({ error: "Too many tries. Try again in a minute." }, { status: 429 });
  recent.set(ip, [...hits, now]);

  let body: { email?: unknown; website?: unknown };
  try { body = await req.json(); } catch { return Response.json({ error: "Send JSON." }, { status: 400 }); }
  if (body.website) return Response.json({ ok: true }); // honeypot: bots fill hidden fields
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (email.length > 320 || !EMAIL.test(email)) return Response.json({ error: "That doesn't look like an email address." }, { status: 400 });

  const key = process.env.RESEND_API_KEY;
  if (!key) return Response.json({ error: "Signups aren't switched on yet." }, { status: 503 });
  const segment = process.env.RESEND_SEGMENT_ID;

  const res = await fetch("https://api.resend.com/contacts", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email, unsubscribed: false, ...(segment ? { segments: [{ id: segment }] } : {}) }),
  });
  if (res.ok) return Response.json({ ok: true });
  const detail = await res.text();
  if (res.status === 409 || /already exists/i.test(detail)) return Response.json({ ok: true }); // already signed up
  return Response.json({ error: "Couldn't sign you up just now. Try again later." }, { status: 502 });
}
