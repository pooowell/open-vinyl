"use client";

/** Back to the top of the page (in the footer). */
export function BackToTop() {
  return (
    <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="text-ink transition hover:text-muted">
      Back to top <span aria-hidden="true">↑</span>
    </button>
  );
}
