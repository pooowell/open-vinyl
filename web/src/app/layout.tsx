import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistPixelSquare } from "geist/font/pixel";
import { GeistSans } from "geist/font/sans";
import Link from "next/link";
import { getDeveloper } from "@/lib/auth";
import { logout } from "./actions";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "open vinyl: the vinyl catalog api", template: "%s · open vinyl" },
  description: "8.1 million vinyl pressings from open data. One API for apps and agents: REST and MCP.",
};

const DOCS = process.env.DOCS_URL ?? "https://docs.openvinyl.dev";

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const dev = await getDeveloper();
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} ${GeistPixelSquare.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <header className="border-b border-line">
          <nav className="mx-auto flex max-w-5xl items-center gap-6 px-4 py-3.5 text-sm">
            <Link href="/" className="flex items-center gap-2 font-mono text-[13px] text-ink">
              <svg viewBox="0 0 32 32" className="h-4 w-4" aria-hidden="true">
                <circle cx="16" cy="16" r="14.5" fill="none" stroke="currentColor" strokeWidth="2" />
                <circle cx="16" cy="16" r="9" fill="none" stroke="currentColor" strokeWidth="1" opacity=".45" />
                <circle cx="16" cy="16" r="3" fill="currentColor" />
              </svg>
              open vinyl
            </Link>
            <div className="flex flex-1 items-center gap-5 font-mono text-[13px] text-muted">
              <a href={DOCS} className="hover:text-ink">docs</a>
              <Link href="/#agents" className="hover:text-ink">mcp</Link>
              <Link href="/#pricing" className="hidden hover:text-ink sm:inline">pricing</Link>
            </div>
            {dev ? (
              <div className="flex items-center gap-4 font-mono text-[13px]">
                <Link href="/dashboard" className="text-ink hover:underline">dashboard</Link>
                <form action={logout}><button className="text-muted hover:text-ink">sign out</button></form>
              </div>
            ) : (
              <Link href="/login" className="font-mono text-[13px] text-muted hover:text-ink">sign in</Link>
            )}
          </nav>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-5xl flex-wrap justify-center gap-x-6 gap-y-2 px-4 py-6 font-mono text-[11px] text-faint">
            <span>© 2026 open vinyl</span>
            <span>data: discogs, musicbrainz, wikidata (cc0) · covers linked from the cover art archive</span>
            <a href={DOCS} className="hover:text-ink">docs</a>
            <a href="https://github.com/pooowell/open-vinyl" className="hover:text-ink">github</a>
          </div>
        </footer>
      </body>
    </html>
  );
}
