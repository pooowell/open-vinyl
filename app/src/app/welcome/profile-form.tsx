"use client";

import { useActionState } from "react";
import { saveProfile, type FormState } from "../actions";

export function ProfileForm({ next, suggestion }: { next: string; suggestion: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveProfile, undefined);
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="next" value={next} />
      <label htmlFor="handle" className="label">Handle</label>
      <div className="flex items-center gap-2">
        <span className="text-secondary">@</span>
        <input id="handle" name="handle" required minLength={3} maxLength={20} pattern="[a-z0-9_]+" defaultValue={suggestion}
               autoCapitalize="none" autoCorrect="off" className="input" />
      </div>
      <p className="text-xs text-secondary">3 to 20 lowercase letters, numbers or underscores.</p>
      <label htmlFor="display_name" className="label mt-2">Name (optional)</label>
      <input id="display_name" name="display_name" maxLength={60} className="input" placeholder="What friends see" />
      {state?.error && <p className="text-sm text-warn">{state.error}</p>}
      <button className="btn-primary mt-2 py-3" disabled={pending}>{pending ? "Saving…" : "Continue"}</button>
    </form>
  );
}
