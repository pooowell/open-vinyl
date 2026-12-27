"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogoMark } from "@/components/logo";

export function AdminLockScreen({ configured }: { configured: boolean }) {
  const router = useRouter();
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!passcode.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { detail?: string };
        setError(body.detail || "Unable to unlock.");
        setBusy(false);
        return;
      }
      setPasscode("");
      router.refresh();
    } catch {
      setError("Network error while unlocking.");
      setBusy(false);
    }
  }

  return (
    <main className="flex flex-1 items-center justify-center bg-background px-4 py-16">
      <div className="panel w-full max-w-sm space-y-6 p-6">
        <div className="flex items-center gap-3">
          <LogoMark className="h-8 w-8 shrink-0 text-foreground" />
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold tracking-tight text-foreground">
              ops.openvinyl.dev
            </h1>
            <p className="font-mono text-xs text-secondary">private command center</p>
          </div>
        </div>

        {!configured ? (
          <div className="rounded-xl border border-line bg-background p-3.5 font-mono text-xs text-secondary">
            Admin auth environment variables are not configured on this deployment.
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4">
            <label className="block space-y-1.5">
              <span className="font-mono text-[11px] uppercase tracking-wider text-secondary">
                Passcode
              </span>
              <input
                type="password"
                autoComplete="current-password"
                autoFocus
                required
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter admin passcode"
                className="w-full rounded-xl border border-line bg-background px-3.5 py-2.5 font-mono text-sm text-foreground placeholder:text-faint focus:border-foreground focus:outline-none"
              />
            </label>

            {error && (
              <p className="rounded-xl border border-foreground bg-background px-3 py-2 font-mono text-xs text-foreground">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy || !passcode.trim()}
              className="btn-primary w-full disabled:opacity-50"
            >
              {busy ? "Unlocking…" : "Unlock Command Center"}
            </button>
          </form>
        )}

        <p className="font-mono text-[11px] text-faint">
          © 2026 Tiny Portal LLC · noindex · session expires in 7d
        </p>
      </div>
    </main>
  );
}
