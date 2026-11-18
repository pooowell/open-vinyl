"use client";

import { useActionState } from "react";
import { requestLink, type FormState } from "../actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(requestLink, undefined);

  if (state?.sent) {
    return (
      <div className="grid gap-2 rounded-2xl border border-line bg-surface p-5">
        <p className="font-medium">Check your email</p>
        <p className="text-sm text-secondary">
          We sent a sign-in link to <span className="text-foreground">{state.sent}</span>. It works once and expires in 15
          minutes.
        </p>
        {process.env.NODE_ENV !== "production" && (
          <p className="text-xs text-secondary">Running locally without an email provider: the link is in the server log.</p>
        )}
      </div>
    );
  }

  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="next" value={next} />
      <label htmlFor="email" className="label">Email</label>
      <input id="email" name="email" type="email" autoComplete="email" required className="input" placeholder="you@example.com" />
      {state?.error && <p className="text-sm text-warn">{state.error}</p>}
      <button className="btn-primary py-3" disabled={pending}>{pending ? "Sending…" : "Email me a sign-in link"}</button>
    </form>
  );
}
