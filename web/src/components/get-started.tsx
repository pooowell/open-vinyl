"use client";

import { useState } from "react";

const MODES = {
  rest: { label: "cURL", command: 'curl "https://api.openvinyl.dev/v1/albums?barcode=093624952176"' },
  cli: { label: "CLI", command: "curl -fsSL https://openvinyl.dev/install.sh | sh" },
  mcp: { label: "MCP", command: "claude mcp add --transport http open-vinyl https://api.openvinyl.dev/mcp" },
} as const;

type Mode = keyof typeof MODES;

/** Calm, zero-animation command bar with instant cURL | CLI | MCP switching and one-click copy. */
export function GetStarted() {
  const [mode, setMode] = useState<Mode>("rest");
  const [copied, setCopied] = useState(false);
  const command = MODES[mode].command;

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: the command stays selectable */
    }
  }

  return (
    <div className="mx-auto w-full max-w-xl min-w-0 overflow-hidden rounded-xl border border-line bg-surface text-left">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <div role="tablist" aria-label="Access method" className="flex items-center gap-4">
          {(Object.keys(MODES) as Mode[]).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={k === mode}
              onClick={() => {
                setMode(k);
                setCopied(false);
              }}
              className={`font-mono text-xs transition-colors ${
                k === mode ? "font-semibold text-foreground" : "text-secondary hover:text-foreground"
              }`}
            >
              {MODES[k].label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={copy}
          aria-label={`Copy: ${command}`}
          className="font-mono text-xs text-secondary transition-colors hover:text-foreground"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div className="flex min-w-0 items-center gap-3 px-4 py-3.5">
        <span className="select-none font-mono text-xs text-secondary sm:text-sm">$</span>
        <code className="one-line min-w-0 flex-1 font-mono text-xs text-foreground sm:text-sm">
          {command}
        </code>
      </div>
    </div>
  );
}
