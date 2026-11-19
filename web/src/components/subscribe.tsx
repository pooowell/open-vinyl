"use client";

import { useState } from "react";

/** Footer signup for announcements. Posts to /api/subscribe; a hidden field catches bots. */
export function Subscribe() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<{ status: "idle" | "busy" | "done" | "error"; message?: string }>({ status: "idle" });

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const website = (new FormData(e.currentTarget).get("website") as string) || "";
    setState({ status: "busy" });
    try {
      const res = await fetch("/api/subscribe", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, website }),
      });
      const body = await res.json().catch(() => ({}));
      setState(res.ok ? { status: "done" } : { status: "error", message: body.error ?? "Something went wrong." });
    } catch {
      setState({ status: "error", message: "Couldn't reach the server." });
    }
  }

  if (state.status === "done") return <p className="text-sm text-ink">You&apos;re on the list. Thanks.</p>;
  return (
    <form onSubmit={submit} className="grid w-full max-w-sm gap-2">
      <label htmlFor="announce-email" className="text-sm text-muted">Announcements: new data and endpoints, rarely.</label>
      <div className="flex gap-2">
        <input id="announce-email" type="email" required autoComplete="email" placeholder="you@example.com"
               value={email} onChange={(e) => setEmail(e.target.value)}
               className="min-w-0 flex-1 rounded-full border border-white/10 bg-white/[0.04] px-4 py-2 text-sm text-ink placeholder:text-faint focus:border-white/30 focus:outline-none" />
        <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
        <button type="submit" disabled={state.status === "busy"} className="btn-primary px-4 py-2">
          {state.status === "busy" ? "Adding…" : "Sign up"}
        </button>
      </div>
      {state.status === "error" && <p className="text-xs text-warn">{state.message}</p>}
    </form>
  );
}
