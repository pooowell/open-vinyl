"use client";

import { useActionState, useState } from "react";
import { newKey, type FormState } from "../actions";
import { ConnectAgent } from "@/components/connect-agent";

export function NewKeyForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(newKey, undefined);
  return (
    <div className="grid w-full gap-3">
      <form action={action} className="flex gap-2 sm:ml-auto sm:w-96">
        <label htmlFor="key-name" className="sr-only">Key name</label>
        <input id="key-name" name="name" required maxLength={60} placeholder="Name, e.g. production server" className="input py-2 text-sm" />
        <button className="btn-primary shrink-0" disabled={pending}>{pending ? "Creating…" : "Create key"}</button>
      </form>
      {state?.error && <p className="text-sm text-warn">{state.error}</p>}
      {state?.key && <ShownOnce apiKey={state.key} title="New key created" />}
    </div>
  );
}

export function ShownOnce({ apiKey, title }: { apiKey: string; title: string }) {
  return (
    <div className="grid gap-2 rounded-xl border border-accent/40 bg-accent/5 p-4">
      <p className="font-medium">{title}</p>
      <div className="flex gap-2">
        <input readOnly value={apiKey} onFocus={(e) => e.currentTarget.select()} aria-label="API key" className="input font-mono text-sm" />
        <CopyButton text={apiKey} />
      </div>
      <p className="text-xs text-muted">Copy it now. It won&apos;t be shown again.</p>
      <div className="mt-2 grid gap-2">
        <span className="eyebrow">connect your agent with this key</span>
        <ConnectAgent apiKey={apiKey} />
      </div>
    </div>
  );
}

export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn-ghost shrink-0"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          /* clipboard blocked: the text stays selectable */
        }
      }}
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
