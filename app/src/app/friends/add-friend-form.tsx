"use client";

import { useActionState } from "react";
import { addFriend, type FormState } from "../actions";

export function AddFriendForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(addFriend, undefined);
  return (
    <form action={action} className="grid gap-2">
      <label htmlFor="friend-handle" className="label">Add a friend</label>
      <div className="flex gap-2">
        <input id="friend-handle" name="handle" required placeholder="@handle" autoCapitalize="none" autoCorrect="off" className="input" />
        <button className="btn-primary shrink-0" disabled={pending}>{pending ? "Sending…" : "Send request"}</button>
      </div>
      {state?.error && <p className="text-sm text-warn">{state.error}</p>}
      {state?.sent && <p className="text-sm text-good">{state.sent}</p>}
    </form>
  );
}
