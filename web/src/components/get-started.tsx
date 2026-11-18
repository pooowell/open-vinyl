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
            className={`rounded-md px-3 py-1.5 font-mono text-sm transition ${
              m === mode ? "bg-ink text-bg" : "text-muted hover:text-ink"
            }`}
          >
            {m}
          </button>
        ))}
      </div>
      {mode === "for humans" ? (
        <OneLiner label="install the cli" command="curl -fsSL https://openvinyl.dev/install.sh | sh"
                  then="then: ov barcode 093624952176" />
      ) : (
        <div className="grid gap-8">
          <OneLiner label="add to claude code" command="claude mcp add --transport http open-vinyl https://api.openvinyl.dev/mcp"
                    then='then ask: "what album is barcode 093624952176?"' />
          <OneLiner label="any other mcp client" command="https://api.openvinyl.dev/mcp"
                    then="streamable http, no key needed" />
        </div>
      )}
    </div>
  );
}
