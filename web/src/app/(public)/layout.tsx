import Link from "next/link";
import { ExternalIcon } from "@/components/external-icon";
import { LogoMark } from "@/components/logo";

const DOCS = process.env.DOCS_URL ?? "https://docs.openvinyl.dev";
const EMAIL = "hello@openvinyl.dev";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="sticky top-0 z-50 border-b border-line bg-background">
        <nav className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
          <Link
            href="/"
            className="inline-flex items-center text-foreground transition-opacity hover:opacity-80"
            aria-label="Open Vinyl home"
          >
            <LogoMark className="h-8 w-8" />
          </Link>
          <a
            href={DOCS}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground transition-colors hover:text-secondary"
          >
            Read the docs <ExternalIcon className="h-3.5 w-3.5" />
          </a>
        </nav>
      </header>

      <main className="flex-1 overflow-x-clip">{children}</main>

      <footer className="border-t border-line bg-background">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-8 text-xs text-secondary sm:px-8">
          <div className="grid gap-1">
            <p>
              © 2026{" "}
              <a
                href="https://tinyportal.studio"
                target="_blank"
                rel="noopener noreferrer"
                className="text-foreground/85 hover:text-foreground hover:underline"
              >
                Tiny Portal LLC
              </a>{" "}
              ·{" "}
              <a href={`mailto:${EMAIL}`} className="hover:text-foreground hover:underline">
                {EMAIL}
              </a>
            </p>
            <p className="text-faint">
              Not affiliated with Discogs or MusicBrainz. Cover art © its rights holders.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <a href={DOCS} className="hover:text-foreground hover:underline">
              Docs
            </a>
            <Link href="/privacy" className="hover:text-foreground hover:underline">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-foreground hover:underline">
              Terms
            </Link>
          </div>
        </div>
      </footer>
    </>
  );
}
