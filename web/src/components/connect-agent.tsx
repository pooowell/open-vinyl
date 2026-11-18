"use client";

import { useState } from "react";

const MCP_URL = "https://api.openvinyl.dev/mcp";

/**
 * One-click ways to give an agent access. With a real key (dashboard, right after creating one) the
 * Cursor and VS Code install links carry it; they open the local app, so the key goes nowhere else.
 * Without a key (landing page) everything uses $OPEN_VINYL_KEY.
 */
export function ConnectAgent({ apiKey }: { apiKey?: string }) {
  const key = apiKey ?? "$OPEN_VINYL_KEY";
  const auth = `Bearer ${apiKey ?? "ov_live_..."}`;

  const options: { label: string; text: string; hint: string }[] = [
    {
      label: "claude code",
      text: `claude mcp add --transport http open-vinyl ${MCP_URL} --header "Authorization: Bearer ${key}"`,
      hint: "paste in a terminal",
    },
    {
      label: "cli",
      text: `curl -fsSL https://openvinyl.dev/install.sh | sh && ov login ${apiKey ?? "<your key>"}`,
      hint: "then: ov barcode 093624952176",
    },
    {
      label: "any agent",
      text: `Use the Open Vinyl API to identify vinyl records.
MCP server: ${MCP_URL} (header Authorization: ${auth})
REST: https://api.openvinyl.dev/v1 (same header). Docs: https://docs.openvinyl.dev/llms.txt
Identify a record by barcode first (GET /v1/albums?barcode=...), else artist and title (GET /v1/albums?q=...).`,
      hint: "paste into chat or a system prompt",
    },
  ];

  const config = { url: MCP_URL, headers: { Authorization: auth } };
  const cursorLink = apiKey
    ? `cursor://anysphere.cursor-deeplink/mcp/install?name=open-vinyl&config=${btoa(JSON.stringify(config))}`
    : null;
  const vscodeLink = apiKey
    ? `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: "open-vinyl", type: "http", ...config }))}`
    : null;

  return (
    <div className="grid gap-3">
      {(cursorLink || vscodeLink) && (
        <div className="flex flex-wrap gap-2">
          {cursorLink && <a href={cursorLink} className="btn-ghost">add to cursor</a>}
          {vscodeLink && <a href={vscodeLink} className="btn-ghost">add to vs code</a>}
        </div>
      )}
      <div className="card divide-y divide-line">
        {options.map((o) => (
          <CopyRow key={o.label} {...o} />
        ))}
      </div>
    </div>
  );
}

function CopyRow({ label, text, hint }: { label: string; text: string; hint: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="grid gap-2 px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="eyebrow">{label}</span>
        <button
          type="button"
          className="font-mono text-[11px] text-faint hover:text-ink"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              /* clipboard blocked: the text stays selectable */
            }
          }}
        >
          {copied ? "copied" : "copy"}
        </button>
      </div>
      <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-[12px] leading-relaxed text-code-ink">{text}</pre>
      <span className="font-mono text-[11px] text-faint">{hint}</span>
    </div>
  );
}
