"use client";

import { useState } from "react";

export type Snippet = { label: string; code: string };

/** Tabbed code with a copy button. One snippet per language; the response stays the same. */
export function CodeTabs({ snippets, response }: { snippets: Snippet[]; response?: string }) {
  const [active, setActive] = useState(0);
  const [copied, setCopied] = useState(false);
  const current = snippets[active];

  async function copy() {
    try {
      await navigator.clipboard.writeText(current.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: the code stays selectable */
    }
  }

  return (
    <div className="card min-w-0 overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-2">
        <div role="tablist" aria-label="Language" className="flex overflow-x-auto">
          {snippets.map((s, i) => (
            <button
              key={s.label}
              role="tab"
              aria-selected={i === active}
              onClick={() => setActive(i)}
              className={`whitespace-nowrap px-3 py-2.5 font-mono text-xs transition ${
                i === active ? "text-ink shadow-[inset_0_-1px_0_var(--ink)]" : "text-faint hover:text-muted"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <button onClick={copy} className="px-3 py-2 font-mono text-xs text-faint hover:text-ink">
          {copied ? "copied" : "copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[12.5px] leading-relaxed text-code-ink"><code>{current.code}</code></pre>
      {response && (
        <>
          <div className="border-t border-line px-4 pt-3 font-mono text-[11px] uppercase tracking-[0.18em] text-faint">response</div>
          <pre className="overflow-x-auto px-4 pb-4 pt-2 font-mono text-[12.5px] leading-relaxed text-muted"><code>{response}</code></pre>
        </>
      )}
    </div>
  );
}

export function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {}
      }}
      className="group flex w-full min-w-0 items-center justify-between gap-3 text-left"
      title="copy"
    >
      <span className="truncate font-mono text-[13px] text-ink">{text}</span>
      <span className="shrink-0 font-mono text-[11px] text-faint group-hover:text-ink">{copied ? "copied" : "copy"}</span>
    </button>
  );
}
