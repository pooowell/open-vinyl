"use client";

import { AnimatePresence, motion } from "motion/react";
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
  const m = MODES[mode];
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
      <div className="grid w-full grid-cols-[minmax(0,1fr)]">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={mode} className="grid grid-cols-[minmax(0,1fr)] justify-items-center gap-4"
                      initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.2 }}>
            <div className="w-full"><OneLiner command={m.command} /></div>
            <a href={m.guide} className="text-sm text-muted transition hover:text-ink">{m.cta} →</a>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
