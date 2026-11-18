"use client";

import { useState } from "react";

/** A terminal one-liner with a copy button. */
export function OneLiner({ label, command, then }: { label: string; command: string; then?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="grid gap-2">
      <span className="font-mono text-sm text-muted sm:text-base">{label}</span>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(command);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch {
            /* clipboard blocked: the command stays selectable */
          }
        }}
        className="card group flex w-full min-w-0 items-start gap-3 px-4 py-4 text-left transition hover:border-faint sm:px-6 sm:py-5"
        aria-label={`Copy: ${command}`}
      >
        <span className="select-none font-mono text-base leading-relaxed text-faint sm:text-lg">$</span>
        <code className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere] font-mono text-base leading-relaxed text-ink sm:text-lg">{command}</code>
        <span className="shrink-0 pt-0.5 font-mono text-xs text-muted group-hover:text-ink">{copied ? "copied" : "copy"}</span>
      </button>
      {then && <span className="font-mono text-sm text-muted sm:text-[0.9375rem]">{then}</span>}
    </div>
  );
}
