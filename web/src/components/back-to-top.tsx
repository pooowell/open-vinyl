"use client";

/** The page's last word: back to the top. */
export function BackToTop() {
  return (
    <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="justify-self-center text-sm font-medium text-ink transition hover:text-muted">
      Back to top <span aria-hidden="true">↑</span>
    </button>
  );
}
