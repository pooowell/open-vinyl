"use client";

import { useState } from "react";

export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      if (navigator.share && /Mobi/.test(navigator.userAgent)) {
        await navigator.share({ title: "My record collection", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* share sheet dismissed, or clipboard blocked: the link stays selectable */
    }
  }
  return (
    <div className="flex gap-2">
      <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="input font-mono text-sm" aria-label="Share link" />
      <button onClick={copy} className="btn-ghost shrink-0">{copied ? "Copied" : "Share"}</button>
    </div>
  );
}
