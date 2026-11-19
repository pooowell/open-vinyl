"use client";

import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

const MODES = {
  cli: { label: "CLI", title: "terminal", command: "curl -fsSL https://openvinyl.dev/install.sh | sh" },
  mcp: { label: "MCP", title: "claude code", command: "claude mcp add --transport http open-vinyl https://api.openvinyl.dev/mcp" },
} as const;
type Mode = keyof typeof MODES;

/** A small terminal window: traffic lights and a CLI | MCP switch in the title bar; switching types the
 *  command out; one click copies it. */
export function GetStarted() {
  const reduce = useReducedMotion();
  const [mode, setMode] = useState<Mode>("cli");
  const [shown, setShown] = useState<string>(MODES.cli.command);
  const [copied, setCopied] = useState(false);
  const command = MODES[mode].command;

  // Type the command out whenever the mode changes (all at once with reduced motion).
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (reduce) {
      timers.push(setTimeout(() => setShown(command), 0));
    } else {
      timers.push(setTimeout(() => setShown(""), 0));
      [...command].forEach((_, i) => timers.push(setTimeout(() => setShown(command.slice(0, i + 1)), 120 + i * 14)));
    }
    return () => timers.forEach(clearTimeout);
  }, [command, reduce]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: the command stays selectable */
    }
  }

  const typing = shown.length < command.length;
  return (
    <div className="mx-auto w-full max-w-2xl overflow-hidden rounded-xl border border-white/10 bg-[#0b0b0d]/90 text-left shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]">
      <div className="flex items-center gap-3 border-b border-white/[0.07] px-4 py-2.5">
        <span className="flex gap-1.5" aria-hidden="true">
          <i className="h-2.5 w-2.5 rounded-full bg-white/15" />
          <i className="h-2.5 w-2.5 rounded-full bg-white/15" />
          <i className="h-2.5 w-2.5 rounded-full bg-white/15" />
        </span>
        <span className="hidden font-mono text-xs text-faint sm:inline">{MODES[mode].title}</span>
        <div role="tablist" aria-label="Get started with" className="ml-auto flex rounded-full bg-white/[0.05] p-0.5">
          {(Object.keys(MODES) as Mode[]).map((k) => (
            <button key={k} role="tab" aria-selected={k === mode} onClick={() => setMode(k)}
                    className={`relative rounded-full px-4 py-1 font-mono text-xs transition-colors ${k === mode ? "text-black" : "text-muted hover:text-ink"}`}>
              {k === mode && (
                <motion.span layoutId="terminal-tab" className="absolute inset-0 rounded-full bg-white"
                             transition={{ type: "spring", stiffness: 420, damping: 34 }} />
              )}
              <span className="relative">{MODES[k].label}</span>
            </button>
          ))}
        </div>
      </div>
      <button type="button" onClick={copy} aria-label={`Copy: ${command}`}
              className="group flex w-full min-w-0 items-center gap-3 px-4 py-4 text-left sm:px-5 sm:py-5">
        <span className="select-none font-mono text-sm text-good sm:text-base">$</span>
        <code className="one-line min-w-0 flex-1 pr-4 font-mono text-sm text-ink max-sm:[mask-image:linear-gradient(to_right,#000_80%,transparent)] sm:text-base">
          {shown}
          {typing && <span className="caret ml-px inline-block h-4 w-[0.55em] translate-y-0.5 bg-ink/80" />}
        </code>
        <span className={`shrink-0 rounded-md border px-2 py-1 font-mono text-[0.6875rem] transition ${
          copied ? "border-white/30 text-ink" : "border-white/10 text-muted group-hover:border-white/25 group-hover:text-ink"}`}>
          {copied ? "copied" : "copy"}
        </span>
      </button>
    </div>
  );
}
