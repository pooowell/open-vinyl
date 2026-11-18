"use client";

import { useState } from "react";
import { OneLiner } from "./one-liner";

const MODES = ["for humans", "for agents"] as const;

/** One toggle, two audiences: a CLI for people, the MCP server for agents. */
export function GetStarted() {
  const [mode, setMode] = useState<(typeof MODES)[number]>("for humans");
  return (
    <div className="grid gap-6">
      <div role="tablist" aria-label="Audience" className="flex justify-center gap-1">
        {MODES.map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={m === mode}
            onClick={() => setMode(m)}
            className={`rounded-md px-4 py-2 font-mono text-sm transition sm:text-base ${
              m === mode ? "bg-ink text-bg" : "text-muted hover:text-ink"
            }`}
          >
            {m}
          </button>
        ))}
      </div>
      <OneLiner command={mode === "for humans"
        ? "curl -fsSL https://openvinyl.dev/install.sh | sh"
        : "claude mcp add --transport http open-vinyl https://api.openvinyl.dev/mcp"} />
    </div>
  );
}
