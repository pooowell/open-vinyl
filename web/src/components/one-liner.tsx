"use client";

import { useState } from "react";

/** A terminal one-liner with a copy button. */
export function OneLiner({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="grid">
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
        className="card group flex w-full min-w-0 items-center gap-3 px-4 py-4 text-left transition hover:border-faint sm:px-6 sm:py-5"
        aria-label={`Copy: ${command}`}
      >
        <span className="select-none font-mono text-sm leading-relaxed text-faint sm:text-lg">$</span>
        <code className="one-line min-w-0 flex-1 pr-6 max-sm:[mask-image:linear-gradient(to_right,#000_80%,transparent)] font-mono text-sm leading-relaxed text-ink sm:text-lg">{command}</code>
        <span className="shrink-0 font-mono text-xs text-muted group-hover:text-ink">{copied ? "copied" : "copy"}</span>
      </button>
    </div>
  );
}
