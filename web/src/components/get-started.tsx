"use client";

import { motion } from "motion/react";
import { useState } from "react";
import { OneLiner } from "./one-liner";

const DOCS = "https://docs.openvinyl.dev";

const MODES = {
  cli: { label: "CLI", command: "curl -fsSL https://openvinyl.dev/install.sh | sh", guide: `${DOCS}/guides/cli`, cta: "CLI guide" },
  mcp: { label: "MCP", command: "claude mcp add --transport http open-vinyl https://api.openvinyl.dev/mcp", guide: `${DOCS}/guides/agents`, cta: "MCP guide" },
} as const;
type Mode = keyof typeof MODES;

/** One command to get going: the CLI for your terminal, or the MCP server for your agent. */
export function GetStarted() {
  const [mode, setMode] = useState<Mode>("cli");
  return (
    <div className="mx-auto grid w-full max-w-3xl grid-cols-[minmax(0,1fr)] justify-items-center gap-6">
      <div role="tablist" aria-label="Get started with" className="flex rounded-full border border-white/10 bg-white/[0.03] p-1">
        {(Object.keys(MODES) as Mode[]).map((k) => (
          <button key={k} role="tab" aria-selected={k === mode} onClick={() => setMode(k)}
                  className={`relative rounded-full px-6 py-2 text-sm font-medium transition-colors ${k === mode ? "text-black" : "text-muted hover:text-ink"}`}>
            {k === mode && (
              <motion.span layoutId="get-started-pill" className="absolute inset-0 rounded-full bg-white"
                           transition={{ type: "spring", stiffness: 400, damping: 34 }} />
            )}
            <span className="relative">{MODES[k].label}</span>
          </button>
        ))}
      </div>
      {/* Both commands share one grid cell and cross-fade, so the height never changes on switch. */}
      <div className="grid w-full grid-cols-[minmax(0,1fr)]">
        {(Object.keys(MODES) as Mode[]).map((k) => (
          <motion.div key={k} className="grid grid-cols-[minmax(0,1fr)] justify-items-center gap-4 [grid-area:1/1]"
                      initial={false} animate={k === mode ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
                      transition={{ duration: 0.25 }} aria-hidden={k !== mode} inert={k !== mode}
                      style={{ pointerEvents: k === mode ? "auto" : "none" }}>
            <div className="w-full"><OneLiner command={MODES[k].command} /></div>
            <a href={MODES[k].guide} className="text-sm text-muted transition hover:text-ink">{MODES[k].cta} →</a>
          </motion.div>
        ))}
      </div>
    </div>
  );
}
