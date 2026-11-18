import "server-only";

/** Send the sign-in link with Resend when RESEND_API_KEY is set; otherwise print it (development). */
export async function sendLoginEmail(to: string, link: string): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.log(`\n[openvinyl.dev] sign-in link for ${to}:\n${link}\n`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM ?? "Open Vinyl <login@openvinyl.dev>",
      to,
      subject: "Sign in to Open Vinyl",
      text: `Sign in to Open Vinyl to manage your API keys:\n\n${link}\n\nThe link works once and expires in 15 minutes. If you didn't ask for it, you can ignore this email.`,
    }),
  });
  if (!res.ok) throw new Error(`email send failed: ${res.status}`);
}
