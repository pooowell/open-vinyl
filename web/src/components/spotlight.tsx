import { ExternalIcon } from "./external-icon";

const CR8D_URL = "https://cr8d.app";

/** Official cr8d 2x2 brick mark (no white outer border, matching vinyl-destination/DESIGN.md). */
function Cr8dMark({ className = "h-12 w-12" }: { className?: string }) {
  return (
    <svg viewBox="14 12 36 36" fill="none" aria-hidden="true" className={className}>
      <rect x="15" y="13" width="34" height="34" rx="3.5" fill="#0b0b0b" />
      <rect x="17" y="15" width="14" height="14" rx="1.5" fill="#f5f5f5" />
      <path
        d="M27.2 18h-2.8a4.1 4.1 0 0 0 0 8.2h2.8"
        stroke="#0b0b0b"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="33" y="15" width="14" height="14" rx="1.5" fill="#111113" />
      <path
        d="M37 26.2V18h4.2a2.1 2.1 0 0 1 0 4.2H37m3.2 0 2.8 4"
        stroke="#f5f5f5"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="17" y="31" width="14" height="14" rx="1.5" fill="#111113" />
      <rect x="21" y="33.8" width="6" height="3.8" rx="1.6" stroke="#f5f5f5" strokeWidth="2" />
      <rect x="20.6" y="37.8" width="6.8" height="4.4" rx="1.8" stroke="#f5f5f5" strokeWidth="2" />
      <rect x="33" y="31" width="14" height="14" rx="1.5" fill="#f5f5f5" />
      <path
        d="M37 34v8.2h3.4a4.1 4.1 0 0 0 0-8.2H37Z"
        stroke="#0b0b0b"
        strokeWidth="2.3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Spotlight: cr8d, a consumer vinyl collection app built on the Open Vinyl API. */
export function Spotlight() {
  return (
    <div className="grid min-w-0 gap-5">
      <div className="panel grid justify-items-center gap-5 p-8 text-center sm:p-12">
        <div className="flex items-center gap-3.5">
          <Cr8dMark className="h-12 w-12 shrink-0 sm:h-14 sm:w-14" />
          <span className="font-cr8d -translate-y-[3px] text-5xl font-bold leading-none text-foreground sm:text-6xl">
            cr8d
          </span>
        </div>
        <p className="max-w-md text-sm leading-relaxed text-secondary sm:text-base">
          <span className="block text-foreground/90">share what you spin.</span>
          <span className="block">a vinyl record collection app.</span>
        </p>
        <a href={CR8D_URL} target="_blank" rel="noopener noreferrer" className="btn-primary mt-1">
          Open cr8d <ExternalIcon className="h-3.5 w-3.5" />
        </a>
      </div>

      <p className="text-center text-sm text-secondary">
        Building something with Open Vinyl? Interested in partner rate limits or being featured here?{" "}
        <a
          href="mailto:hello@openvinyl.dev?subject=Open%20Vinyl%20partner"
          className="font-medium text-foreground underline decoration-line underline-offset-4 transition hover:decoration-foreground"
        >
          Get in touch →
        </a>
      </p>
    </div>
  );
}
