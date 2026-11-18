import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistPixelSquare } from "geist/font/pixel";
import { GeistSans } from "geist/font/sans";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://openvinyl.dev"),
  title: { default: "Open Vinyl: Free Vinyl Record API and Barcode Lookup", template: "%s · Open Vinyl" },
  description:
    "Free vinyl record API. Look up any vinyl record by barcode, catalog number or artist across 8.1 million pressings. No sign-up. REST, MCP server for AI agents, and a CLI.",
  keywords: ["vinyl record api", "vinyl barcode lookup", "record collection api", "discogs data", "music catalog api",
             "vinyl pressings", "mcp server"],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "https://openvinyl.dev",
    siteName: "Open Vinyl",
    title: "Open Vinyl: Free Vinyl Record API",
    description: "Look up any vinyl record by barcode, catalog number or artist. No sign-up. REST, MCP and CLI.",
  },
  twitter: { card: "summary", title: "Open Vinyl: Free Vinyl Record API",
             description: "Look up any vinyl record by barcode, catalog number or artist. No sign-up." },
};

const DOCS = process.env.DOCS_URL ?? "https://docs.openvinyl.dev";

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} ${GeistPixelSquare.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <header className="border-b border-line">
          <nav className="mx-auto flex max-w-3xl items-center gap-6 px-4 py-4 font-mono text-sm">
            <Link href="/" className="flex flex-1 items-center gap-2 text-ink">
              <svg viewBox="0 0 32 32" className="h-4 w-4" aria-hidden="true">
                <circle cx="16" cy="16" r="14.5" fill="none" stroke="currentColor" strokeWidth="2" />
                <circle cx="16" cy="16" r="9" fill="none" stroke="currentColor" strokeWidth="1" opacity=".45" />
                <circle cx="16" cy="16" r="3" fill="currentColor" />
              </svg>
              open vinyl
            </Link>
            <a href={DOCS} className="text-muted hover:text-ink">docs</a>
            <a href="https://github.com/pooowell/open-vinyl" className="text-muted hover:text-ink">github</a>
          </nav>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="border-t border-line">
          <p className="mx-auto max-w-3xl px-4 py-6 text-center font-mono text-xs text-faint">
            © 2026 open vinyl · data from discogs, musicbrainz and wikidata (cc0)
          </p>
        </footer>
      </body>
    </html>
  );
}
