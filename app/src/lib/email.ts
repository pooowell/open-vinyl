import "server-only";

/** Send the sign-in link. Uses Resend when RESEND_API_KEY is set; otherwise prints it (dev). */
export async function sendLoginEmail(to: string, link: string): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.log(`\n[open-vinyl] sign-in link for ${to}:\n${link}\n`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM ?? "Open Vinyl <login@example.com>",
      to,
      subject: "Your Open Vinyl sign-in link",
      text: `Sign in to Open Vinyl:\n\n${link}\n\nThe link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.`,
    }),
  });
  if (!res.ok) throw new Error(`email send failed: ${res.status} ${await res.text()}`);
}
