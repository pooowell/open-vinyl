"use client";
import { useEffect, useState } from "react";
import SignIn from "@/components/SignIn";
import { completePendingAdd } from "@/lib/pending-add";
export default function AuthPage({
  returnTo,
  signup,
  authenticated = false,
}: {
  returnTo: string;
  signup: boolean;
  authenticated?: boolean;
}) {
  const [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!authenticated) return;
    let active = true;
    void completePendingAdd()
      .then(() => {
        if (active) window.location.assign(returnTo);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [authenticated, returnTo, retry]);
  if (authenticated)
    return (
      <main className="boot-screen">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button
              className="button"
              onClick={() => {
                setError("");
                setRetry(retry + 1);
              }}
            >
              Retry saving album
            </button>
          </>
        ) : (
          <p>Opening your library…</p>
        )}
      </main>
    );
  return (
    <SignIn
      session={{ mode: "login", username: "", discogs: true }}
      initialSignup={signup}
      returnTo={returnTo}
      onReady={() => window.location.assign(returnTo)}
    />
  );
}
