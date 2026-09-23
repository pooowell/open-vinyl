"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Disc3, LoaderCircle } from "lucide-react";
import { apiRequest } from "@/lib/library-client";
import type { SessionInfo } from "@/lib/library";
import { completePendingAdd } from "@/lib/pending-add";
import { safeReturnPath } from "@/lib/social";
export default function SignIn({
  session,
  onReady,
  returnTo = "/",
  initialSignup = false,
}: {
  session: SessionInfo;
  onReady: () => void;
  returnTo?: string;
  initialSignup?: boolean;
}) {
  const setup = session.mode === "setup";
  const [authenticated, setAuthenticated] = useState(false);
  const [signup, setSignup] = useState(initialSignup),
    [username, setUsername] = useState(setup ? session.username : ""),
    [password, setPassword] = useState(""),
    [displayName, setDisplayName] = useState(""),
    [publicProfile, setPublicProfile] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (!authenticated) {
        if (setup) await apiRequest("/api/setup", { password });
        else if (signup) {
          await apiRequest("/api/register", {
            username,
            password,
            displayName,
            publicProfile,
          });
          setSignup(false);
        }
        await apiRequest("/api/auth/sign-in/username", {
          username: username.trim().toLowerCase(),
          password,
        });
        setAuthenticated(true);
      }
      await completePendingAdd();
      if (returnTo !== "/") window.location.assign(safeReturnPath(returnTo));
      else onReady();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-page">
      <Link href="/" className="login-brand">
        <Disc3 size={23} />
        <span>VINYL DESTINATION</span>
      </Link>
      <div className="login-content">
        <span className="eyebrow">Records / people / music</span>
        <h1>{setup || signup ? "Create account" : "Sign in"}</h1>
        {session.mode === "unconfigured" ? (
          <p className="notice">
            Sign-in is being connected. Please try again later.
          </p>
        ) : (
          <>
            <form onSubmit={submit}>
              <label>
                Username
                <input
                  name="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  readOnly={setup}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  minLength={3}
                  maxLength={24}
                  pattern="[A-Za-z0-9_]+"
                  placeholder="Your username"
                />
              </label>
              {signup && !setup && (
                <label>
                  Display name
                  <input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={60}
                    autoComplete="nickname"
                    placeholder="Optional"
                  />
                </label>
              )}
              <label>
                Password
                <input
                  type="password"
                  name="password"
                  value={password}
                  required
                  minLength={setup || signup ? 12 : 1}
                  maxLength={128}
                  autoComplete={
                    setup || signup ? "new-password" : "current-password"
                  }
                  placeholder={
                    setup || signup ? "At least 12 characters" : "Your password"
                  }
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              {signup && !setup && (
                <>
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={publicProfile}
                      onChange={(e) => setPublicProfile(e.target.checked)}
                    />
                    Make my profile and collection public
                  </label>
                  <p className="form-help">
                    You can change this in Settings. Keep your password saved;
                    email recovery isn’t available yet.
                  </p>
                </>
              )}
              {error && (
                <p role="alert" className="inline-error">
                  {error}
                </p>
              )}
              <button className="button primary" disabled={busy}>
                {busy ? (
                  <LoaderCircle size={16} className="spin" />
                ) : (
                  <ArrowRight size={16} />
                )}{" "}
                {authenticated
                  ? "Retry saving album"
                  : setup || signup
                    ? "Create account"
                    : "Sign in"}
              </button>
            </form>
            {!setup && (
              <button
                className="text-button"
                disabled={busy}
                onClick={() => {
                  setSignup(!signup);
                  setError("");
                }}
              >
                {signup
                  ? "Already have an account? Sign in"
                  : "Create an account"}
              </button>
            )}
          </>
        )}
      </div>
      <div className="login-grooves" aria-hidden="true">
        <div />
      </div>
    </main>
  );
}
